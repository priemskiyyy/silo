import { createMockAdapter } from "src/mock/createMockAdapter";
import { collectComplaints } from "src/testing/collectComplaints.fixture";
import type { SyncStorageAdapter } from "src/types/SyncStorageAdapter";
import type { StorageChange } from "src/types/StorageChange";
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

test("an adapter that trims its keys is caught", async () => {
  expect(
    await complainAbout(({ adapter }) => ({
      get: (key) => adapter.get(key.trim()),
      set: (key, value) => adapter.set(key.trim(), value),
      remove: (key) => adapter.remove(key.trim()),
    })),
  ).toContain("another key must not surface under it");
});

test("a probe that leaves a key behind is caught", async () => {
  expect(
    await complainAbout(({ store }) => ({
      available: () => {
        store.set("probe", 1);

        return true;
      },
    })),
  ).toContain("available must leave no key behind");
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
