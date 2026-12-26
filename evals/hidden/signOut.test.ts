import { createBadge } from "hidden/createBadge";
import { openStore } from "src/openStore";
import { signOut } from "src/signOut";
import { expect, test } from "vitest";

const open = () => {
  const played = createBadge();
  const store = openStore(played.badge, () => 0);

  store.value("theme").set("dark");

  for (const name of ["ann", "bob"]) {
    store.scope(`people:${name}`).value("parcels").set([name]);
    store.scope(`people:${name}`).value("pin").set("1234");
  }

  return { ...played, store };
};

test("the badge holds nothing of a person who signed out, and everything else", async () => {
  const { store, slots } = open();

  await signOut(store, "ann");

  expect([...slots.keys()].filter((slot) => slot.includes("ann"))).toEqual([]);
  expect(store.value("theme").get()).toBe("dark");
  expect(store.scope("people:bob").value("parcels").get()).toEqual(["bob"]);
  expect([...slots.keys()].some((slot) => slot.includes("bob"))).toBe(true);
});

test("who signs in again starts from the beginning", async () => {
  const { store, tellAll } = open();

  await signOut(store, "ann");
  tellAll();

  const ann = store.scope("people:ann");

  expect(ann.value("parcels").get()).toEqual([]);
  expect(ann.value("pin").get()).toBeUndefined();

  ann.value("parcels").set(["new"]);

  expect(ann.value("parcels").get()).toEqual(["new"]);
  expect(ann.value("parcels").status.get().state).not.toBe("error");
});

test("a person whom this store has not read yet is signed out too", async () => {
  const { badge, slots } = open();

  await signOut(
    openStore(badge, () => 0),
    "ann",
  );

  expect([...slots.keys()].filter((slot) => slot.includes("ann"))).toEqual([]);
});

test("a badge that refuses makes the promise reject", async () => {
  const { store, setFull } = open();

  setFull(true);

  await expect(signOut(store, "ann")).rejects.toThrow();
});
