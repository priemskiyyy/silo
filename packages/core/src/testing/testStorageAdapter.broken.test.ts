import { createMockAdapter } from "src/mock/createMockAdapter";
import { collectComplaints } from "src/testing/collectComplaints.fixture";
import type { AsyncStorageAdapter } from "src/types/AsyncStorageAdapter";
import type { StorageChange } from "src/types/StorageChange";
import type { SyncStorageAdapter } from "src/types/SyncStorageAdapter";
import { expect, test } from "vitest";

type Backend = SyncStorageAdapter<Map<string, unknown>>;

const createBackend = () => {
  const store = new Map<string, unknown>();
  let isOver = false;

  const assertLive = () => {
    if (isOver) {
      throw new Error("over");
    }
  };

  const adapter: Backend = {
    mode: "sync",
    name: "map",
    native: store,
    get: (key) => {
      assertLive();

      return store.get(key);
    },
    set: (key, value) => {
      assertLive();
      store.set(key, value);
    },
    remove: (key) => {
      assertLive();
      store.delete(key);
    },
    keys: () => {
      assertLive();

      return [...store.keys()];
    },
    available: () => true,
    dispose: () => {
      isOver = true;
    },
  };

  return { store, adapter };
};

/** What the suite says about an adapter that is right except for `change`. */
const complainAbout = async (
  change: (backend: ReturnType<typeof createBackend>) => Partial<Backend>,
) => {
  const { complaints } = await collectComplaints({
    name: "broken",
    createAdapter: () => {
      const backend = createBackend();

      return { ...backend.adapter, ...change(backend) };
    },
  });

  return complaints.join("\n");
};

test("a correct adapter gets no complaint", async () => {
  const { complaints, count } = await collectComplaints({
    name: "right",
    createAdapter: () => createBackend().adapter,
  });

  expect(complaints).toEqual([]);
  expect(count).toBeGreaterThan(20);
});

// What a type forbids comes from JSON.parse, because casts are not allowed.
const wrong = (text: string) => JSON.parse(text);

type Broken = {
  says: string;
  change: (backend: ReturnType<typeof createBackend>) => Partial<Backend>;
};

const BROKEN: Record<string, Broken> = {
  "has no name": {
    says: "an adapter must name itself",
    change: () => ({ name: wrong("1") }),
  },
  "answers its probe with something else": {
    says: "available must answer a boolean",
    change: () => ({ available: () => wrong('"yes"') }),
  },
  "leaves a key behind in its probe": {
    says: "available must leave no key behind",
    change: ({ store }) => ({
      available: () => {
        store.set("probe", 1);

        return true;
      },
    }),
  },
  "answers an absent key with null": {
    says: "an absent key must read undefined",
    change: ({ adapter }) => ({ get: (key) => adapter.get(key) ?? null }),
  },
  "stores numbers as text": {
    says: "number must round-trip",
    change: ({ adapter }) => ({
      set: (key, value) =>
        adapter.set(key, typeof value === "number" ? String(value) : value),
    }),
  },
  "loses an empty text": {
    says: "empty string must round-trip",
    change: ({ adapter }) => ({
      set: (key, value) => {
        if (value !== "") {
          adapter.set(key, value);
        }
      },
    }),
  },
  "takes null for absent": {
    says: "null is an ordinary stored value",
    change: ({ adapter }) => ({ get: (key) => adapter.get(key) ?? undefined }),
  },
  "stores null instead of removing": {
    says: "a removed key must read undefined, not null",
    change: ({ adapter }) => ({ remove: (key) => adapter.set(key, null) }),
  },
  "keeps the first value": {
    says: "a write must replace the stored value",
    change: ({ adapter, store }) => ({
      set: (key, value) => {
        if (!store.has(key)) {
          adapter.set(key, value);
        }
      },
    }),
  },
  "does not remove": {
    says: "remove must delete the value",
    change: () => ({ remove: () => {} }),
  },
  "brings a value back at the second removal": {
    says: "removing twice must leave the key absent",
    change: ({ store }) => {
      const gone = new Set<string>();

      return {
        remove: (key) => {
          store.delete(key);

          if (gone.has(key)) {
            store.set(key, "back");
          }

          gone.add(key);
        },
      };
    },
  },
  "writes when it removes an absent key": {
    says: "removing an absent key must be a no-op",
    change: ({ store }) => ({
      remove: (key) => {
        if (!store.delete(key)) {
          store.set(key, "removed");
        }
      },
    }),
  },
  "removes everything": {
    says: "removing one key must leave every other key untouched",
    change: ({ store }) => ({ remove: () => store.clear() }),
  },
  "keeps its values in a plain object": {
    says: 'so "__proto__" must read back exactly',
    change: () => {
      const values: Record<string, unknown> = {};

      return {
        get: (key) => values[key],
        set: (key, value) => {
          values[key] = value;
        },
        remove: (key) => {
          Reflect.deleteProperty(values, key);
        },
        keys: () => Object.keys(values),
      };
    },
  },
  "trims its keys": {
    says: "another key must not surface under it",
    change: ({ adapter }) => ({
      get: (key) => adapter.get(key.trim()),
      set: (key, value) => adapter.set(key.trim(), value),
      remove: (key) => adapter.remove(key.trim()),
    }),
  },
  "does not know the case of a key": {
    says: "another key must not surface under it",
    change: ({ adapter }) => ({
      get: (key) => adapter.get(key.toLowerCase()),
      set: (key, value) => adapter.set(key.toLowerCase(), value),
      remove: (key) => adapter.remove(key.toLowerCase()),
    }),
  },
  "throws at the second dispose": {
    says: "dispose runs from teardown paths",
    change: ({ adapter }) => {
      let isOver = false;

      return {
        dispose: () => {
          if (isOver) {
            throw new Error("already closed");
          }

          isOver = true;
          adapter.dispose();
        },
      };
    },
  },
  "reads after dispose": {
    says: "get must be refused after dispose",
    change: ({ store }) => ({ get: (key) => store.get(key) }),
  },
  "writes after dispose": {
    says: "set must be refused after dispose",
    change: ({ store }) => ({
      set: (key, value) => {
        store.set(key, value);
      },
    }),
  },
  "removes after dispose": {
    says: "remove must be refused after dispose",
    change: ({ store }) => ({
      remove: (key) => {
        store.delete(key);
      },
    }),
  },
  "lists after dispose": {
    says: "keys must be refused after dispose",
    change: ({ store }) => ({ keys: () => [...store.keys()] }),
  },
  "lists nothing": {
    says: "keys must list every physical key",
    change: ({ adapter }) => ({
      keys: () => {
        adapter.keys?.();

        return [];
      },
    }),
  },
  "lists what was removed": {
    says: "a removed key must not be listed",
    change: ({ adapter }) => {
      const written = new Set<string>();

      return {
        set: (key, value) => {
          written.add(key);
          adapter.set(key, value);
        },
        keys: () => {
          adapter.keys?.();

          return [...written];
        },
      };
    },
  },
};

test.each(Object.entries(BROKEN))(
  "an adapter that %s is caught",
  async (_name, { says, change }) => {
    expect(await complainAbout(change)).toContain(says);
  },
);

test("a factory whose adapters differ, or whose native handle moves, is caught", async () => {
  let created = 0;
  const { complaints } = await collectComplaints({
    name: "broken",
    createAdapter: () => {
      created += 1;

      const { adapter } = createBackend();

      return {
        ...adapter,
        mode: created === 2 ? wrong('"async"') : adapter.mode,
        get native() {
          return new Map<string, unknown>();
        },
      };
    },
  });
  const said = complaints.join("\n");

  expect(said).toContain("mode must be the same on every adapter");
  expect(said).toContain("native must be identity stable");
});

test("an adapter without a native handle is caught", async () => {
  const { complaints } = await collectComplaints({
    name: "broken",
    createAdapter: () => {
      const { adapter } = createBackend();
      Reflect.deleteProperty(adapter, "native");

      return adapter;
    },
  });

  expect(complaints.join("\n")).toContain("native must be present");
});

const IN_FRAME = "a disposed adapter throws in the calling frame";

/** A promise in place of the throw, which the suite does not wait for. */
const promise = (run: () => void) => {
  const done = Promise.resolve().then(run);

  done.catch(() => null);

  return done;
};

// The block of a mode judges alone, because the shared assertions await and could forgive it.
test.each<[string, Broken["change"]]>([
  [
    "a sync set must not return a promise",
    ({ adapter }) => ({
      set: (key, value) => Promise.resolve(adapter.set(key, value)),
    }),
  ],
  [
    "a sync get must answer with the value written in the same frame",
    ({ adapter }) => ({ get: (key) => Promise.resolve(adapter.get(key)) }),
  ],
  [
    "a sync remove must not return a promise",
    ({ adapter }) => ({
      remove: (key) => Promise.resolve(adapter.remove(key)),
    }),
  ],
  [
    "a sync remove must have taken effect before it returned",
    ({ store }) => ({
      remove: (key) => {
        queueMicrotask(() => store.delete(key));
      },
    }),
  ],
  [IN_FRAME, ({ store }) => ({ get: (key) => store.get(key) })],
  [
    IN_FRAME,
    ({ adapter }) => ({
      set: (key, value) =>
        promise(() => {
          adapter.set(key, value);
        }),
    }),
  ],
  [
    IN_FRAME,
    ({ adapter }) => ({
      remove: (key) =>
        promise(() => {
          adapter.remove(key);
        }),
    }),
  ],
])("the synchronous block says: %s", async (says, change) => {
  expect(await complainAbout(change)).toContain(says);
});

const createLate = (): AsyncStorageAdapter<null> => {
  const { adapter } = createBackend();

  return {
    ...adapter,
    mode: "async",
    native: null,
    get: async (key) => adapter.get(key),
    set: async (key, value) => {
      adapter.set(key, value);
    },
    remove: async (key) => {
      adapter.remove(key);
    },
    keys: async () => adapter.keys?.() ?? [],
  };
};

test("a correct asynchronous adapter gets no complaint", async () => {
  const { complaints } = await collectComplaints({
    name: "late",
    createAdapter: createLate,
  });

  expect(complaints).toEqual([]);
});

test.each<
  [string, (adapter: AsyncStorageAdapter<null>) => Record<string, unknown>]
>([
  ["an async set must return a promise", () => ({ set: () => {} })],
  ["an async get must return a promise", () => ({ get: () => "value" })],
  [
    "an async get must answer with the written value once its promise settles",
    () => ({ get: async () => undefined }),
  ],
  ["an async remove must return a promise", () => ({ remove: () => {} })],
  [
    'a "async" adapter must return a promise from every operation',
    () => ({ get: () => "value" }),
  ],
])("the asynchronous block says: %s", async (says, change) => {
  const { complaints } = await collectComplaints({
    name: "broken",
    createAdapter: () => {
      const adapter = createLate();

      return Object.assign(adapter, change(adapter));
    },
  });

  expect(complaints.join("\n")).toContain(says);
});

const createObserved = (
  tell: (
    listeners: Set<(change: StorageChange) => void>,
    change: StorageChange,
  ) => void,
  { isDeaf = false } = {},
) => {
  const channels = new Map<
    Map<string, unknown>,
    Set<(change: StorageChange) => void>
  >();

  return {
    name: "broken",
    createAdapter: (): Backend => {
      const { store, adapter } = createBackend();
      const listeners = new Set<(change: StorageChange) => void>();
      channels.set(store, listeners);

      return {
        ...adapter,
        observe: (listener) => {
          listeners.add(listener);

          return () => listeners.delete(listener);
        },
        dispose: () => {
          if (!isDeaf) {
            listeners.clear();
          }

          adapter.dispose();
        },
      };
    },
    externalWrite: (
      { native }: Backend,
      change: Exclude<StorageChange, { error: unknown }>,
    ) => {
      tell(channels.get(native) ?? new Set(), change);
    },
  };
};

test("an observer that hears nothing is caught", async () => {
  const { complaints } = await collectComplaints(createObserved(() => {}));

  expect(complaints.join("\n")).toContain("must reach every observer");
}, 10_000);

test("an observer that is told text instead of the value is caught", async () => {
  const { complaints } = await collectComplaints(
    createObserved((listeners, change) => {
      const told =
        "value" in change
          ? { ...change, value: JSON.stringify(change.value) }
          : change;
      listeners.forEach((listener) => listener(told));
    }),
  );

  expect(complaints.join("\n")).toContain(
    "must carry the physical key and the decoded value",
  );
});

test("an observer that hears on after dispose is caught", async () => {
  const { complaints } = await collectComplaints(
    createObserved(
      (listeners, change) => {
        listeners.forEach((listener) => listener(change));
      },
      { isDeaf: true },
    ),
  );

  expect(complaints).toHaveLength(1);
  expect(complaints[0]).toContain("dispose must silence every observer");
});

test("a clear of several keys that reports only one of them is caught", async () => {
  const listeners = new Map<
    Map<string, unknown>,
    (change: StorageChange) => void
  >();
  const { complaints } = await collectComplaints({
    name: "broken",
    createAdapter: (): Backend => {
      const { store, adapter } = createBackend();

      return {
        ...adapter,
        observe: (listener) => {
          listeners.set(store, listener);

          return () => listeners.delete(store);
        },
        dispose: () => {
          listeners.delete(store);
          adapter.dispose();
        },
      };
    },
    externalWrite: ({ native }, change) => {
      const listener = listeners.get(native);

      if (change.key !== null) {
        native.set(change.key, change.value);
        listener?.(change);

        return;
      }

      const [first = ""] = native.keys();
      native.clear();
      listener?.({ key: first, value: undefined });
    },
  });

  expect(complaints).toHaveLength(1);
  expect(complaints[0]).toContain("the removal of each key it held");
}, 10_000);

test("a harness whose transport is gone after dispose may throw at once", async () => {
  const { complaints } = await collectComplaints({
    name: "closed",
    createAdapter: () => createMockAdapter().adapter,
    externalWrite: ({ native }, change) => {
      if (native.disposeCount() > 0) {
        throw new Error("the connection is closed");
      }

      native.emit(change);
    },
  });

  expect(complaints).toEqual([]);
});
