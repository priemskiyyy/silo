/**
 * An in-process stand-in for an instance of MMKV 3, for the tests: strings in a
 * `Map`, and listeners notified on every write and delete, the way the real
 * instance notifies for the application's own writes too.
 */
export const createFakeMmkv = () => {
  const store = new Map<string, string>();
  const listeners = new Set<(key: string) => void>();
  const notify = (key: string) => {
    for (const listener of [...listeners]) {
      listener(key);
    }
  };
  const storage = {
    getString: (key: string) => store.get(key),
    set: (key: string, value: string) => {
      store.set(key, value);
      notify(key);
    },
    delete: (key: string) => {
      store.delete(key);
      notify(key);
    },
    getAllKeys: () => [...store.keys()],
    addOnValueChangedListener: (listener: (key: string) => void) => {
      listeners.add(listener);

      return {
        remove: () => {
          listeners.delete(listener);
        },
      };
    },
  };

  return { store, storage, listeners };
};

/**
 * The same as an instance of MMKV 4: `remove` in place of `delete`, and a
 * report that is told a moment later, also when its listener is gone by then.
 */
export const createFakeMmkv4 = () => {
  const { store, storage, listeners } = createFakeMmkv();
  const { delete: removeKey, ...shared } = storage;

  return {
    store,
    listeners,
    storage: {
      ...shared,
      remove: (key: string) => {
        const isHeld = store.has(key);

        removeKey(key);

        return isHeld;
      },
      addOnValueChangedListener: (listener: (key: string) => void) =>
        storage.addOnValueChangedListener((key) => {
          queueMicrotask(() => {
            listener(key);
          });
        }),
    },
  };
};
