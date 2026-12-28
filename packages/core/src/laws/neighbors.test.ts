import { EVERY_ACT, playNeighbors } from "src/laws/neighbors.fixture";
import type { Act, Reaction } from "src/laws/neighbors.fixture";
import { EVERY_MOMENT, listOrders } from "src/laws/orders.fixture";
import { expect, test } from "vitest";

/*
 * Every short order of what an application does to two values of one store, with one more act inside
 * of each callback. Nothing that it did last is lost.
 *
 * SILO_DEPTH says how long the orders are, counted with the act inside.
 */
const DEPTH = Number.parseInt(process.env.SILO_DEPTH ?? "3", 10);

/** The orders of the night take minutes. */
const PATIENCE = { timeout: 900_000 };

const PLACES = [0, 1, 2, 3, 4, 5];

const REACTIONS = EVERY_MOMENT.flatMap((moment) =>
  PLACES.flatMap((at) =>
    EVERY_ACT.map((act): Reaction => ({ moment, at, act })),
  ),
);

const expectNothingLost = async (
  mode: "sync" | "async",
  acts: Act[],
  reaction?: Reaction,
) => {
  const broken = await playNeighbors(mode, acts, reaction);

  if (broken.length > 0) {
    expect.fail(
      `${broken.join(", ")}: ${JSON.stringify({ mode, acts, reaction })}`,
    );
  }
};

test.for(["sync", "async"] as const)(
  "what an application did last to each of two values stays, also from inside any callback: %s",
  PATIENCE,
  async (mode) => {
    for (const acts of listOrders(EVERY_ACT, DEPTH - 1)) {
      await expectNothingLost(mode, acts);

      for (const reaction of REACTIONS) {
        await expectNothingLost(mode, acts, reaction);
      }
    }
  },
);
