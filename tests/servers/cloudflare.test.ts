import { testStorageAdapter } from "@priemskiyyy/silo/testing";
import { cloudflareDurableObjectStorage } from "@priemskiyyy/silo-cloudflare-durable-objects";
import type { DurableStorage } from "@priemskiyyy/silo-cloudflare-durable-objects";
import { cloudflareKv } from "@priemskiyyy/silo-cloudflare-kv";
import { afterAll, describe, expect, it } from "vitest";
import { ODD_ENTRIES } from "silo-servers/oddEntries";
import { startWorker } from "silo-servers/startWorker";

/** The types of a stub know nothing about the methods of a Worker that is a text. */
const isStorage = (object: object): object is DurableStorage =>
  ["get", "put", "delete", "list"].every(
    (method) => typeof Reflect.get(object, method) === "function",
  );

const worker = startWorker();

afterAll(() => worker.dispose());

describe("KV", async () => {
  const namespace = await worker.getKVNamespace("KV");

  testStorageAdapter({
    name: "cloudflare-kv",
    createAdapter: () => cloudflareKv({ namespace }),
  });

  it("keeps odd keys and values", async () => {
    const adapter = cloudflareKv({ namespace });

    for (const [key, value] of ODD_ENTRIES) {
      await adapter.set(key, value);

      expect(await adapter.get(key), key).toEqual(value);
    }
  });

  it("lists more keys than one page holds", async () => {
    const adapter = cloudflareKv({ namespace });
    const names = Array.from({ length: 1_050 }, (_, index) => `page:${index}`);

    for (let start = 0; start < names.length; start += 50) {
      await Promise.all(
        names.slice(start, start + 50).map((name) => adapter.set(name, 1)),
      );
    }

    expect(await adapter.keys?.()).toEqual(expect.arrayContaining(names));
  });
});

describe.each(["SQLITE", "KEY_VALUE"])("Durable Object, %s", async (kind) => {
  const objects = await worker.getDurableObjectNamespace(kind);

  const getStorage = (name: string) => {
    const object = objects.get(objects.idFromName(name));

    if (!isStorage(object)) {
      throw new Error("The object does not hand its storage out.");
    }

    return object;
  };

  testStorageAdapter({
    name: "cloudflare-durable-object-storage",
    createAdapter: () =>
      cloudflareDurableObjectStorage({ storage: getStorage("conformance") }),
    values: {
      date: new Date("2026-01-01T00:00:00.000Z"),
      map: new Map([["key", { nested: true }]]),
      set: new Set([1, 2, 3]),
    },
  });

  it("keeps odd keys and values, and an undefined is a removal", async () => {
    const adapter = cloudflareDurableObjectStorage({
      storage: getStorage("odd"),
    });

    for (const [key, value] of ODD_ENTRIES) {
      await adapter.set(key, value);

      expect(await adapter.get(key), key).toEqual(value);
    }

    expect(await adapter.keys?.()).toHaveLength(ODD_ENTRIES.length);

    await adapter.set("odd:zero", undefined);

    expect(await adapter.keys?.()).not.toContain("odd:zero");
  });
});
