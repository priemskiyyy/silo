import {
  DISK,
  FALLBACK,
  LIFETIME,
  toRaw,
  UNDECODABLE,
  UNENCODABLE,
  UNREADABLE,
} from "src/laws/histories/vocabulary";
import { describeRaw } from "src/laws/truth/describeRaw";
import type { Frame } from "src/laws/types/Frame";
import type { History } from "src/laws/types/History";
import type { Step } from "src/laws/types/Step";
import { createMockAdapter } from "src/mock/createMockAdapter";
import { assertUnreachable } from "src/utils/common/assertUnreachable";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";

const KEY = "silo:word";

const say = (cause: unknown) => {
  if (!(cause instanceof Error)) {
    return "not an error";
  }

  return cause.message.startsWith("This Silo was disposed")
    ? "disposed"
    : cause.message;
};

// Later than every promise that a step can settle.
const settled = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

const Schema = {
  word: value<string>({
    fallback: FALLBACK,
    expires: { in: LIFETIME },
    codec: {
      encode: (word) => {
        if (word === UNENCODABLE) {
          throw new Error(UNENCODABLE);
        }

        return word;
      },
      decode: (raw) => {
        if (typeof raw !== "string" || raw === UNDECODABLE) {
          throw new Error(UNDECODABLE);
        }

        return raw;
      },
    },
  }),
};

/** Lives one history through the public API of the real Silo, and writes down what can be seen after each step. */
export const runHistory = async ({
  mode,
  stored,
  steps,
}: History): Promise<Frame[]> => {
  let now = 0;
  let failsNext = false;

  const options = {
    hold: true,
    onCall: () => {
      if (!failsNext) {
        return;
      }

      failsNext = false;

      throw new Error(DISK);
    },
  };

  const mock =
    mode === "sync"
      ? createMockAdapter({ ...options, mode: "sync" })
      : createMockAdapter({ ...options, mode: "async" });

  const store = (next: unknown) => {
    if (next === undefined) {
      mock.store.delete(KEY);
    } else {
      mock.store.set(KEY, next);
    }
  };

  store(toRaw(stored, now));

  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: Schema } },
    now: () => now,
  });

  const word = silo.value("word");
  const promises: string[] = [];
  let told: string[] = [];
  let threw: string | null = null;

  word.subscribe(() => {
    told.push(word.get());
  });

  const ask = (what: "flush" | "reload" | "hydrated") => {
    const at = promises.length;

    promises.push(`${what} waiting`);
    word[what]().then(
      () => {
        promises[at] = `${what} resolved`;
      },
      (cause: unknown) => {
        promises[at] = `${what} rejected ${say(cause)}`;
      },
    );
  };

  const openCalls = () => mock.calls.filter(({ pending }) => pending);

  const answer = (step: Extract<Step, { at: number }>) => {
    if (mode === "sync") {
      failsNext = failsNext || step.kind === "fail";

      return;
    }

    const open = openCalls();
    const call = open[step.at % Math.max(open.length, 1)];

    if (step.kind === "answer") {
      call?.settle();
    } else {
      call?.fail(new Error(DISK));
    }
  };

  const perform = (step: Step) => {
    if (step.kind === "wait") {
      now += step.milliseconds;
    } else if (step.kind === "set") {
      try {
        word.set(step.value);
      } catch (cause) {
        threw = say(cause);
      }
    } else if (step.kind === "remove") {
      word.remove();
    } else if (step.kind === "answer" || step.kind === "fail") {
      answer(step);
    } else if (step.kind === "outside") {
      store(toRaw(step.stored, now));
      mock.emit({ key: KEY, value: toRaw(step.stored, now) });
    } else if (step.kind === "everything") {
      store(toRaw(step.stored, now));
      mock.emit({ key: null });
    } else if (step.kind === "unreadable") {
      mock.emit({ key: KEY, error: { cause: new Error(UNREADABLE) } });
    } else if (step.kind === "dispose") {
      silo.dispose();
    } else if (
      step.kind === "flush" ||
      step.kind === "reload" ||
      step.kind === "hydrated"
    ) {
      ask(step.kind);
    } else {
      assertUnreachable(step.kind);
    }
  };

  const look = (): Frame => {
    const status = word.status.get();

    const frame = {
      shown: word.get(),
      status:
        status.state === "error"
          ? `${status.error.phase} ${say(status.error.cause)}`
          : status.state,
      told,
      stored: describeRaw(mock.store.get(KEY)),
      open: openCalls().map(({ operation, value: raw }) =>
        operation === "get" ? "get" : `write ${describeRaw(raw)}`,
      ),
      promises: [...promises],
      threw,
    };

    told = [];
    threw = null;

    return frame;
  };

  await settled();

  const frames = [look()];

  for (const step of steps) {
    perform(step);
    // At once, before any promise: what a component would render next.
    const shown = word.get();

    await settled();

    if (step.kind === "set" && word.get() !== shown) {
      told.push(`${shown} was shown at once, and ${word.get()} later`);
    }

    frames.push(look());
  }

  silo.dispose();

  return frames;
};
