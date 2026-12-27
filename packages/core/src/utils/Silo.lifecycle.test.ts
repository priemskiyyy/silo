import { createTextStorageAdapter } from "src/generators/createTextStorageAdapter";
import { createMockAdapter } from "src/mock/createMockAdapter";
import type { AsyncMigrationStore } from "src/types/AsyncMigrationStore";
import type { SyncMigrationStore } from "src/types/SyncMigrationStore";
import type { TextFormat } from "src/types/TextFormat";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";
import { expect, test, vi } from "vitest";

test("an asynchronous failure after selection does not switch to another candidate", async () => {
  const failure = new Error("database open refused");
  const primary = createMockAdapter({
    mode: "async",
    onCall: () => {
      throw failure;
    },
  });
  const fallback = createMockAdapter();
  const silo = new Silo({
    storages: {
      default: {
        adapters: [primary.adapter, fallback.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const count = silo.value("count");

  await count.hydrated();
  expect(count.status.get()).toEqual({
    state: "error",
    error: { phase: "hydrate", cause: failure },
  });
  expect(silo.native.default).toBe(primary.adapter.native);
  expect(fallback.calls).toEqual([]);
  expect(fallback.disposeCount()).toBe(1);
  silo.dispose();
});

test("invalid schema cannot run migrations or advance the version", () => {
  const mock = createMockAdapter();
  const migration = vi.fn();
  expect(
    () =>
      new Silo({
        storages: {
          default: { adapters: [mock.adapter], schema: { "bad.key": value() } },
        },
        migrations: { 1: migration },
      }),
  ).toThrow("schema key");
  expect(migration).not.toHaveBeenCalled();
  expect(mock.calls).toEqual([]);
});

test("a failed native acquisition releases every candidate exactly once", () => {
  const first = createMockAdapter();
  const second = createMockAdapter();
  const broken = {
    ...second.adapter,
    get native() {
      throw new Error("native unavailable");
    },
  };
  expect(
    () =>
      new Silo({
        storages: {
          default: { adapters: [first.adapter], schema: {} },
          other: { adapters: [broken], schema: {} },
        },
      }),
  ).toThrow('No adapter could initialize storage "other".');
  expect(first.disposeCount()).toBe(1);
  expect(second.disposeCount()).toBe(1);
});

test("a disposed store refuses fresh records and clears without touching storage", async () => {
  const mock = createMockAdapter();
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
    },
  });
  const scope = silo.scope("account");
  silo.dispose();

  expect(() => silo.value("count")).toThrow("disposed");
  expect(() => scope.value("count")).toThrow("disposed");
  await expect(silo.clear()).rejects.toThrow("disposed");
  await expect(scope.clear()).rejects.toThrow("disposed");
  expect(mock.calls).toEqual([]);
});

test("disposal settles pending barriers and prevents queued writes after teardown", async () => {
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
  count.set(1);
  count.set(2);
  const flushed = count.flush();
  silo.dispose();
  await expect(flushed).rejects.toThrow("disposed");
  mock.calls.filter((call) => call.pending).forEach((call) => call.settle());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(
    mock.calls.flatMap((call) => {
      if (call.operation !== "set") {
        return [];
      }
      return [call.value];
    }),
  ).toEqual([1]);
});

test("disposing during migrations rejects ready and stops later migration steps", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  const migration = vi.fn();
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: {} } },
    migrations: { 1: migration },
  });
  const notified = vi.fn();
  silo.status.subscribe(notified);
  silo.dispose();
  await expect(silo.ready()).rejects.toThrow("disposed");
  mock.calls.filter((call) => call.pending).forEach((call) => call.settle());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(migration).not.toHaveBeenCalled();
  expect(notified).not.toHaveBeenCalled();
});

test("an async version read that throws still reports failure asynchronously", async () => {
  const mock = createMockAdapter({ mode: "async" });
  const failure = new Error("version unavailable");
  const migrate = vi.fn();
  const silo = new Silo({
    storages: {
      default: {
        adapters: [
          {
            ...mock.adapter,
            get: () => {
              throw failure;
            },
          },
        ],
        schema: {},
      },
    },
    migrations: { 1: migrate },
  });

  expect(silo.status.get()).toEqual({ state: "migrating" });
  await expect(silo.ready()).rejects.toBe(failure);
  expect(silo.status.get()).toEqual({
    state: "error",
    error: { phase: "migrate", cause: failure },
  });
  expect(migrate).not.toHaveBeenCalled();
  silo.dispose();
});

test("async migration writes discard return values from synchronous adapters", async () => {
  const local = createMockAdapter();
  const remote = createMockAdapter({ mode: "async" });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [
          {
            ...local.adapter,
            set: (key, raw) => local.store.set(key, raw),
            remove: (key) => local.store.delete(key),
          },
        ],
        schema: {},
      },
      remote: { adapters: [remote.adapter], schema: {} },
    },
    migrations: {
      1: async (store) => {
        expect(await store.set("legacy", 7)).toBeUndefined();
        expect(local.store.get("silo:legacy")).toBe(7);
        expect(await store.remove("legacy")).toBeUndefined();
        expect(local.store.has("silo:legacy")).toBe(false);
      },
    },
  });

  await silo.ready();
  silo.dispose();
});

test("a failed availability probe releases selected, unvisited, and rejected candidates", () => {
  const first = createMockAdapter();
  const second = createMockAdapter();
  const spare = createMockAdapter({ available: false });
  expect(
    () =>
      new Silo({
        storages: {
          default: { adapters: [first.adapter], schema: {} },
          other: {
            adapters: [
              {
                ...second.adapter,
                available: () => {
                  throw new Error("probe failed");
                },
              },
              spare.adapter,
            ],
            schema: {},
          },
        },
      }),
  ).toThrow('No adapter could initialize storage "other".');
  expect([
    first.disposeCount(),
    second.disposeCount(),
    spare.disposeCount(),
  ]).toEqual([1, 1, 1]);
});

test("a candidate shared across storages stays alive when selected anywhere", () => {
  const shared = createMockAdapter();
  const other = createMockAdapter();
  const silo = new Silo({
    storages: {
      default: {
        adapters: [shared.adapter],
        schema: { count: value({ fallback: 0 }) },
      },
      other: { adapters: [other.adapter, shared.adapter], schema: {} },
    },
  });
  expect(shared.disposeCount()).toBe(0);
  silo.value("count").set(1);
  expect(shared.store.get("silo:count")).toBe(1);
  silo.dispose();
  expect(shared.disposeCount()).toBe(1);
  expect(other.disposeCount()).toBe(1);
});

test("disposal during a migration prevents its version write and the next step", async () => {
  const mock = createMockAdapter({ mode: "async" });
  let resume = () => {};
  const waiting = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const next = vi.fn();
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: {} } },
    migrations: { 1: () => waiting, 2: next },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  silo.dispose();
  resume();
  await expect(silo.ready()).rejects.toThrow("disposed");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(next).not.toHaveBeenCalled();
  expect(mock.calls.filter((call) => call.operation === "set")).toEqual([]);
});

test("disposing from the ready notification preserves completed migration readiness", async () => {
  const mock = createMockAdapter({ mode: "async" });
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: {} } },
    migrations: { 1: () => {} },
  });
  silo.status.subscribe(() => {
    if (silo.status.get().state === "ready") {
      silo.dispose();
    }
  });
  await expect(silo.ready()).resolves.toBeUndefined();
  expect(mock.disposeCount()).toBe(1);
});

test.each(["sync", "async"])(
  "captured migration stores reject every operation after disposal (%s)",
  async (mode) => {
    const mock =
      mode === "async"
        ? createMockAdapter({ mode: "async" })
        : createMockAdapter();
    let captured: SyncMigrationStore | AsyncMigrationStore | undefined;
    const silo = new Silo({
      storages: {
        default: { adapters: [mock.adapter], schema: {} },
        other: {
          adapters: [mock.adapter],
          namespace: "other",
          schema: {},
        },
      },
      migrations: {
        1: (store) => {
          captured = store;
        },
      },
    });
    await silo.ready();
    if (captured === undefined) {
      throw new Error("The migration did not run.");
    }
    const stores = [captured, captured.storage("other")];
    silo.dispose();
    const calls = mock.calls.length;

    for (const store of stores) {
      const operations: (() => unknown)[] = [
        () => store.get("key"),
        () => store.set("key", 1),
        () => store.remove("key"),
        () => store.keys(),
        () => store.copy("key"),
        () => store.move("key"),
        () => store.rename("key", "next"),
        () => store.storage("default"),
      ];
      for (const operation of operations) {
        await expect(Promise.resolve().then(operation)).rejects.toThrow(
          "disposed",
        );
      }
    }
    expect(mock.calls).toHaveLength(calls);
  },
);

test.each(["sync", "async"])(
  "migration moves between aliases of one adapter preserve the value (%s)",
  async (mode) => {
    const mock =
      mode === "async"
        ? createMockAdapter({ mode: "async" })
        : createMockAdapter();
    mock.store.set("silo:token", "keep");
    const silo = new Silo({
      storages: {
        default: { adapters: [mock.adapter], schema: {} },
        other: { adapters: [mock.adapter], schema: {} },
      },
      migrations: { 1: (store) => store.move("token", { to: "other" }) },
    });

    await silo.ready();
    expect(mock.store.get("silo:token")).toBe("keep");
    expect(mock.calls.some((call) => call.operation === "remove")).toBe(false);
    silo.dispose();
  },
);

type Place = {
  name: string;
  texts: Map<string, string>;
  native?: unknown;
  format?: TextFormat;
};

const openPlace = (mode: "sync" | "async", place: Place, calls: string[]) => {
  const { texts, ...options } = place;
  const mapping = {
    native: texts,
    ...options,
    available: () => true,
    dispose: () => {},
    read: (key: string) => {
      calls.push(`read ${key}`);

      return texts.get(key);
    },
    write: (key: string, text: string) => {
      calls.push(`write ${key}`);
      texts.set(key, text);
    },
    remove: (key: string) => {
      calls.push(`remove ${key}`);
      texts.delete(key);
    },
  };

  return mode === "sync"
    ? createTextStorageAdapter({ ...mapping, mode: "sync" })
    : createTextStorageAdapter({
        ...mapping,
        mode: "async",
        read: async (key) => mapping.read(key),
        write: async (key, text) => mapping.write(key, text),
        remove: async (key) => mapping.remove(key),
      });
};

const SHOUTING = {
  stringify: (raw: unknown) => `!${JSON.stringify(raw)}`,
  parse: (text: string): unknown => JSON.parse(text.slice(1)),
};

test.each(
  (["sync", "async"] as const).flatMap((mode) => [
    { mode, name: "shared", other: {}, stored: '"keep"' },
    { mode, name: "an older adapter", other: {}, stored: '"keep"' },
    {
      mode,
      name: "shared",
      other: { native: {}, format: SHOUTING },
      stored: '!"keep"',
    },
  ]),
)(
  "a move between two adapters over one place keeps the value ($mode, $name, $stored)",
  async ({ mode, name, other, stored }) => {
    const texts = new Map([["silo:token", '"keep"']]);
    const silo = new Silo({
      storages: {
        default: {
          adapters: [openPlace(mode, { name: "shared", texts }, [])],
          schema: {},
        },
        secure: {
          adapters: [openPlace(mode, { name, texts, ...other }, [])],
          schema: { token: value<string>() },
        },
      },
      migrations: {
        1: (store) => store.move("token", { to: "secure" }),
        2: (store) => store.move("absent", { to: "secure" }),
      },
    });
    await silo.ready();
    const token = silo.value("secure.token");
    await token.hydrated();

    expect(token.get()).toBe("keep");
    expect(texts.get("silo:token")).toBe(stored);
    expect(texts.has("silo:absent")).toBe(false);
    silo.dispose();
  },
);

test.each([
  { where: "another key", name: "shared", as: "moved" },
  { where: "another backend", name: "vault", as: "token" },
])(
  "a move to $where reads nothing after it, because a read can ask the user",
  ({ name, as }) => {
    const calls: string[] = [];
    const texts = new Map([["silo:token", '"keep"']]);
    const others = new Map<string, string>();
    const silo = new Silo({
      storages: {
        default: {
          adapters: [openPlace("sync", { name: "shared", texts }, calls)],
          schema: {},
        },
        secure: {
          adapters: [openPlace("sync", { name, texts: others }, calls)],
          schema: {},
        },
      },
      migrations: { 1: (store) => store.move("token", { to: "secure", as }) },
    });

    expect(calls.filter((call) => !call.includes("version"))).toEqual([
      "read silo:token",
      `write silo:${as}`,
      "remove silo:token",
    ]);
    expect(others.get(`silo:${as}`)).toBe('"keep"');
    silo.dispose();
  },
);

test("a rejected synchronous migration is contained and cannot advance the version", async () => {
  const mock = createMockAdapter();
  const later = vi.fn();
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: {} } },
    migrations: {
      1: () => Promise.reject(new Error("migration rejected")),
      2: later,
    },
  });

  await expect(silo.ready()).rejects.toThrow("cannot await migration 1");
  await new Promise((resolve) => setImmediate(resolve));
  expect(later).not.toHaveBeenCalled();
  expect(mock.store.has("silo::version")).toBe(false);
  silo.dispose();
});

test("a coarse change after a failed migration leaves the hydrate error as it is", async () => {
  const mock = createMockAdapter();
  const cause = new Error("step failed");
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { theme: value({ fallback: "light" }) },
      },
    },
    migrations: {
      1: () => {
        throw cause;
      },
    },
  });
  const theme = silo.value("theme");
  const closed = { state: "error", error: { phase: "hydrate", cause } };
  expect(theme.status.get()).toEqual(closed);

  mock.emit({ key: null });
  mock.emit({ key: "silo:theme", value: "dark" });

  expect(theme.status.get()).toEqual(closed);
  silo.dispose();
});
