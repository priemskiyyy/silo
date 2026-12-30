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

  return createTextStorageAdapter({
    mode: "sync",
    name: "mmkv",
    native: storage,
    format,
    read: (key) => storage.getString(key),
    write: (key, text) => {
      storage.set(key, text);
    },
    remove: (key) => {
      if ("remove" in storage) {
        storage.remove(key);
      } else {
        storage.delete(key);
      }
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
