import type { Act, Place, Seat, Who } from "src/laws/types/TwoTabs";
import type { AsyncStorageAdapter } from "src/types/AsyncStorageAdapter";
import type { SiloValue } from "src/types/SiloValue";
import type { StorageChange } from "src/types/StorageChange";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";

type StorageName = "default" | "secure";

type Call = {
  tab: Tab;
  /** The storage does what it was asked. Its answer is still on the way. */
  reach: () => void;
  answer: () => void;
  fail: () => void;
};

type Held = {
  handle: SiloValue<string>;
  physical: string;
  storage: StorageName;
  heard: string;
};

type TabSilo = Silo<ReturnType<TwoTabs["createStorages"]>>;

class Tab {
  who;
  silo: TabSilo;
  isOver = false;
  held = new Map<string, Held>();
  listeners = {
    default: new Set<(change: StorageChange) => void>(),
    secure: new Set<(change: StorageChange) => void>(),
  };

  /** The number of the latest thing that this tab did to a key, and of the latest that the storage took. */
  accepted = new Map<string, number>();
  stored = new Map<string, number>();

  // The store asks its storage while it is made, so everything else of the tab has to be there before.
  constructor(who: Who, createSilo: (tab: Tab) => TabSilo) {
    this.who = who;
    this.silo = createSilo(this);
  }
}

const FALLBACK = "none";
const LIFETIME = 10;
const VERSION = "silo::version";
const LEGACY = "silo:legacy";

export const WHO: Who[] = ["left", "right"];

export const SCOPES = ["", "users:1", "users:1:docs:2"];

const KEYS: Place["key"][] = ["word", "draft", "secure.token"];

export const PLACES = SCOPES.flatMap((scope) =>
  KEYS.map((key): Place => ({ scope, key })),
);

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

const read = (raw: unknown): string => {
  if (typeof raw === "object" && raw !== null && "value" in raw) {
    return read(raw.value);
  }

  return typeof raw === "string" ? raw : FALLBACK;
};

/**
 * Two stores over one asynchronous storage, as two tabs have it. Each tab hears what the other one
 * stored at the moment it is stored, which can be before the other one gets its answer. It writes
 * down whatever may never happen, no matter what the two do and in which order the storage answers.
 */
export class TwoTabs {
  problems: string[] = [];
  hasFailed = false;
  #time = 0;
  #written = 0;
  #open: Call[] = [];
  #shared: Record<StorageName, Map<string, unknown>> = {
    default: new Map([[LEGACY, "from before"]]),
    secure: new Map<string, unknown>(),
  };
  #tabs: Record<Who, Tab>;

  constructor() {
    this.#tabs = { left: this.#create("left"), right: this.#create("right") };
  }

  createStorages(tab: Tab) {
    return {
      default: {
        adapters: [this.#createAdapter("default", tab)],
        schema: {
          word: value({ fallback: FALLBACK }),
          draft: value({ fallback: FALLBACK, expires: { in: LIFETIME } }),
        },
      },
      secure: {
        adapters: [this.#createAdapter("secure", tab)],
        schema: { token: value({ fallback: FALLBACK }) },
      },
    };
  }

  #create(who: Who) {
    return new Tab(
      who,
      (tab) =>
        new Silo({
          storages: this.createStorages(tab),
          now: () => this.#time,
          migrations: {
            1: (store) => store.rename("legacy", "word"),
            2: (store) => store.set("format", "two"),
          },
        }),
    );
  }

  #createAdapter(storage: StorageName, tab: Tab) {
    const shared = this.#shared[storage];
    const hold = <TAnswer>(answer: () => TAnswer) =>
      new Promise<TAnswer>((resolve, reject) => {
        if (tab.isOver) {
          this.problems.push(`${tab.who}: the storage is asked after the end`);
        }

        let reached: { answer: TAnswer } | null = null;
        const reach = () => {
          if (reached === null) {
            reached = { answer: answer() };
          }

          return reached.answer;
        };

        this.#open.push({
          tab,
          reach,
          answer: () => resolve(reach()),
          fail: () => reject(new Error("disk")),
        });
      });

    const write = (key: string, raw: unknown) => {
      this.#checkGate(tab, key);

      const number = tab.accepted.get(key) ?? 0;

      return hold(() => {
        if (raw === undefined) {
          shared.delete(key);
        } else {
          shared.set(key, raw);
        }

        tab.stored.set(key, number);
        this.#tell(storage, tab, { key, value: raw });
        this.#checkMigration();
      });
    };

    const adapter: AsyncStorageAdapter<null> = {
      mode: "async",
      name: storage,
      native: null,
      available: () => true,
      dispose: () => {},
      get: (key) => {
        this.#checkGate(tab, key);

        return hold(() => shared.get(key));
      },
      set: write,
      remove: (key) => write(key, undefined),
      observe: (listener) => {
        tab.listeners[storage].add(listener);

        return () => tab.listeners[storage].delete(listener);
      },
    };

    return adapter;
  }

  // "Silo runs them before loading values or sending queued writes", and a failed one keeps the gate closed.
  #checkGate({ who, silo }: Tab, key: string) {
    const isValue = /:(?:draft|token)$/.test(key);

    if (isValue && silo.status.get().state !== "ready") {
      this.problems.push(`${who}: ${key} passed the gate of the migrations`);
    }
  }

  // "Save the version after each callback succeeds."
  #checkMigration() {
    const version = this.#shared.default.get(VERSION);

    if (typeof version === "number" && this.#shared.default.has(LEGACY)) {
      this.problems.push("the version is stored before its step is done");
    }
  }

  #tell(storage: StorageName, writer: Tab, change: StorageChange) {
    for (const tab of Object.values(this.#tabs)) {
      if (tab === writer || tab.isOver || change.key === null) {
        continue;
      }

      const { key } = change;
      const record = this.#findRecord(tab, storage, key);
      const isWriting =
        record !== undefined &&
        record.writes.accepted > record.writes.durable &&
        record.status.state !== "error";

      if (!isWriting) {
        // What was heard replaces what this tab wrote before, also for a flush.
        tab.stored.set(key, tab.accepted.get(key) ?? 0);
      }

      for (const listener of [...tab.listeners[storage]]) {
        listener(change);
      }
    }
  }

  #findRecord(tab: Tab, storage: StorageName, key: string) {
    return tab.silo.diagnostics
      .get()
      .records.find(
        (record) => record.storage === storage && record.physicalKey === key,
      );
  }

  #reach(tab: Tab, { scope, key }: Place) {
    const name = `${scope} ${key}`;
    const existing = tab.held.get(name);

    if (existing !== undefined) {
      return existing;
    }

    const storage: StorageName = key === "secure.token" ? "secure" : "default";
    const last = key === "secure.token" ? "token" : key;
    const held: Held = {
      storage,
      physical: scope === "" ? `silo:${last}` : `silo:${scope}:${last}`,
      handle:
        scope === "" ? tab.silo.value(key) : tab.silo.scope(scope).value(key),
      heard: "",
    };

    held.heard = held.handle.get();
    held.handle.subscribe(() => {
      if (tab.isOver) {
        this.problems.push(`${tab.who}: a listener is told after the end`);
      }

      held.heard = held.handle.get();
    });
    tab.held.set(name, held);

    return held;
  }

  #accept(tab: Tab, key: string) {
    this.#written += 1;
    tab.accepted.set(key, this.#written);
  }

  #change(who: Who, place: Place, next: string | null) {
    const tab = this.#tabs[who];
    const { handle, physical } = this.#reach(tab, place);

    this.#accept(tab, physical);

    if (next === null) {
      handle.remove();
    } else {
      handle.set(next);
    }

    if (handle.get() !== (next ?? FALLBACK)) {
      this.problems.push(`${who}: what was set is not shown at once`);
    }
  }

  // "resolves once the adapter has accepted at least that many"
  #flush(tab: Tab) {
    const targets = new Map(tab.accepted);

    tab.silo.flush().then(
      () => {
        for (const [key, number] of targets) {
          if ((tab.stored.get(key) ?? 0) < number) {
            this.problems.push(`${tab.who}: flush is done before ${key} is`);
          }
        }
      },
      () => {
        if (!this.hasFailed && !tab.isOver) {
          this.problems.push(`${tab.who}: flush failed, and nothing else did`);
        }
      },
    );
  }

  // "awaiting it means the deletions reached every backend"
  #clear(tab: Tab, scope: string) {
    const prefix = scope === "" ? "silo:" : `silo:${scope}:`;
    const keys = [`${prefix}word`, `${prefix}draft`, `${prefix}token`];

    keys.forEach((key) => this.#accept(tab, key));

    const numbers = keys.map((key) => tab.accepted.get(key));
    const cleared =
      scope === "" ? tab.silo.clear() : tab.silo.scope(scope).clear();

    cleared.then(
      () => {
        for (const [at, key] of keys.entries()) {
          if ((tab.stored.get(key) ?? 0) < (numbers[at] ?? 0)) {
            this.problems.push(`${tab.who}: clear is done before ${key} is`);
          }
        }
      },
      () => {
        if (!this.hasFailed && !tab.isOver) {
          this.problems.push(`${tab.who}: clear failed, and nothing else did`);
        }
      },
    );
  }

  #forget(tab: Tab, scope: string) {
    for (const place of PLACES) {
      const isInside =
        scope === "" ||
        place.scope === scope ||
        place.scope.startsWith(`${scope}:`);

      if (isInside) {
        tab.held.delete(`${place.scope} ${place.key}`);
      }
    }
  }

  #release(tab: Tab, scope: string) {
    this.#forget(tab, scope);

    const released =
      scope === "" ? tab.silo.release() : tab.silo.scope(scope).release();

    released.then(
      // "it includes writes and records added while it is waiting"
      () => this.#forget(tab, scope),
      () => {
        if (!this.hasFailed && !tab.isOver) {
          this.problems.push(
            `${tab.who}: release failed, and nothing else did`,
          );
        }
      },
    );
  }

  async perform(act: Act) {
    if (act.op === "set") {
      this.#change(act.who, act.place, `${act.who} ${this.#written + 1}`);
    } else if (act.op === "remove") {
      this.#change(act.who, act.place, null);
    } else if (act.op === "reload") {
      this.#reach(this.#tabs[act.who], act.place)
        .handle.reload()
        .catch(() => undefined);
    } else if (act.op === "clear") {
      this.#clear(this.#tabs[act.who], act.scope);
    } else if (act.op === "release") {
      this.#release(this.#tabs[act.who], act.scope);
    } else if (act.op === "flush") {
      this.#flush(this.#tabs[act.who]);
    } else if (act.op === "renew") {
      this.#tabs[act.who].isOver = true;
      this.#tabs[act.who].silo.dispose();
      this.#tabs[act.who] = this.#create(act.who);
    } else if (act.op === "wait") {
      this.#time += act.milliseconds;
    } else if (act.op === "reach") {
      this.#open[act.at % Math.max(this.#open.length, 1)]?.reach();
    } else if ("at" in act) {
      const [call] = this.#open.splice(
        act.at % Math.max(this.#open.length, 1),
        1,
      );

      if (act.op === "fail" && call !== undefined) {
        this.hasFailed = true;
        call.fail();
      } else {
        call?.answer();
      }
    } else {
      await this.#answerAll();
    }

    await settled();
  }

  async #answerAll() {
    for (let round = 0; round < 500; round += 1) {
      await settled();

      const call = this.#open.shift();

      if (call === undefined) {
        return;
      }

      call.answer();
    }

    this.problems.push("the storage is asked for ever");
  }

  /** What each tab shows beside what is stored, or null while the storage still owes an answer. */
  read(): Seat[] | null {
    if (this.#open.length > 0) {
      return null;
    }

    return Object.values(this.#tabs).flatMap((tab) =>
      [...tab.held.values()].map(({ handle, heard, physical, storage }) => ({
        shown: handle.get(),
        heard,
        stored: read(this.#shared[storage].get(physical)),
        status: handle.status.get().state,
      })),
    );
  }

  close() {
    for (const tab of Object.values(this.#tabs)) {
      tab.isOver = true;
      tab.silo.dispose();
    }
  }
}
