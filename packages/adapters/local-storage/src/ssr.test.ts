// @vitest-environment node

import { localStorage } from "src/localStorage";
import { expect, test, vi } from "vitest";

// This file runs with no DOM at all, which is the render this adapter has to
// survive before the client ever mounts.
test("a server render costs nothing and reads as empty", () => {
  const adapter = localStorage();

  expect(adapter.native).toBeNull();
  expect(adapter.get("silo:theme")).toBeUndefined();
  expect(adapter.keys?.()).toEqual([]);
  expect(adapter.mode).toBe("sync");
  adapter.dispose();
});

test("a write on the server names what is missing", () => {
  const adapter = localStorage();

  expect(() => adapter.set("silo:theme", "dark")).toThrow(
    'Cannot write "silo:theme" through the local-storage adapter: this environment has no localStorage, so nothing was persisted.',
  );
  expect(() => adapter.remove("silo:theme")).toThrow(
    'Cannot remove "silo:theme" through the local-storage adapter: this environment has no localStorage, so nothing was persisted.',
  );
  adapter.dispose();
});

test("observing on the server is a no-op", () => {
  const adapter = localStorage();

  if (typeof adapter.observe !== "function") {
    throw new Error("the adapter must expose observe on every platform");
  }

  const stop = adapter.observe(() => {
    throw new Error("a server has nothing to observe");
  });

  expect(() => stop()).not.toThrow();
  adapter.dispose();
});

test("a storage that the server's runtime has itself is not used, because all requests would share it", () => {
  const values = new Map<string, string>();

  // Node 25 and later have one for the whole process, and no storage events.
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  });

  const adapter = localStorage();

  expect(adapter.native).toBeNull();
  expect(adapter.available()).toBe(false);
  expect(() => adapter.set("silo:user", "ada")).toThrow(
    "this environment has no localStorage",
  );
  expect(values.size).toBe(0);
  expect(() => adapter.observe?.(() => {})()).not.toThrow();

  adapter.dispose();
  vi.unstubAllGlobals();
});
