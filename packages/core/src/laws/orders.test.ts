import {
  EVERY_ACT,
  EVERY_END,
  EVERY_MOMENT,
  listOrders,
  playOrder,
} from "src/laws/orders.fixture";
import type { Act, Reaction } from "src/laws/orders.fixture";
import { expect, test } from "vitest";

/*
 * Every short order, and not only the ones that a generator likes. The laws are checked on what
 * can be seen, without the fold of the oracle, so a mistake in one of the two does not hide here.
 *
 * SILO_DEPTH says how long the orders are. Each step more takes ten times longer.
 */
const DEPTH = Number.parseInt(process.env.SILO_DEPTH ?? "3", 10);

/** The orders of the night take minutes. */
const PATIENCE = { timeout: 900_000 };

const expectLaws = async (acts: Act[], reactions: Reaction[] = []) => {
  const broken = await playOrder(acts, reactions);

  if (broken.length > 0) {
    expect.fail(`${broken.join(", ")}: ${JSON.stringify({ acts, reactions })}`);
  }
};

test(
  "every order of what an owner, a storage and somebody else do keeps the laws",
  PATIENCE,
  async () => {
    for (const acts of listOrders(EVERY_ACT, DEPTH)) {
      await expectLaws(acts);
    }
  },
);

const BEFORE = listOrders<Act>(["set", "answer the oldest", "reload"], 1);

test(
  "whatever is done inside any callback keeps the laws",
  PATIENCE,
  async () => {
    for (const before of BEFORE) {
      for (const acts of listOrders(EVERY_ACT, DEPTH - 1)) {
        for (const moment of EVERY_MOMENT) {
          for (const act of EVERY_ACT) {
            for (const at of [0, 1, 2]) {
              await expectLaws([...before, ...acts], [{ moment, at, act }]);
            }
          }
        }
      }
    }
  },
);

test(
  "an end inside any callback is final, and leaves no promise open",
  PATIENCE,
  async () => {
    for (const acts of listOrders(EVERY_ACT, DEPTH - 1)) {
      for (const end of EVERY_END) {
        await expectLaws(["flush", "reload", ...acts, end]);

        for (const moment of EVERY_MOMENT) {
          for (const at of [0, 1, 2]) {
            await expectLaws(
              ["flush", "reload", ...acts, "set"],
              [{ moment, at, act: end }],
            );
          }
        }
      }
    }
  },
);
