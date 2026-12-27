import { createStorageAdapter } from "src/generators/createStorageAdapter";
import { createMockAdapter } from "src/mock/createMockAdapter";
import type { StorageChange } from "src/types/StorageChange";
import { deferred } from "src/utils/common/deferred";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";
import { expect, test, vi } from "vitest";

test("status listeners see the committed snapshot and can replace it", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const count = silo.value("count");
  const seen: unknown[] = [];
  count.status.subscribe(() => {
    seen.push(count.get());
    count.set(2);
  });
  count.set(1);

  expect(seen).toEqual([1]);
  expect(count.get()).toBe(2);
  mock.calls.find((call) => call.operation === "set")?.settle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  mock.calls.filter((call) => call.pending).forEach((call) => call.settle());
  await count.flush();
  expect(mock.store.get("silo:count")).toBe(2);
  silo.dispose();
});

test("a synchronous write failure publishes its optimistic value before recovery", async () => {
  const mock = createMockAdapter({
    onCall: (call) => {
      if (call.operation === "set" && call.value === 1) {
        throw new Error("refused");
      }
    },
  });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const count = silo.value("count");
  const seen: unknown[] = [];
  count.status.subscribe(() => {
    seen.push(count.get());
    if (count.status.get().state === "error") {
      count.set(2);
    }
  });
  count.set(1);

  expect(seen).toEqual([1, 2]);
  expect(count.get()).toBe(2);
  expect(mock.store.get("silo:count")).toBe(2);
  await count.flush();
  silo.dispose();
});

test("an outside reload asked for during a write begins when it is over", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const count = silo.value("count");
  mock.calls[0]?.settle();
  await count.hydrated();

  count.set(1);
  mock.emit({ key: null });
  expect(mock.calls.map(({ operation }) => operation)).toEqual(["get", "set"]);

  mock.calls[1]?.settle();
  await count.flush();
  expect(mock.calls.map(({ operation }) => operation)).toEqual([
    "get",
    "set",
    "get",
  ]);
  mock.calls[2]?.settle();
  await count.reload();

  expect(count.get()).toBe(1);
  expect(mock.store.get("silo:count")).toBe(1);
  silo.dispose();
});

const THEIRS: StorageChange = { key: "silo:count", value: { is: "theirs" } };
const ECHO: StorageChange = { key: "silo:count", value: { is: "mine" } };
const EVERYTHING: StorageChange = { key: null };
const UNREADABLE: StorageChange = {
  key: "silo:count",
  error: { cause: new Error("unreadable") },
};

test.each<{ name: string; heard: StorageChange[]; reads: number }>([
  { name: "nothing", heard: [], reads: 0 },
  { name: "its own echo", heard: [ECHO, ECHO], reads: 0 },
  { name: "somebody else's change", heard: [THEIRS], reads: 1 },
  { name: "a change of everything", heard: [EVERYTHING], reads: 1 },
  { name: "a change that cannot be read", heard: [UNREADABLE], reads: 1 },
  {
    name: "many changes",
    heard: [THEIRS, ECHO, THEIRS, EVERYTHING, UNREADABLE],
    reads: 1,
  },
])(
  "a write that hears $name is followed by $reads reads, and shows what is stored",
  async ({ heard, reads }) => {
    const mock = createMockAdapter({ mode: "async", hold: true });
    const silo = new Silo({
      storages: {
        default: {
          adapters: [mock.adapter],
          schema: { count: value({ fallback: { is: "nobody's" } }) },
        },
      },
    });
    const count = silo.value("count");
    mock.calls[0]?.settle();
    await count.hydrated();
    const told: string[] = [];
    count.subscribe(() => told.push(count.get().is));

    count.set({ is: "mine" });
    heard.forEach((change) => mock.emit(change));
    expect(count.get()).toEqual({ is: "mine" });
    mock.calls[1]?.settle();
    await count.flush();

    // The storage took both, and the other one last.
    mock.store.set("silo:count", { is: "theirs" });
    const later = mock.calls.slice(2);
    expect(later.map(({ operation }) => operation)).toEqual(
      Array.from({ length: reads }, () => "get"),
    );
    later.forEach((call) => call.settle());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(told).toEqual(reads === 0 ? ["mine"] : ["mine", "theirs"]);
    expect(count.status.get()).toEqual({ state: "ready" });
    expect(mock.calls).toHaveLength(2 + reads);
    silo.dispose();
  },
);

test("a newer write is the last word, and nothing is read behind it", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const count = silo.value("count");
  mock.calls[0]?.settle();
  await count.hydrated();

  count.set(1);
  mock.emit({ key: "silo:count", value: 7 });
  count.set(2);
  mock.calls[1]?.settle();
  await vi.waitFor(() => expect(mock.calls).toHaveLength(3));
  mock.calls[2]?.settle();
  await count.flush();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(mock.calls.map(({ operation }) => operation)).toEqual([
    "get",
    "set",
    "set",
  ]);
  expect(count.get()).toBe(2);
  silo.dispose();
});

test("a failed write that heard a change keeps its value, and nothing is read", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const count = silo.value("count");
  mock.calls[0]?.settle();
  await count.hydrated();

  count.set(1);
  mock.emit({ key: "silo:count", value: 7 });
  mock.calls[1]?.fail(new Error("quota"));
  await expect(count.flush()).rejects.toThrow("quota");
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(mock.calls).toHaveLength(2);
  expect(count.get()).toBe(1);
  expect(count.status.get()).toMatchObject({ error: { phase: "write" } });
  silo.dispose();
});

test("a removal of expired data that fails under somebody else's change reads it", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  mock.store.set("silo:token", { value: "old", expires: { at: 5 } });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { token: value({ fallback: "none", expires: { in: 5 } }) },
      },
    },
    now: () => 10,
  });
  const token = silo.value("token");
  mock.calls[0]?.settle();
  await token.hydrated();
  expect(mock.calls[1]?.operation).toBe("remove");

  mock.store.set("silo:token", "new");
  mock.emit({ key: "silo:token", value: "new" });
  mock.calls[1]?.fail(new Error("offline"));
  await vi.waitFor(() => expect(mock.calls).toHaveLength(3));
  mock.calls[2]?.settle();
  await vi.waitFor(() => expect(token.get()).toBe("new"));

  expect(token.status.get()).toEqual({ state: "ready" });
  silo.dispose();
});

test("what a synchronous storage tells inside its own write is the echo, whatever it looks like", () => {
  const stored = new Map<string, unknown>();
  let reads = 0;
  let report: (change: StorageChange) => void = () => {};
  const adapter = createStorageAdapter({
    mode: "sync",
    name: "echoing",
    native: null,
    available: () => true,
    dispose: () => {},
    get: (key) => {
      reads += 1;

      return stored.get(key);
    },
    set: (key, raw) => {
      stored.set(key, structuredClone(raw));
      report({ key, value: stored.get(key) });
    },
    remove: (key) => {
      stored.delete(key);
      report({ key, value: undefined });
    },
    observe: (listener) => {
      report = listener;

      return () => {};
    },
  });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [adapter],
        schema: { tags: value({ fallback: new Map<string, number>() }) },
      },
    },
  });
  const tags = silo.value("tags");
  const listener = vi.fn();
  tags.subscribe(listener);
  const mine = new Map([["a", 1]]);

  tags.set(mine);
  expect(tags.get()).toBe(mine);
  tags.remove();

  expect(tags.get()).toBe(tags.fallback);
  expect(listener).toHaveBeenCalledTimes(2);
  expect(reads).toBe(1);
  silo.dispose();
});

test("invalid outside data does not cancel initial hydration", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  mock.store.set("silo:name", "stored");
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: {
          name: value({
            fallback: "fallback",
            codec: {
              encode: (name: string) => name,
              decode: (raw: unknown) => {
                if (typeof raw !== "string") {
                  throw new Error("Expected string");
                }
                return raw;
              },
            },
          }),
        },
      },
    },
  });
  const name = silo.value("name");
  mock.emit({ key: "silo:name", value: 42 });
  mock.calls[0]?.settle();
  await name.hydrated();

  expect(name.get()).toBe("stored");
  expect(name.status.get()).toEqual({ state: "ready" });
  silo.dispose();
});

test.each(["sync", "async"])(
  "a throwing expiry getter reports hydration and external read failures (%s)",
  async (mode) => {
    const mock =
      mode === "async" ? createMockAdapter({ mode }) : createMockAdapter();
    const failure = new Error("Cannot read expiry");
    const raw = {
      value: "stored",
      get expires() {
        throw failure;
      },
    };
    mock.store.set("silo:token", raw);
    const silo = new Silo({
      storages: {
        default: {
          adapters: [mock.adapter],
          schema: {
            token: value({ fallback: "fallback", expires: { in: 1_000 } }),
          },
        },
      },
    });
    const token = silo.value("token");
    await token.hydrated();

    expect(token.get()).toBe("fallback");
    expect(token.status.get()).toEqual({
      state: "error",
      error: { phase: "hydrate", cause: failure },
    });
    expect(silo.value("token")).toBe(token);
    expect(mock.store.get("silo:token")).toBe(raw);

    token.set("recovered");
    await token.flush();
    mock.emit({ key: "silo:token", value: raw });

    expect(token.get()).toBe("recovered");
    expect(token.status.get()).toEqual({
      state: "error",
      error: { phase: "read", cause: failure },
    });
    silo.dispose();
  },
);

test("disposal inside a status callback stops the remaining notifications", () => {
  const mock = createMockAdapter({ mode: "async" });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const count = silo.value("count");
  const notified = vi.fn();
  count.status.subscribe(silo.dispose);
  count.subscribe(notified);
  count.set(1);

  expect(notified).not.toHaveBeenCalled();
});

test("reloads waiting for migrations hydrate once from the migrated value", async () => {
  const mock = createMockAdapter({ mode: "async" });
  const migration = deferred();
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
    migrations: { 1: () => migration.promise },
  });
  const count = silo.value("count");
  mock.emit({ key: null });
  mock.emit({ key: null });
  expect(mock.calls.some((call) => call.key === "silo:count")).toBe(false);

  mock.store.set("silo:count", 7);
  migration.resolve();
  await count.hydrated();

  expect(count.get()).toBe(7);
  expect(mock.calls.filter((call) => call.key === "silo:count")).toHaveLength(
    1,
  );
  silo.dispose();
});

test("migration failure settles waiting hydration and preserves an optimistic write", async () => {
  const mock = createMockAdapter({ mode: "async" });
  const migration = deferred();
  const failure = new Error("migration failed");
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: {
          waiting: value({ fallback: 0 }),
          edited: value({ fallback: 0 }),
        },
      },
    },
    migrations: { 1: () => migration.promise },
  });
  const waiting = silo.value("waiting");
  const edited = silo.value("edited");
  edited.set(9);
  const flushed = edited.flush();
  migration.reject(failure);

  await expect(silo.ready()).rejects.toBe(failure);
  await waiting.hydrated();
  await expect(flushed).rejects.toBe(failure);
  expect(waiting.get()).toBe(0);
  expect(waiting.status.get()).toEqual({
    state: "error",
    error: { phase: "hydrate", cause: failure },
  });
  expect(edited.get()).toBe(9);
  expect(edited.status.get()).toEqual({
    state: "error",
    error: { phase: "write", cause: failure },
  });
  expect(mock.calls.map((call) => call.key)).toEqual(["silo::version"]);
  silo.dispose();
});

test.each(["silo:count", null])(
  "a write inside decoding supersedes the inbound value (key: %s)",
  (key) => {
    const mock = createMockAdapter();
    let handleDecode = () => {};
    const silo = new Silo({
      storages: {
        default: {
          adapters: [mock.adapter],
          schema: {
            count: value({
              fallback: 0,
              codec: {
                encode: (count: number) => count,
                decode: (raw: unknown) => {
                  handleDecode();
                  return Number(raw);
                },
              },
            }),
          },
        },
      },
    });
    const count = silo.value("count");
    handleDecode = () => count.set(7);
    const events: string[] = [];
    silo.diagnostics.events.subscribe((event) => events.push(event.type));

    mock.store.set("silo:count", 1);
    mock.emit(key === null ? { key } : { key, value: 1 });

    expect(count.get()).toBe(7);
    expect(mock.store.get("silo:count")).toBe(7);
    expect(events).toEqual(["write accepted", "write durable"]);
    silo.dispose();
  },
);

test("hydrated can first be observed after settlement or after cancellation", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const completed = silo.value("count");
  mock.calls[0]?.settle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const cancelled = silo.scope("cancelled").value("count");
  silo.dispose();
  await expect(completed.hydrated()).resolves.toBeUndefined();
  await expect(cancelled.hydrated()).rejects.toThrow("finished hydrating");
  mock.calls.filter((call) => call.pending).forEach((call) => call.settle());
});

test("scoped codecs use the current clock and never share a different store's clock", async () => {
  let now = 1_000;
  const Schema = { count: value({ fallback: 0, expires: { in: 100 } }) };
  const primary = createMockAdapter();
  const secondary = createMockAdapter();
  const silo = new Silo({
    storages: { default: { adapters: [primary.adapter], schema: Schema } },
    now: () => now,
  });
  const other = new Silo({
    storages: { default: { adapters: [secondary.adapter], schema: Schema } },
    now: () => 5_000,
  });
  silo.value("count").set(1);
  now = 1_050;
  silo.scope("account").value("count").set(2);
  other.value("count").set(3);
  expect(primary.store.get("silo:count")).toEqual({
    value: 1,
    expires: { at: 1_100 },
  });
  expect(primary.store.get("silo:account:count")).toEqual({
    value: 2,
    expires: { at: 1_150 },
  });
  expect(secondary.store.get("silo:count")).toEqual({
    value: 3,
    expires: { at: 5_100 },
  });
  await silo.release();
  now = 1_120;
  expect(silo.value("count").get()).toBe(0);
  expect(silo.scope("account").value("count").get()).toBe(2);
  expect(other.value("count").get()).toBe(3);
  silo.dispose();
  other.dispose();
});

test("a handle carries its fallback, whatever is stored, at every scope", () => {
  const mock = createMockAdapter();
  mock.store.set("silo:settings", { scheme: "dark" });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: {
          settings: value({ fallback: { scheme: "light" } }),
          token: value<string>(),
        },
      },
    },
  });
  const settings = silo.value("settings");

  expect(settings.get()).toEqual({ scheme: "dark" });
  expect(settings.fallback).toEqual({ scheme: "light" });
  settings.remove();
  // The very reference get() falls back to, so rendering either is the same.
  expect(settings.get()).toBe(settings.fallback);
  expect(silo.scope("users:7").value("settings").fallback).toBe(
    settings.fallback,
  );
  expect(silo.value("token").fallback).toBeUndefined();
  silo.dispose();
});
