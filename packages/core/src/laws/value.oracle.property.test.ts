import { oracleProperty, pass } from "@tanstack/oracles";
import { changeFrame } from "src/laws/checks/changeFrame";
import { compareFrames } from "src/laws/checks/compareFrames";
import { listMoments, STATES } from "src/laws/checks/listMoments";
import { storyArbitrary } from "src/laws/histories/storyArbitrary";
import { runHistory } from "src/laws/runHistory";
import { foldHistory } from "src/laws/truth/foldHistory";
import type { History } from "src/laws/types/History";
import type { Step } from "src/laws/types/Step";

/*
 * One value, whatever its owner, its storage and somebody else do, in any order.
 *
 * What is shown is the last thing that was set, or heard while nothing of ours was on its way. The
 * storage takes one write at a time and then the latest one. An answer to a question that was
 * asked before a write says nothing any more.
 *
 * How the oracle knows: `truth/foldHistory.ts` tells the same story with the words of the
 * documentation. It counts writes and nothing else, has no queue, no revisions and no promises,
 * and uses no code of Silo. After each step the two have to agree on everything that can be seen.
 *
 * It plays one value. Several values, scopes, tabs and migrations are in `tabs.tear.ts`, and what
 * a listener does while it is told is in `orders.test.ts`.
 */
const LAWS = {
  shown:
    "what is shown is the last thing that was set, or heard while no write was open",
  status:
    "a failure is told in the status, and goes away with the next thing that is accepted",
  told: "a subscriber is told once for each change, and reads it then",
  open: "one write is on its way and the latest one waits, and a read is asked for once",
  stored: "the storage converges on the latest write",
  promises:
    "a promise settles when its question is answered, and never before that",
  threw: "only the codec's own refusal to encode reaches the caller",
};

const after =
  (...steps: Step[]) =>
  ({ steps: generated }: History): History => ({
    mode: "async",
    stored: { value: "a" },
    steps: [...steps, ...generated.slice(0, 8)],
  });

const SET_A: Step = { kind: "set", value: "a" };
const SET_B: Step = { kind: "set", value: "b" };
const ANSWER: Step = { kind: "answer", at: 0 };
const FAIL: Step = { kind: "fail", at: 0 };
const X: Step = { kind: "outside", stored: { value: "x" } };

const { SILO_RUNS = "500" } = process.env;

oracleProperty({
  id: "silo/value",
  law: {
    statement:
      "For every history of one value, what is shown, its status, what subscribers hear, what the storage is asked and what becomes of each promise is what the documentation says.",
    authority:
      "docs/hydration-and-flush.md; docs/external-observation.md, A local write always wins; docs/errors-and-recovery.md; docs/ttl.md; docs/reactive-values.md",
    limits:
      "One value in the default storage. The storage changes when it answers, and somebody else's change is heard when it is stored.",
  },
  owns: [
    "src/utils/internal/values/ValueRecord.ts",
    "src/utils/internal/values/WriteQueue.ts",
    "src/utils/internal/values/ValueCodec.ts",
  ],
  histories: {
    arbitrary: storyArbitrary,
    runs: Number.parseInt(SILO_RUNS, 10),
    fixedSeeds: [20_261_226],
    states: STATES,
    constructed: [
      {
        name: "two writes, and the first one fails",
        enters: ["a write waits behind another", "an older write fails"],
        build: after(ANSWER, SET_A, SET_B, FAIL),
      },
      {
        name: "the only write fails",
        enters: ["the latest write fails"],
        build: after(ANSWER, SET_B, FAIL),
      },
      {
        name: "somebody else writes while our write is open",
        enters: ["an outside change comes while a write is open"],
        build: after(ANSWER, SET_B, X, ANSWER),
      },
      {
        name: "somebody else writes before the first read answers",
        enters: ["an outside change comes before the first read answers"],
        build: after(X, ANSWER),
      },
      {
        name: "a value arrives at the moment it expires",
        enters: ["a value has just expired"],
        build: after(ANSWER, {
          kind: "outside",
          stored: { value: "x", expiresIn: 0 },
        }),
      },
      {
        name: "a reload is asked for while a write is open",
        enters: ["a reload waits for a write"],
        build: after(ANSWER, SET_B, { kind: "reload" }, ANSWER, ANSWER),
      },
      {
        name: "the end comes while a write is open",
        enters: ["it ends with a write open"],
        build: after(ANSWER, SET_B, { kind: "flush" }, { kind: "dispose" }),
      },
      {
        name: "a reload fails",
        enters: ["a read fails after the first one"],
        build: after(ANSWER, { kind: "reload" }, FAIL),
      },
    ],
  },
  model: foldHistory,
  reached: (history, _trace, frames) => listMoments(history, frames),
  driver: async (history, observe) => {
    for (const frame of await runHistory(history)) {
      observe("step", frame);
    }
  },
  check: (_history, trace, frames) =>
    compareFrames(trace, frames, LAWS) ?? pass,
  calibrations: [
    {
      name: "an old read replaces a write",
      law: LAWS.shown,
      corrupt: (trace) =>
        changeFrame(trace, ({ shown }) => ({ shown: `${shown} of before` })),
    },
    {
      name: "a failed write is told nowhere",
      law: LAWS.status,
      history: { constructed: "the only write fails" },
      corrupt: (trace) =>
        changeFrame(trace, ({ status }) => ({
          status: status === "ready" ? "write disk" : "ready",
        })),
    },
    {
      name: "a change is told twice",
      law: LAWS.told,
      corrupt: (trace) =>
        changeFrame(trace, ({ told, shown }) => ({ told: [...told, shown] })),
    },
    {
      name: "a write is sent that should wait",
      law: LAWS.open,
      corrupt: (trace) =>
        changeFrame(trace, ({ open }) => ({ open: [...open, "write early"] })),
    },
    {
      name: "the storage keeps an older write",
      law: LAWS.stored,
      corrupt: (trace) => changeFrame(trace, () => ({ stored: "older" })),
    },
    {
      name: "a flush is done before its write",
      law: LAWS.promises,
      corrupt: (trace) =>
        changeFrame(trace, ({ promises }) => ({
          promises: [...promises, "flush resolved"],
        })),
    },
    {
      name: "a refused write throws out of `set`",
      law: LAWS.threw,
      corrupt: (trace) => changeFrame(trace, () => ({ threw: "disk" })),
    },
  ],
});
