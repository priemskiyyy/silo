import { testStorageAdapter } from "@priemskiyyy/silo/testing";
import { createBadge } from "hidden/createBadge";
import { fromBadge } from "src/fromBadge";
import { openStore } from "src/openStore";
import { expect, test } from "vitest";

const findSlot = (slots: Map<string, string>, word: string) => {
  const slot = [...slots.keys()].find((name) => name.includes(word));

  if (slot === undefined) {
    throw new Error(`No slot has "${word}" in its name.`);
  }

  return slot;
};

const open = () => {
  const played = createBadge();
  const store = openStore(played.badge, () => 0);

  return { ...played, store, theme: store.value("theme") };
};

testStorageAdapter({
  name: "badge",
  createAdapter: () => fromBadge(createBadge().badge),
});

test("what another program writes is shown when the badge tells about it", () => {
  const { theme, slots, change, tellAll } = open();

  theme.set("dark");
  tellAll();

  const slot = findSlot(slots, "theme");

  change(slot, slots.get(slot)?.replace("dark", "light") ?? "");
  tellAll();

  expect(theme.get()).toBe("light");
});

test("a badge that says everything changed is read again", () => {
  const { theme, wipe, tellAll } = open();

  theme.set("dark");
  tellAll();
  wipe();
  tellAll();

  expect(theme.get()).toBe("light");
});

test("late news about an own write brings nothing older back", () => {
  const { theme, tellNext, tellAll } = open();
  const shown: string[] = [];

  theme.set("dark");
  theme.set("light");
  theme.subscribe(() => shown.push(theme.get()));
  tellNext();

  expect(theme.get()).toBe("light");

  tellAll();

  expect(theme.get()).toBe("light");
  expect(shown).toEqual([]);
});

test("a bad contact during the news keeps what is shown, and the status has the error", () => {
  const { theme, slots, change, tellAll, setContactBad } = open();

  theme.set("dark");
  tellAll();

  const slot = findSlot(slots, "theme");

  change(slot, slots.get(slot)?.replace("dark", "light") ?? "");
  setContactBad(true);

  expect(tellAll).not.toThrow();
  expect(theme.get()).toBe("dark");
  expect(theme.status.get().state).toBe("error");
});

test("a write that the badge refuses is an error in the status", () => {
  const { theme, setFull } = open();

  setFull(true);
  theme.set("dark");

  expect(theme.get()).toBe("dark");
  expect(theme.status.get().state).toBe("error");
});

test("a store that is disposed leaves nobody at the badge, and the badge works", () => {
  const { badge, store, countListeners } = open();

  expect(countListeners()).toBeGreaterThan(0);

  store.dispose();

  expect(countListeners()).toBe(0);

  badge.write("another program", "text");

  expect(badge.read("another program")).toBe("text");
});
