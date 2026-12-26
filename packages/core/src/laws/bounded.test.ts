import { DISK, FALLBACK, UNREADABLE } from "src/laws/histories/vocabulary";
import { createMockAdapter } from "src/mock/createMockAdapter";
import type { MockCall } from "src/mock/createMockAdapter";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";
import { expect, test } from "vitest";

/*
 * A listener that acts each time it is called, also on a storage that stays broken. Silo asks the
 * storage for what was requested and never adds anything, so nothing goes round by itself.
 */

type Act = "reload" | "release" | "set" | "set another" | "remove" | "clear";

type Trigger = "nothing" | "set" | "reload" | "theirs" | "all" | "unreadable";

const MODES = ["sync", "async"] as const;
const BROKEN = ["nothing", "reads", "writes", "reads and writes"];
const MOMENTS = ["value", "status", "event"];
const TRIGGERS: Trigger[] = [
  "nothing",
  "set",
  "reload",
  "theirs",
  "all",
  "unreadable",
];

const KEY = "silo:users:1:word";

/** Two things happen, the start and one more, and each may cost its own operation and one read by the listener. */
const BUDGET = 4;

/** A listener that writes on every call would be called for ever. This one gets tired. */
const REACTIONS = 40;

const settled = () => new Promise((resolve) => setImmediate(resolve));

const play = async (
  mode: "sync" | "async",
  broken: string,
  moment: string,
  act: Act,
  trigger: Trigger,
) => {
  let calls = 0;
  let reactions = 0;

  const onCall = ({ operation }: MockCall) => {
    calls += 1;

    if (broken.includes(operation === "get" ? "reads" : "writes")) {
      throw new Error(DISK);
    }
  };

  const { adapter, store, emit } =
    mode === "sync"
      ? createMockAdapter({ mode: "sync", onCall })
      : createMockAdapter({ mode: "async", onCall });

  store.set(KEY, "stored");

  const silo = new Silo({
    storages: {
      default: {
        adapters: [adapter],
        schema: { word: value({ fallback: FALLBACK }) },
      },
    },
  });

  const scope = silo.scope("users:1");
  const word = scope.value("word");
  // Whether it is refused is not the question here.
  const ignore = (promise: Promise<void>) => {
    promise.catch(() => null);
  };

  const acts: Record<Act, () => void> = {
    reload: () => ignore(word.reload()),
    release: () => ignore(scope.release()),
    set: () => word.set("mine"),
    "set another": () => word.set(`mine ${reactions}`),
    remove: () => word.remove(),
    clear: () => ignore(scope.clear()),
  };

  const triggers: Record<Trigger, () => void> = {
    nothing: () => {},
    set: () => word.set("first"),
    reload: () => ignore(word.reload()),
    theirs: () => {
      store.set(KEY, "theirs");
      emit({ key: KEY, value: "theirs" });
    },
    all: () => {
      store.set(KEY, "theirs");
      emit({ key: null });
    },
    unreadable: () =>
      emit({ key: KEY, error: { cause: new Error(UNREADABLE) } }),
  };

  const react = () => {
    if (reactions < REACTIONS) {
      reactions += 1;
      acts[act]();
    }
  };

  if (moment === "value") {
    word.subscribe(react);
  } else if (moment === "status") {
    word.status.subscribe(react);
  } else {
    silo.diagnostics.events.subscribe(react);
  }

  await settled();
  triggers[trigger]();

  // Each round of a listener that goes on takes one turn, and an endless one more than all of these.
  for (let turn = 0; turn < REACTIONS * 2; turn += 1) {
    await settled();
  }

  silo.dispose();

  return { calls, reactions };
};

const listWorst = async (
  acts: Act[],
  measure: (played: { calls: number; reactions: number }) => number,
) => {
  const worst: string[] = [];

  for (const mode of MODES) {
    for (const broken of BROKEN) {
      for (const moment of MOMENTS) {
        for (const act of acts) {
          for (const trigger of TRIGGERS) {
            const played = await play(mode, broken, moment, act, trigger);

            if (measure(played) > BUDGET) {
              worst.push(
                `${mode}, ${broken} broken, ${trigger}: ${act} on every ${moment} asked ${played.calls} times`,
              );
            }
          }
        }
      }
    }
  }

  return worst;
};

test("a listener that asks on every call makes no endless loop, also when the storage stays broken", async () => {
  expect(await listWorst(["reload", "release"], ({ calls }) => calls)).toEqual(
    [],
  );
});

test("a listener that writes on every call causes one operation for each write, and nothing else", async () => {
  expect(
    await listWorst(
      ["set", "set another", "remove", "clear"],
      ({ calls, reactions }) => calls - reactions,
    ),
  ).toEqual([]);
});
