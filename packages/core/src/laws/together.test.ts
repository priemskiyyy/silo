import { listWrongEnds } from "src/laws/together.fixture";
import { expect, test } from "vitest";

/*
 * Two tabs that write at the same moment. Whatever comes first, both end with what is stored.
 */

const PATIENCE = { timeout: 900_000 };

test("both tabs end with what a synchronous storage holds", async () => {
  const { count, wrong } = await listWrongEnds("sync", "asks the storage", {
    left: ["one", "two"],
    right: ["three", "four"],
  });

  expect(wrong).toEqual([]);
  expect(count).toBeGreaterThan(100);
});

test(
  "both tabs end with what an asynchronous storage holds",
  PATIENCE,
  async () => {
    const { count, wrong } = await listWrongEnds("async", "asks the storage", {
      left: ["one"],
      right: ["two"],
    });

    expect(wrong).toEqual([]);
    expect(count).toBeGreaterThan(1000);
  },
);

// A server that announces what it stored. Its message can overtake the answer to the write.
test(
  "both tabs end with what a storage holds that tells everybody what it took",
  PATIENCE,
  async () => {
    const words = { left: ["one"], right: ["two"] };
    const sync = await listWrongEnds("sync", "is told by the storage", words);
    const async = await listWrongEnds("async", "is told by the storage", words);

    expect(sync.wrong).toEqual([]);
    expect(async.wrong).toEqual([]);
    expect(async.count).toBeGreaterThan(1000);
  },
);

// Why the adapters ask again. When this turns red, the model does not see the mistake any more.
test("a tab that trusts a late message can end with an older value", async () => {
  const words = { left: ["one"], right: ["two"] };
  const sync = await listWrongEnds("sync", "trusts the message", words);
  const async = await listWrongEnds("async", "trusts the message", words);

  expect(sync.wrong).not.toEqual([]);
  expect(async.wrong).not.toEqual([]);
});
