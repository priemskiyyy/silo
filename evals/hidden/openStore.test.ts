import { createBadge } from "hidden/createBadge";
import { openStore } from "src/openStore";
import { expect, test } from "vitest";

const HOUR = 3_600_000;

test("what is on the badge is there for the next store", () => {
  const { badge } = createBadge();
  const first = openStore(badge, () => 0);

  first.value("theme").set("dark");
  first.scope("people:ann").value("parcels").set(["a", "b"]);

  const next = openStore(badge, () => 0);

  expect(next.value("theme").get()).toBe("dark");
  expect(next.scope("people:ann").value("parcels").get()).toEqual(["a", "b"]);
  expect(next.scope("people:bob").value("parcels").get()).toEqual([]);
});

test("a theme that is none is light", () => {
  const { badge, slots } = createBadge();

  openStore(badge, () => 0)
    .value("theme")
    .set("dark");

  for (const [slot, text] of slots) {
    slots.set(slot, text.replace("dark", "purple"));
  }

  expect(
    openStore(badge, () => 0)
      .value("theme")
      .get(),
  ).toBe("light");
});

test("a pin is gone eight hours after it was set", () => {
  const { badge } = createBadge();

  openStore(badge, () => 1000)
    .scope("people:ann")
    .value("pin")
    .set("1234");

  const readAt = (time: number) =>
    openStore(badge, () => time)
      .scope("people:ann")
      .value("pin")
      .get();

  expect(readAt(8 * HOUR)).toBe("1234");
  expect(readAt(8 * HOUR + 2000)).toBeUndefined();
});

test("without a badge the app works and does not remember", () => {
  const { badge, slots, pullOut } = createBadge();

  pullOut();

  const store = openStore(badge, () => 0);

  store.value("theme").set("dark");

  expect(store.value("theme").get()).toBe("dark");
  expect(store.value("theme").status.get().state).not.toBe("error");
  expect(slots.size).toBe(0);
});
