import {
  DISK,
  FALLBACK,
  LIFETIME,
  toRaw,
  UNENCODABLE,
  UNREADABLE,
} from "src/laws/histories/vocabulary";
import { describeRaw } from "src/laws/truth/describeRaw";
import { readRaw } from "src/laws/truth/readRaw";
import type { Frame } from "src/laws/types/Frame";
import type { History } from "src/laws/types/History";
import type { Step } from "src/laws/types/Step";
import { assertUnreachable } from "src/utils/common/assertUnreachable";

type Asked = {
  what: "flush" | "reload" | "hydrated";
  outcome: string;
  /** The write that has to be stored first. */
  target: number;
};

type Write = { number: number; raw: unknown; by: "owner" | "expiry" };

type Call = { kind: "get" } | ({ kind: "write" } & Write);

type Answer = "done" | "failed";

type Read = { call: Call; isFirst: boolean; waiting: Asked[] };

const DISPOSED = "disposed";
const WAITING = "waiting";

/**
 * What the documentation says about one value, told as a story. It counts writes the way the
 * picture in docs/hydration-and-flush.md does: one is on its way, and the latest one waits.
 */
export const foldHistory = ({ mode, stored, steps }: History): Frame[] => {
  let now = 0;
  let raw = toRaw(stored, now);
  let shown = FALLBACK;
  let status = "hydrating";
  let told: string[] = [];
  let threw: string | null = null;
  let isDisposed = false;
  let failsNext = false;

  // The watermark: how many writes were accepted, and up to which one the storage has them.
  let accepted = 0;
  let durable = 0;
  let failure: string | null = null;
  let isUnsaved = false;
  let sent: (Write & { hasRival: boolean }) | null = null;
  let waiting: Write | null = null;

  let read: Read | null = null;
  let open: Call[] = [];
  const asked: Asked[] = [];

  const isWriting = () => sent !== null || waiting !== null;

  const settle = (promises: Asked[], outcome: string) => {
    for (const promise of promises) {
      if (promise.outcome === WAITING) {
        promise.outcome = outcome;
      }
    }
  };

  const barriers = (upTo: number) =>
    asked.filter(({ what, target }) => what === "flush" && target <= upTo);

  const show = (value: string, next: string) => {
    if (value !== shown) {
      told.push(value);
    }

    shown = value;
    status = next;
  };

  // "supersedes it. The read is abandoned": whoever waits for it is done.
  const abandonRead = () => {
    settle(read?.waiting ?? [], "resolved");
    read = null;
  };

  const send = (call: Call) => {
    if (mode === "async") {
      open.push(call);

      return;
    }

    const isRefused = failsNext;

    failsNext = false;
    answer(call, isRefused ? "failed" : "done");
  };

  const sendNext = () => {
    if (sent !== null || waiting === null) {
      return;
    }

    sent = { ...waiting, hasRival: false };
    waiting = null;
    send({ kind: "write", ...sent });
  };

  const write = (value: string, next: unknown, by: Write["by"] = "owner") => {
    abandonRead();
    accepted += 1;
    failure = null;
    isUnsaved = false;
    waiting = { number: accepted, raw: next, by };
    show(value, "ready");
    sendNext();
  };

  // "Nothing is read when nothing was heard, or only the echo: a report that says what the write says"
  const hearRival = (next?: { raw: unknown }) => {
    if (sent === null) {
      return;
    }

    if (next !== undefined && describeRaw(next.raw) === describeRaw(sent.raw)) {
      return;
    }

    sent.hasRival = true;
  };

  const startRead = (promises: Asked[]) => {
    // "A record with a write in flight is read when that write is over"
    if (isWriting()) {
      hearRival();

      return;
    }

    // "one with a value that was not saved is skipped"
    if (isUnsaved) {
      return;
    }

    const call: Call = { kind: "get" };

    read = {
      call,
      isFirst: status === "hydrating",
      waiting: [...(read?.waiting ?? []), ...promises],
    };
    send(call);
  };

  const reportUnreadable = (cause: string) => {
    // "pending initial hydration and outstanding write errors keep their existing status"
    if (status === "hydrating" || status.startsWith("write")) {
      return;
    }

    status = `read ${cause}`;
  };

  const take = (
    found: Exclude<ReturnType<typeof readRaw>, { cause: string }>,
  ) => {
    abandonRead();

    if (found.isExpired) {
      // "takes the fallback, and has its deletion scheduled through the ordinary write path"
      write(FALLBACK, undefined, "expiry");

      return;
    }

    show(found.value ?? FALLBACK, "ready");
  };

  const hear = (next: unknown) => {
    // "An external change commits only while the value has nothing in flight and nothing pending."
    if (isWriting()) {
      hearRival({ raw: next });

      return;
    }

    // "A value that was not saved stays."
    if (isUnsaved) {
      return;
    }

    const found = readRaw(next, now);

    if ("cause" in found) {
      reportUnreadable(found.cause);

      return;
    }

    // "A committed external change is already durable."
    accepted += 1;
    durable = accepted;
    failure = null;
    take(found);
  };

  const finishRead = (
    { isFirst, waiting: promises }: Read,
    answered: Answer,
  ) => {
    const found = answered === "done" ? readRaw(raw, now) : { cause: DISK };

    if ("cause" in found) {
      settle(promises, `rejected ${found.cause}`);
      read = null;

      if (isFirst) {
        show(FALLBACK, `hydrate ${found.cause}`);
      } else {
        reportUnreadable(found.cause);
      }

      return;
    }

    if (isFirst) {
      take(found);
    } else {
      hear(raw);
    }
  };

  const finishWrite = ({ number, by }: Write, answered: Answer) => {
    if (sent?.number !== number) {
      return;
    }

    const { hasRival } = sent;

    sent = null;

    if (answered === "done") {
      durable = Math.max(durable, number);
      settle(barriers(durable), "resolved");
    } else {
      settle(
        asked.filter(
          ({ what, target }) =>
            what !== "hydrated" && target > 0 && target <= number,
        ),
        `rejected ${DISK}`,
      );

      if (accepted === number) {
        failure = DISK;
        isUnsaved = by === "owner";
        status = `write ${DISK}`;
      }
    }

    sendNext();

    // "when the write is over, Silo reads the value once more", unless "a newer local write waits"
    if (hasRival && accepted === number) {
      startRead([]);
    }
  };

  const answer = (call: Call, answered: Answer) => {
    if (call.kind === "write") {
      if (answered === "done") {
        raw = call.raw;
      }

      if (!isDisposed) {
        finishWrite(call, answered);
      }

      return;
    }

    if (read?.call === call) {
      finishRead(read, answered);
    }
  };

  const reload = (promise: Asked) => {
    promise.target = 0;

    if (isDisposed) {
      promise.outcome = `rejected ${DISPOSED}`;

      return;
    }

    // "It waits for pending writes first and rejects if those writes failed."
    if (accepted > durable) {
      promise.target = accepted;

      if (failure !== null) {
        promise.outcome = `rejected ${failure}`;
      }

      return;
    }

    // "Concurrent callers share a read."
    if (read !== null) {
      read.waiting.push(promise);

      return;
    }

    startRead([promise]);
  };

  const ask = (what: Asked["what"]) => {
    const promise: Asked = { what, outcome: WAITING, target: 0 };

    asked.push(promise);

    return promise;
  };

  const flush = (promise: Asked) => {
    promise.target = accepted;

    if (accepted === durable) {
      promise.outcome = "resolved";
    } else if (isDisposed) {
      promise.outcome = `rejected ${DISPOSED}`;
    } else if (failure !== null) {
      promise.outcome = `rejected ${failure}`;
    }
  };

  const set = (value: string) => {
    if (isDisposed) {
      return;
    }

    if (value === UNENCODABLE) {
      // "An encoding error leaves the snapshot, revision and backend unchanged."
      threw = UNENCODABLE;

      return;
    }

    write(value, { value, expires: { at: now + LIFETIME } });
  };

  const dispose = () => {
    isDisposed = true;
    settle(asked, `rejected ${DISPOSED}`);
    read = null;
    sent = null;
    waiting = null;
  };

  const perform = (step: Step) => {
    if (step.kind === "wait") {
      now += step.milliseconds;
    } else if (step.kind === "set") {
      set(step.value);
    } else if (step.kind === "remove") {
      if (!isDisposed) {
        write(FALLBACK, undefined);
      }
    } else if (step.kind === "answer" || step.kind === "fail") {
      if (mode === "sync") {
        failsNext = failsNext || step.kind === "fail";
      } else {
        const at = step.at % Math.max(open.length, 1);
        const call = open[at];

        if (call !== undefined) {
          open = open.filter((other) => other !== call);
          answer(call, step.kind === "answer" ? "done" : "failed");
        }
      }
    } else if (step.kind === "outside" || step.kind === "everything") {
      raw = toRaw(step.stored, now);

      if (!isDisposed) {
        if (step.kind === "outside") {
          hear(raw);
        } else {
          startRead([]);
        }
      }
    } else if (step.kind === "unreadable") {
      if (!isDisposed) {
        if (isWriting()) {
          hearRival();
        } else {
          reportUnreadable(UNREADABLE);
        }
      }
    } else if (step.kind === "flush") {
      flush(ask("flush"));
    } else if (step.kind === "reload") {
      reload(ask("reload"));
    } else if (step.kind === "hydrated") {
      const promise = ask("hydrated");

      if (isDisposed && status === "hydrating") {
        promise.outcome = `rejected ${DISPOSED}`;
      }
    } else if (step.kind === "dispose") {
      dispose();
    } else {
      assertUnreachable(step.kind);
    }

    // A reload that waited for writes reads as soon as they are stored.
    asked
      .filter(
        ({ what, outcome, target }) =>
          what === "reload" &&
          outcome === WAITING &&
          target > 0 &&
          target <= durable,
      )
      .forEach(reload);

    if (status !== "hydrating") {
      settle(
        asked.filter(({ what }) => what === "hydrated"),
        "resolved",
      );
    }
  };

  const look = (): Frame => {
    const frame = {
      shown,
      status,
      told,
      stored: describeRaw(raw),
      open: open.map((call) =>
        call.kind === "get" ? "get" : `write ${describeRaw(call.raw)}`,
      ),
      promises: asked.map(({ what, outcome }) => `${what} ${outcome}`),
      threw,
    };

    told = [];
    threw = null;

    return frame;
  };

  startRead([]);
  // Nobody can subscribe before the value was reached.
  told = [];

  return [
    look(),
    ...steps.map((step) => {
      perform(step);

      return look();
    }),
  ];
};
