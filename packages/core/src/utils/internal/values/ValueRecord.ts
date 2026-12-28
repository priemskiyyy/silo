import type { SiloSnapshot } from "src/types/SiloSnapshot";
import type { SiloValue } from "src/types/SiloValue";
import { assertUnreachable } from "src/utils/common/assertUnreachable";
import { deferred } from "src/utils/common/deferred";
import { ValueStore } from "src/utils/common/ValueStore";
import { KEY_SEPARATOR } from "src/utils/constants/keyspace";
import {
  HYDRATING_VALUE_STATUS,
  READY_VALUE_STATUS,
} from "src/utils/constants/status";
import type { Backend } from "src/utils/internal/adapter/Backend";
import type { Diagnostics } from "src/utils/internal/Diagnostics";
import type { Migrations } from "src/utils/internal/migrations/Migrations";
import type { ValueCodec } from "src/utils/internal/values/ValueCodec";
import { WriteQueue } from "src/utils/internal/values/WriteQueue";

type Snapshot = Pick<SiloSnapshot["records"][number], "value" | "status">;
type ReadReservation = {
  revision: number;
  source: "HYDRATION" | "EXTERNAL";
  completion: ReturnType<typeof deferred<void>> | undefined;
};
type Lifecycle =
  | { state: "BLOCKED" }
  | { state: "ACTIVE" }
  | { state: "FAILED"; error: unknown }
  | { state: "DISPOSED"; reason: string };
type Resources = {
  backend: Backend;
  codec: ValueCodec;
  diagnostics: Pick<Diagnostics, "changed" | "record" | "recording">;
};

/** Owns one key's observable state and decides which reads and writes can replace it. */
export class ValueRecord {
  #key;
  #identity;
  #state;
  #resources: Resources | undefined;
  #writes;
  #revision = 0;
  #isUnsaved = false;
  #read: ReadReservation | null = null;
  #hydration: ReturnType<typeof deferred<void>> | undefined;
  #cancelAdmission: ReturnType<Migrations["admit"]>;
  #inspection: SiloSnapshot["records"][number] | undefined;
  #lifecycle: Lifecycle = { state: "BLOCKED" };

  handle: SiloValue<unknown>;
  /** How often it was set or removed. */
  written = 0;
  /** True while the first read starts. Whoever asked for the value has no handle yet, so a release leaves the record alone. */
  isEntering = false;

  constructor({
    key,
    identity,
    admit,
    ...resources
  }: Resources & {
    key: string;
    identity: { storage: string; path: string; segments: string[] };
    admit: Migrations["admit"];
  }) {
    this.#key = key;
    this.#identity = identity;
    this.#resources = resources;

    this.#state = new ValueStore<Snapshot>({
      value: resources.codec.fallback,
      status: HYDRATING_VALUE_STATUS,
    });
    this.#writes = new WriteQueue({
      key,
      backend: resources.backend,
      trace: {
        changed: () => this.#changed(),
        durable: (generation) =>
          this.#trace("write durable", () => ({ generation })),
        refused: (generation, cause) =>
          this.#trace("write refused", () => ({ generation, cause })),
      },
    });
    this.handle = {
      ...this.#state.select((snapshot) => snapshot.value),
      fallback: resources.codec.fallback,
      status: this.#state.select((snapshot) => snapshot.status),
      set: this.set,
      remove: this.remove,
      hydrated: () => this.#hydrated(),
      reload: () => this.reload(),
      flush: this.flush,
    };

    this.#cancelAdmission = admit({
      open: () => {
        this.#cancelAdmission = undefined;
        if (this.#lifecycle.state === "DISPOSED") {
          return;
        }

        this.#lifecycle = { state: "ACTIVE" };
        this.#writes.start();
        if (this.#read !== null) {
          this.#readStored(this.#read);
        }
      },
      error: (cause) => {
        this.#cancelAdmission = undefined;
        if (this.#lifecycle.state === "DISPOSED") {
          return;
        }

        this.#lifecycle = { state: "FAILED", error: cause };
        this.#writes.close(cause);
        if (this.#read !== null) {
          this.#readStored(this.#read);
        }
      },
    });
  }

  hydrate() {
    if (this.#state.get().status.state !== "hydrating") {
      return;
    }

    if (this.#read !== null) {
      return;
    }

    this.isEntering = true;
    this.#load("HYDRATION");
    this.isEntering = false;
  }

  set = (value: unknown) => {
    const resources = this.#resources;
    if (resources === undefined) {
      return;
    }

    if (value === undefined) {
      this.remove();
      return;
    }

    const raw = resources.codec.encode(value);

    // undefined means absent, also when a codec answers it.
    this.#mutate({
      author: "APPLICATION",
      request: raw === undefined ? { kind: "remove" } : { kind: "set", raw },
      value,
    });
  };

  remove = () => {
    const resources = this.#resources;
    if (resources === undefined) {
      return;
    }

    this.#mutate({
      author: "APPLICATION",
      request: { kind: "remove" },
      value: resources.codec.fallback,
    });
  };

  flush = () => this.#writes.flush();

  get dirty() {
    return this.#writes.dirty;
  }

  isInScope(segments: string[]) {
    if (segments.length === 0) {
      return true;
    }
    const scope = this.#identity.segments.join(KEY_SEPARATOR);
    const parent = segments.join(KEY_SEPARATOR);
    return scope === parent || scope.startsWith(`${parent}${KEY_SEPARATOR}`);
  }

  inspect(): SiloSnapshot["records"][number] {
    if (this.#inspection !== undefined) {
      return this.#inspection;
    }

    const { value, status } = this.#state.get();
    this.#inspection = {
      ...this.#identity,
      physicalKey: this.#key,
      status,
      value,
      writes: this.#writes.inspect(),
    };

    return this.#inspection;
  }

  invalidate() {
    // A failed migration has told its error, and there is nothing to read again.
    if (this.#lifecycle.state === "FAILED") {
      return;
    }

    return this.#load(
      this.#state.get().status.state === "hydrating" ? "HYDRATION" : "EXTERNAL",
    );
  }

  receiveError(cause: unknown) {
    if (this.#lifecycle.state !== "ACTIVE") {
      return;
    }
    if (this.#writes.busy()) {
      this.#writes.contest();
      return;
    }
    this.#handleExternal({ kind: "invalid", error: cause });
  }

  reload(): Promise<void> {
    if (this.#lifecycle.state === "DISPOSED") {
      return Promise.reject(new Error(this.#lifecycle.reason));
    }
    if (this.#writes.dirty) {
      return this.flush().then(() => this.reload());
    }
    if (this.#read?.completion !== undefined) {
      return this.#read.completion.promise;
    }
    const completion = deferred();
    if (this.#read !== null) {
      this.#read.completion = completion;
      return completion.promise;
    }
    this.#load(
      this.#state.get().status.state === "hydrating" ? "HYDRATION" : "EXTERNAL",
      completion,
    );
    return completion.promise;
  }

  receive(raw: unknown) {
    if (this.#lifecycle.state !== "ACTIVE") {
      return;
    }

    if (this.#writes.busy()) {
      this.#writes.contest({ raw });
      this.#trace("outside dropped", () => ({
        reason: "a local write is in flight",
      }));
      return;
    }

    if (this.#isUnsaved) {
      this.#trace("outside dropped", () => ({
        reason: "a local write was not saved",
      }));
      return;
    }

    const resources = this.#resources;
    if (resources === undefined) {
      return;
    }

    const revision = this.#revision;
    const inbound = resources.codec.decode(raw);
    if (!this.#current(revision)) {
      return;
    }

    this.#handleExternal(inbound);
  }

  dispose(reason = "This Silo was disposed") {
    if (this.#lifecycle.state === "DISPOSED") {
      return;
    }

    this.#lifecycle = { state: "DISPOSED", reason };
    this.#read?.completion?.reject(new Error(reason));
    this.#cancelAdmission?.();
    this.#cancelAdmission = undefined;
    this.#read = null;
    this.#state.dispose();
    this.#changed();
    this.#resources = undefined;
    this.#writes.dispose(`${reason} before "${this.#key}" finished writing.`);
    if (
      this.#hydration !== undefined &&
      this.#state.get().status.state === "hydrating"
    ) {
      this.#hydration.reject(
        new Error(`${reason} before "${this.#key}" finished hydrating.`),
      );
    }
    this.#hydration = undefined;
  }

  #hydrated(): Promise<void> {
    if (this.#hydration !== undefined) {
      return this.#hydration.promise;
    }

    if (this.#state.get().status.state !== "hydrating") {
      return hydrated;
    }

    if (this.#lifecycle.state === "DISPOSED") {
      return Promise.reject(
        new Error(
          `${this.#lifecycle.reason} before "${this.#key}" finished hydrating.`,
        ),
      );
    }

    this.#hydration = deferred();

    return this.#hydration.promise;
  }

  #changed() {
    this.#inspection = undefined;
    this.#resources?.diagnostics.changed();
  }

  #mutate({
    author,
    request,
    value,
  }: {
    author: "APPLICATION" | "EXPIRY";
    request: Parameters<WriteQueue["accept"]>[0]["request"];
    value: unknown;
  }) {
    if (this.#lifecycle.state === "DISPOSED") {
      return;
    }

    this.written += 1;
    const revision = ++this.#revision;
    this.#isUnsaved = false;
    let snapshot: Snapshot = { value, status: READY_VALUE_STATUS };
    let submitting = true;
    // Inline failures belong to this commit; later failures publish a new one.
    this.#writes.accept({
      request,
      observer: {
        accepted: () =>
          this.#trace("write accepted", () => ({
            kind: request.kind,
            revision,
          })),
        error: (cause) => {
          if (author === "APPLICATION" && this.#current(revision)) {
            this.#isUnsaved = true;
          }

          snapshot = {
            value,
            status: { state: "error", error: { phase: "write", cause } },
          };

          if (submitting) {
            return;
          }

          this.#publish(revision, snapshot);
        },
        contested: () => this.#load("EXTERNAL"),
      },
    });
    submitting = false;
    this.#publish(revision, snapshot);
  }

  #load(
    source: ReadReservation["source"],
    completion = this.#read?.completion,
  ) {
    if (this.#lifecycle.state === "DISPOSED") {
      return;
    }

    // A read begun during a write can capture stale data even if it finishes later.
    if (this.#writes.busy()) {
      this.#writes.contest();
      return;
    }

    if (this.#isUnsaved) {
      return;
    }

    const read = { revision: this.#revision, source, completion };
    this.#read = read;
    this.#readStored(read);
  }

  #readStored(read: ReadReservation) {
    if (
      this.#lifecycle.state === "BLOCKED" ||
      this.#lifecycle.state === "DISPOSED"
    ) {
      return;
    }

    if (this.#lifecycle.state === "FAILED") {
      this.#handleRead(read, { kind: "invalid", error: this.#lifecycle.error });
      return;
    }

    if (this.#lifecycle.state === "ACTIVE") {
      const resources = this.#resources;
      if (resources === undefined) {
        return;
      }

      resources.backend.get(this.#key, {
        value: (raw) => {
          if (!this.#currentRead(read)) {
            return;
          }

          this.#handleRead(read, resources.codec.decode(raw));
        },
        error: (error) => this.#handleRead(read, { kind: "invalid", error }),
      });
      return;
    }

    assertUnreachable(this.#lifecycle);
  }

  #handleRead(
    read: ReadReservation,
    inbound: ReturnType<ValueCodec["decode"]>,
  ) {
    if (!this.#currentRead(read)) {
      return;
    }

    if (read.source === "HYDRATION") {
      this.#trace("hydrate landed", () => ({
        outcome: inbound.kind,
        ...(inbound.kind === "invalid" ? { cause: inbound.error } : {}),
      }));
      if (!this.#currentRead(read)) {
        return;
      }
      if (inbound.kind === "invalid") {
        // After the callbacks, so that a reload which joined from one of them fails with the read.
        read.completion?.reject(inbound.error);
      }
      this.#apply(read.revision, inbound);
      return;
    }

    if (read.source === "EXTERNAL") {
      if (inbound.kind === "invalid") {
        read.completion?.reject(inbound.error);
      }
      this.#handleExternal(inbound);
      if (inbound.kind === "invalid") {
        // Whoever reloads when hearing of the failure shares this read, and its answer. Another read would fail and be heard again, without an end.
        read.completion?.reject(inbound.error);
      }
      if (this.#read === read) {
        this.#read = null;
      }
      return;
    }

    assertUnreachable(read.source);
  }

  #handleExternal(inbound: ReturnType<ValueCodec["decode"]>) {
    if (inbound.kind === "invalid") {
      const revision = this.#revision;
      this.#trace("outside dropped", () => ({ cause: inbound.error }));
      if (!this.#current(revision)) {
        return;
      }
      const snapshot = this.#state.get();
      // A rejected notification must not settle or interrupt the first read.
      if (snapshot.status.state === "hydrating") {
        return;
      }
      if (
        snapshot.status.state === "error" &&
        snapshot.status.error.phase === "write"
      ) {
        return;
      }
      this.#changed();
      this.#state.set({
        value: snapshot.value,
        status: {
          state: "error",
          error: { phase: "read", cause: inbound.error },
        },
      });
      return;
    }

    const revision = this.#revision;
    const read = this.#read;
    this.#writes.acknowledge();
    this.#trace("outside applied", () => ({ outcome: inbound.kind }));
    if (this.#read !== read) {
      return;
    }
    this.#apply(revision, inbound);
  }

  #apply(revision: number, inbound: ReturnType<ValueCodec["decode"]>) {
    const resources = this.#resources;
    if (resources === undefined || !this.#current(revision)) {
      return;
    }

    if (inbound.kind === "expired") {
      this.#mutate({
        author: "EXPIRY",
        request: { kind: "remove" },
        value: resources.codec.fallback,
      });
      return;
    }

    const committed = ++this.#revision;
    if (inbound.kind === "invalid") {
      this.#publish(committed, {
        value: resources.codec.fallback,
        status: {
          state: "error",
          error: { phase: "hydrate", cause: inbound.error },
        },
      });
      return;
    }

    if (inbound.kind === "absent") {
      this.#publish(committed, {
        value: resources.codec.fallback,
        status: READY_VALUE_STATUS,
      });
      return;
    }

    if (inbound.kind === "value") {
      this.#publish(committed, {
        value: inbound.value,
        status: READY_VALUE_STATUS,
      });
      return;
    }

    assertUnreachable(inbound);
  }

  #publish(revision: number, snapshot: Snapshot) {
    if (!this.#current(revision)) {
      return;
    }

    // Keep the read reserved through diagnostic callbacks until the snapshot commits.
    this.#read?.completion?.resolve();
    this.#read = null;
    this.#hydration?.resolve();
    this.#hydration = undefined;
    this.#changed();
    this.#state.set(snapshot);
  }

  #trace(type: string, context: () => unknown) {
    const diagnostics = this.#resources?.diagnostics;
    if (!diagnostics?.recording) {
      return;
    }
    diagnostics.record({
      source: "value",
      type,
      storage: this.#identity.storage,
      key: this.#key,
      context: context(),
    });
  }

  #current(revision: number) {
    return this.#lifecycle.state !== "DISPOSED" && this.#revision === revision;
  }

  #currentRead(read: ReadReservation) {
    return this.#read === read && this.#current(read.revision);
  }
}

const hydrated = Promise.resolve();
