import { assert, choice, host, test } from "@anomaly/tear/mbt";
import type { Choice } from "@anomaly/tear/mbt";
import { PLACES, SCOPES, TwoTabs, WHO } from "src/laws/TwoTabs.fixture";
import type { Act, Seat } from "src/laws/types/TwoTabs";

type Snapshot = {
  problems: string[];
  seats: Seat[] | null;
  hasFailed: boolean;
};

const tabs = host<TwoTabs, Act, null, Snapshot>({
  open: () => new TwoTabs(),
  act: async (app, act) => {
    await app.perform(act);

    return null;
  },
  observe: (app) => ({
    problems: [...app.problems],
    seats: app.read(),
    hasFailed: app.hasFailed,
  }),
  close: (app) => {
    app.close();
  },
});

const CHOICES: Choice<Act>[] = [
  ...[0, 1, 2, 3].map((at) => choice<Act>({ op: "answer", at }, 40)),
  ...[0, 1, 2, 3].map((at) => choice<Act>({ op: "reach", at }, 20)),
  choice<Act>({ op: "answer all" }, 40),
  choice<Act>({ op: "fail", at: 0 }, 4),
  choice<Act>({ op: "wait", milliseconds: 9 }, 6),
  choice<Act>({ op: "wait", milliseconds: 1 }, 6),
  ...WHO.flatMap((who) => [
    choice<Act>({ op: "flush", who }, 10),
    choice<Act>({ op: "renew", who }, 4),
    ...PLACES.flatMap((place) => [
      choice<Act>({ op: "set", who, place }, place.scope === "" ? 12 : 4),
      choice<Act>({ op: "remove", who, place }, 2),
      choice<Act>({ op: "reload", who, place }, 2),
    ]),
    ...SCOPES.flatMap((scope) => [
      choice<Act>({ op: "clear", who, scope }, 2),
      choice<Act>({ op: "release", who, scope }, 3),
    ]),
  ]),
];

export default test<Act, undefined, { tabs: typeof tabs }>({
  id: "two-tabs",
  description:
    "Two stores on one storage that answers in any order, with scopes, two storages, expiry and migrations that can fail: when everything has answered, each shows what is stored or says why not, and no barrier is done too early.",
  maxSteps: 40,
  hosts: { tabs },
  cover: {
    "both show a value, and nothing is open": 20,
    "it was quiet after a failure": 5,
  },
  choices: () => CHOICES,
  act: ({ hosts }, act) => {
    hosts.tabs.send(act);
  },
  check: (world) => {
    const { problems, seats, hasFailed } = world.snapshots.tabs;

    assert(problems.length === 0, problems[0] ?? "no problem");

    if (seats === null) {
      return;
    }

    if (hasFailed) {
      world.collect("it was quiet after a failure");
    } else if (seats.length > 1) {
      world.collect("both show a value, and nothing is open");
    }

    for (const { shown, heard, stored, status } of seats) {
      assert(heard === shown, `${shown} is shown, and ${heard} was told`);
      assert(status !== "hydrating", "a first read never ends");
      assert(hasFailed || status === "ready", "an error without a failure");
      assert(
        status === "error" || shown === stored,
        `${shown} is shown, and ${stored} is stored`,
      );
    }
  },
});
