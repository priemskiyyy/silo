import { createStorageAdapter } from "@priemskiyyy/silo";
import type { UnstorageAdapterOptions } from "src/types/UnstorageAdapterOptions";

// Percent encoding prevents unstorage from rewriting slashes, queries and colons.
const encodeKey = (key: string) => encodeURIComponent(key);

// Foreign keys may not be URI encoded.
const decodeKey = (key: string) => {
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
};

// unstorage hands a longer number back as the text it was, and one with an exponent as a number.
const READABLE_NUMBER = /^-?\d{1,16}(?:\.\d{1,17})?$/;

const stringify = (value: unknown) => {
  const text = JSON.stringify(value);

  if (typeof value !== "number" || !Number.isFinite(value)) {
    return text;
  }

  return READABLE_NUMBER.test(text) ? text : value.toExponential();
};

/**
 * Wraps an unstorage instance, preserving physical keys and JSON value types.
 *
 * @example
 * ```ts
 * const adapter = unstorage({ storage: createStorage({ driver: fsDriver({ base: "./data" }) }) });
 * ```
 */
export const unstorage = ({
  storage,
  available = () => true,
}: UnstorageAdapterOptions) =>
  createStorageAdapter({
    mode: "async",
    name: "unstorage",
    native: storage,
    get: async (key) => {
      const stored = await storage.getItem(encodeKey(key));

      if (stored !== null) {
        return stored;
      }

      return (await storage.hasItem(encodeKey(key))) ? null : undefined;
    },
    set: async (key, value) => {
      const text = stringify(value);

      if (text === undefined) {
        await storage.removeItem(encodeKey(key));
        return;
      }

      await storage.setItem(encodeKey(key), text);
    },
    remove: (key) => storage.removeItem(encodeKey(key)),
    keys: async () => (await storage.getKeys()).map(decodeKey),
    available,
    dispose: () => {},
  });
