import { DISK, FALLBACK, UNREADABLE } from "src/laws/histories/vocabulary";
import { createMockAdapter } from "src/mock/createMockAdapter";
import { assertUnreachable } from "src/utils/common/assertUnreachable";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";

const KEY = "silo:word";

export type Act =
  | "set"
  | "remove"
  | "answer the oldest"
  | "answer the newest"
  | "fail the oldest"
  | "somebody else writes"
  | "somebody else writes, and only that is said"
  | "the storage cannot read"
  | "reload"
  | "flush"
  | "release"
  | "dispose";

/** Where an application can be called back, and act again from the inside. */
export type Moment = "value" | "status" | "event";

export type Reaction = { moment: Moment; at: number; act: Act };

export const EVERY_ACT: Act[] = [
  "set",
  "remove",
  "answer the oldest",
  "answer the newest",
  "fail the oldest",
  "somebody else writes",
  "somebody else writes, and only that is said",
  "the storage cannot read",
  "reload",
  "flush",
];

export const EVERY_END: Act[] = ["release", "dispose"];

export const EVERY_MOMENT: Moment[] = ["value", "status", "event"];

/** Every order of `length` acts, shorter ones included. */
export const listOrders = <TAct>(acts: TAct[], length: number): TAct[][] => {
  if (length === 0) {
    return [[]];
  }

  const shorter = listOrders(acts, length - 1);

  return [
    ...shorter,
    ...shorter
      .filter((order) => order.length === length - 1)
      .flatMap((order) => acts.map((act) => [...order, act])),
  ];
};

const settled = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Plays one order against the real Silo, and at the end lets the storage answer everything. It
 * needs no model: each law is checked where it can be seen, and what broke is written down.
 */
export const playOrder = async (acts: Act[], reactions: Reaction[] = []) => {
  const broken = new Set<string>();
  const mock = createMockAdapter({ mode: "async", hold: true });

  mock.store.set(KEY, "stored");

  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { word: value<string>({ fallback: FALLBACK }) },
      },
    },
  });

  const word = silo.value("word");
  let written = 0;
  let calls = 0;
  let hasFailed = false;
  let isOver = false;
  let isReleased = false;
  // A change from outside that comes under an open write is dropped. The documentation says so.
  let isDropped = false;
  let toldFirst = word.get();
  let toldLast = word.get();
  const barriers: { state: string; name: string }[] = [];

  const count: Record<Moment, number> = { value: 0, status: 0, event: 0 };

  const react = (moment: Moment) => {
    const at = count[moment];

    count[moment] += 1;
    reactions
      .filter((reaction) => reaction.moment === moment && reaction.at === at)
      .forEach(({ act }) => perform(act));
  };

  const openCalls = () => mock.calls.filter(({ pending }) => pending);

  const isWriting = () =>
    openCalls().some(({ operation }) => operation !== "get");

  const watch = (name: string, promise: Promise<void>) => {
    const barrier = { state: "waiting", name };

    barriers.push(barrier);
    promise.then(
      () => {
        barrier.state = "resolved";
      },
      () => {
        barrier.state = "rejected";
      },
    );
  };

  const change = (next: string | undefined) => {
    calls += 1;

    const call = calls;

    if (next === undefined) {
      word.remove();
    } else {
      word.set(next);
    }

    // Unless a listener did something newer from the inside.
    if (call === calls && !isOver && !isReleased) {
      if (word.get() !== (next ?? FALLBACK)) {
        broken.add("what was set is not shown at once");
      }
    }
  };

  const perform = (act: Act) => {
    if (act === "set") {
      written += 1;
      change(`mine ${written}`);
    } else if (act === "remove") {
      change(undefined);
    } else if (act === "answer the oldest") {
      openCalls().at(0)?.settle();
    } else if (act === "answer the newest") {
      openCalls().at(-1)?.settle();
    } else if (act === "fail the oldest") {
      const call = openCalls().at(0);

      hasFailed = hasFailed || (call !== undefined && call.operation !== "get");
      call?.fail(new Error(DISK));
    } else if (act === "somebody else writes") {
      written += 1;
      calls += 1;
      isDropped = isDropped || isWriting();
      mock.store.set(KEY, `theirs ${written}`);
      mock.emit({ key: KEY, value: `theirs ${written}` });
    } else if (act === "somebody else writes, and only that is said") {
      written += 1;
      calls += 1;
      isDropped = isDropped || isWriting();
      mock.store.set(KEY, `theirs ${written}`);
      mock.emit({ key: null });
    } else if (act === "the storage cannot read") {
      mock.emit({ key: KEY, error: { cause: new Error(UNREADABLE) } });
    } else if (act === "reload") {
      watch("reload", word.reload());
    } else if (act === "flush") {
      watch("flush", word.flush());
    } else if (act === "release") {
      // From here on the handle keeps its last snapshot and ignores writes.
      isReleased = true;
      watch("release", silo.release());
    } else if (act === "dispose") {
      isOver = true;
      silo.dispose();
    } else {
      assertUnreachable(act);
    }
  };

  word.subscribe(() => {
    if (isOver) {
      broken.add("a listener is told after the end");
    }

    toldFirst = word.get();
    react("value");
  });
  word.status.subscribe(() => {
    if (isOver) {
      broken.add("a listener is told after the end");
    }

    react("status");
  });
  word.subscribe(() => {
    toldLast = word.get();
  });

  silo.diagnostics.events.subscribe(() => {
    react("event");
  });

  for (const act of acts) {
    perform(act);
    await settled();
  }

  // Everything is answered now, the oldest first, and nothing fails any more.
  for (let round = 0; round < 40 && openCalls().length > 0; round += 1) {
    openCalls().at(0)?.settle();
    await settled();
  }

  const stored = mock.store.get(KEY) ?? FALLBACK;
  const status = word.status.get();

  if (openCalls().length > 0) {
    broken.add("the storage is asked for ever");
  }

  for (const { state, name } of barriers) {
    if (state === "waiting") {
      broken.add(`a ${name} is never answered`);
    }
  }

  if (!isOver && !isReleased) {
    if (toldFirst !== word.get() || toldLast !== word.get()) {
      broken.add("a listener has not heard the last value");
    }

    if (status.state === "hydrating") {
      broken.add("the first read never ends");
    }

    const isWriteError =
      status.state === "error" && status.error.phase === "write";

    if (word.get() !== stored && !isDropped) {
      if (!isWriteError && status.state !== "error") {
        broken.add(
          hasFailed
            ? "a failed write is told nowhere"
            : "what is shown is not what is stored",
        );
      }
    }
  }

  // Its last event may still call a reaction, which then acts on a store that is over.
  isOver = true;
  silo.dispose();

  return [...broken];
};
