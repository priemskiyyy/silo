import { testStorageAdapter } from "@priemskiyyy/silo/testing";
import { mmkv } from "src/mmkv";
import { createFakeMmkv, createFakeMmkv4 } from "src/mmkv.fixture";

testStorageAdapter({
  name: "mmkv 3",
  createAdapter: () => mmkv({ storage: createFakeMmkv().storage }),
  // Another part of the application writes through the same instance, and
  // MMKV has no clear signal: a cleared instance is reported key by key.
  externalWrite: (adapter, change) => {
    if (change.key === null) {
      adapter.native.getAllKeys().forEach((key) => adapter.native.delete(key));
      return;
    }

    adapter.native.set(change.key, JSON.stringify(change.value));
  },
});

testStorageAdapter({
  name: "mmkv 4",
  createAdapter: () => mmkv({ storage: createFakeMmkv4().storage }),
  externalWrite: (adapter, change) => {
    if (change.key === null) {
      adapter.native.getAllKeys().forEach((key) => adapter.native.remove(key));
      return;
    }

    adapter.native.set(change.key, JSON.stringify(change.value));
  },
});
