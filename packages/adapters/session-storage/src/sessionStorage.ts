import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { SessionStorageAdapterOptions } from "src/types/SessionStorageAdapterOptions";

// Use Storage.key(); object properties are not the storage key list.
const listKeys = (storage: Storage) => {
  const keys: string[] = [];

  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);

    if (key === null) {
      continue;
    }

    keys.push(key);
  }

  return keys;
};

/**
 * Stores JSON text in sessionStorage and observes changes from same-tab frames.
 * Resolves the platform lazily; native is null when storage is unavailable.
 *
 * @example
 * ```ts
 * const adapter = sessionStorage();
 * ```
 */
export const sessionStorage = ({
  available,
  format,
}: SessionStorageAdapterOptions = {}) => {
  let storage: Storage | null | undefined;
  const stops = new Set<() => void>();

  const native = () => {
    if (storage !== undefined) {
      return storage;
    }

    // Node 25 and later have a sessionStorage on the server, which every request would share. Only a page has storage events.
    if (typeof globalThis.addEventListener !== "function") {
      storage = null;
      return storage;
    }

    try {
      // Reading the storage getter can throw when site data is blocked.
      storage = globalThis.sessionStorage ?? null;
    } catch {
      storage = null;
    }

    return storage;
  };

  const writable = (operation: string, key: string) => {
    const platform = native();

    if (platform === null) {
      throw new Error(
        `Cannot ${operation} "${key}" through the session-storage adapter: this environment has no sessionStorage, so nothing was persisted.`,
      );
    }

    return platform;
  };

  return createTextStorageAdapter<Storage | null>({
    mode: "sync",
    name: "session-storage",
    get native() {
      return native();
    },
    format,
    read: (key) => native()?.getItem(key),
    write: (key, text) => writable("write", key).setItem(key, text),
    remove: (key) => writable("remove", key).removeItem(key),
    available: available ?? (() => native() !== null),
    keys: () => {
      const platform = native();

      return platform === null ? [] : listKeys(platform);
    },
    dispose: () => {
      for (const stop of stops) {
        stop();
      }
    },
    observe: (listener) => {
      const platform = native();

      if (platform === null) {
        return () => {};
      }

      const handleStorageEvent = (event: StorageEvent) => {
        if (event.storageArea !== platform) {
          return;
        }

        if (event.key === null) {
          listener({ key: null });
          return;
        }

        // The event is a task of its own, and this page can have written since. What the area holds now is the last write.
        listener({ key: event.key, text: platform.getItem(event.key) });
      };

      const stop = () => {
        if (!stops.delete(stop)) {
          return;
        }

        globalThis.removeEventListener("storage", handleStorageEvent);
      };

      globalThis.addEventListener("storage", handleStorageEvent);
      stops.add(stop);

      return stop;
    },
  });
};
