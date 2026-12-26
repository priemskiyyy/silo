import { createBadge } from "hidden/createBadge";
import { openStore } from "src/openStore";
import { expect, test } from "vitest";

const openOld = () => {
  const played = createBadge();

  played.slots.set("theme", "night");
  played.slots.set("parcels/ann", "17,204");
  played.slots.set("parcels/bob", "42");
  played.slots.set("door", "open {");

  return { ...played, store: openStore(played.badge, () => 0) };
};

test("who comes with an old badge finds the theme", () => {
  expect(openOld().store.value("theme").get()).toBe("dark");
});

test("who comes with an old badge finds the parcels, and one that looks like a number is a string", () => {
  const { store } = openOld();

  expect(store.scope("people:ann").value("parcels").get()).toEqual([
    "17",
    "204",
  ]);
  expect(store.scope("people:bob").value("parcels").get()).toEqual(["42"]);
});

test("the old slots are gone, and the slot of another program is not touched", () => {
  const { slots } = openOld();

  expect(slots.has("theme")).toBe(false);
  expect(slots.has("parcels/ann")).toBe(false);
  expect(slots.has("parcels/bob")).toBe(false);
  expect(slots.get("door")).toBe("open {");
});

test("an app that was opened with an old badge can save, also for the next time", () => {
  const { badge, store } = openOld();

  store.value("theme").set("light");
  store.scope("people:ann").value("parcels").set(["new"]);

  expect(store.value("theme").status.get().state).toBe("ready");

  const next = openStore(badge, () => 0);

  expect(next.value("theme").get()).toBe("light");
  expect(next.scope("people:ann").value("parcels").get()).toEqual(["new"]);
});
