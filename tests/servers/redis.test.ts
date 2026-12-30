import { testStorageAdapter } from "@priemskiyyy/silo/testing";
import { redis } from "@priemskiyyy/silo-redis";
import { Redis as Upstash } from "@upstash/redis";
import { Redis } from "ioredis";
import { createClient } from "redis";
import { afterAll, describe, expect, it } from "vitest";
import { ODD_ENTRIES } from "silo-servers/oddEntries";

const url = "redis://127.0.0.1:4560";

const ioredis = new Redis(url);
// Every character that a pattern of Redis reads as something else.
const prefixed = new Redis(url, { keyPrefix: "app[1]*?\\:" });
const nodeRedis = await createClient({ url }).connect();

const upstash = new Upstash({
  url: "http://127.0.0.1:4561",
  token: "silo",
  automaticDeserialization: false,
});

afterAll(() => {
  ioredis.disconnect();
  prefixed.disconnect();
  nodeRedis.destroy();
});

describe.each([
  { name: "ioredis", client: ioredis },
  { name: "ioredis-prefixed", client: prefixed },
  { name: "node-redis", client: nodeRedis },
  { name: "upstash", client: upstash },
])("$name", ({ name, client }) => {
  testStorageAdapter({
    name,
    createAdapter: () => redis({ client, match: `silo:conformance:${name}:*` }),
  });

  it("keeps odd keys and values, and lists only what it is asked for", async () => {
    await redis({ client }).set("other", 1);

    const adapter = redis({ client, match: "odd:*" });

    for (const [key, value] of ODD_ENTRIES) {
      await adapter.set(key, value);

      expect(await adapter.get(key), key).toEqual(value);
    }

    const keys = (await adapter.keys?.()) ?? [];

    expect(keys.sort()).toEqual(ODD_ENTRIES.map(([key]) => key).sort());

    await Promise.all(keys.map((key) => adapter.remove(key)));

    expect(await adapter.keys?.()).toEqual([]);
  });
});
