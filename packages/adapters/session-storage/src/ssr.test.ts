// @vitest-environment node

import { sessionStorage } from "src/sessionStorage";
import { expect, test, vi } from "vitest";

// This file runs with no DOM at all, which is the render this adapter has to
// survive before the client ever mounts.
test("a server render costs nothing and reads as empty", () => {
  const adapter = sessionStorage();

  expect(adapter.native).toBeNull();
  expect(adapter.get("silo:theme")).toBeUndefined();
  expect(adapter.keys?.()).toEqual([]);
  expect(adapter.mode).toBe("sync");
  adapter.dispose();
});

test("a write on the server names what is missing", () => {
  const adapter = sessionStorage();

  expect(() => adapter.set("silo:theme", "dark")).toThrow(
    'Cannot write "silo:theme" through the session-storage adapter: this environment has no sessionStorage, so nothing was persisted.',
  );
  expect(() => adapter.remove("silo:theme")).toThrow(
    'Cannot remove "silo:theme" through the session-storage adapter: this environment has no sessionStorage, so nothing was persisted.',
  );
  adapter.dispose();
});

test("observing on the server is a no-op", () => {
  const adapter = sessionStorage();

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
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  });

  const adapter = sessionStorage();

  expect(adapter.native).toBeNull();
  expect(adapter.available()).toBe(false);
  expect(() => adapter.set("silo:user", "ada")).toThrow(
    "this environment has no sessionStorage",
  );
  expect(values.size).toBe(0);
  expect(() => adapter.observe?.(() => {})()).not.toThrow();

  adapter.dispose();
  vi.unstubAllGlobals();
});
