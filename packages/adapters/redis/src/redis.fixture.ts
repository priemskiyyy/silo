import type { RedisClient } from "src/types/RedisClient";

// Two glob characters that KEYS understands, and the backslash that takes the meaning from one.
const matches = (pattern: string) => {
  const source = (pattern.match(/\\.|./gsu) ?? [])
    .map((character) => {
      if (character.length === 2 && character.startsWith("\\")) {
        return character.slice(1).replace(/[.*?+^${}()|[\]\\]/g, "\\$&");
      }

      if (character === "*") {
        return ".*";
      }

      if (character === "?") {
        return ".";
      }

      return character.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    })
    .join("");

  return new RegExp(`^${source}$`, "u");
};

/**
 * An in-process stand-in for a Redis client, for the tests: strings in a `Map`, answered a tick
 * later. A `keyPrefix` works as in ioredis: it goes before a key, and not before a pattern.
 */
export const createFakeRedis = (options: { keyPrefix?: string } = {}) => {
  const { keyPrefix = "" } = options;
  const store = new Map<string, string>();
  const client: RedisClient & { options: { keyPrefix?: string } } = {
    options,
    get: async (key) => store.get(`${keyPrefix}${key}`) ?? null,
    set: async (key, value) => {
      store.set(`${keyPrefix}${key}`, value);

      return "OK";
    },
    del: async (key) => (store.delete(`${keyPrefix}${key}`) ? 1 : 0),
    keys: async (pattern) => {
      const glob = matches(pattern);

      return [...store.keys()].filter((key) => glob.test(key));
    },
  };

  return { store, client };
};
