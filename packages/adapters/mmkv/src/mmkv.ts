import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { MmkvAdapterOptions } from "src/types/MmkvAdapterOptions";
import type { MmkvStorage } from "src/types/MmkvStorage";

const alwaysAvailable = () => true;

/**
 * Stores JSON text through an instance of MMKV 3 or 4 and observes its value changes.
 *
 * @example
 * ```ts
 * const adapter = mmkv({ storage: createMMKV({ id: "app" }) });
 * ```
 */
export const mmkv = <TStorage extends MmkvStorage>({
  storage,
  available = alwaysAvailable,
  format,
}: MmkvAdapterOptions<TStorage>) => {
  const stops = new Set<() => void>();
  // What this adapter wrote last. MMKV 3 reports a write inside the call, where
  // Silo knows it for its own. MMKV 4 reports it when the write is over, and
  // the decoded copy would then replace the value that the application set.
  const written = new Map<string, string | undefined>();

  return createTextStorageAdapter({
    mode: "sync",
    name: "mmkv",
    native: storage,
    format,
    read: (key) => storage.getString(key),
    write: (key, text) => {
      storage.set(key, text);
      written.set(key, text);
    },
    remove: (key) => {
      if ("remove" in storage) {
        storage.remove(key);
      } else {
        storage.delete(key);
      }

      written.set(key, undefined);
    },
    keys: () => storage.getAllKeys(),
    available,
    dispose: () => {
      for (const stop of [...stops]) {
        stop();
      }
    },
    observe: (listener) => {
      const subscription = storage.addOnValueChangedListener((key) => {
        let text: ReturnType<typeof storage.getString>;
        try {
          text = storage.getString(key);
        } catch (cause) {
          listener({ key, error: { cause } });
          return;
        }

        if (written.has(key) && written.get(key) === text) {
          return;
        }

        written.delete(key);
        listener({ key, text });
      });
      const stop = () => {
        if (!stops.delete(stop)) {
          return;
        }

        subscription.remove();
      };

      stops.add(stop);

      return stop;
    },
  });
};
