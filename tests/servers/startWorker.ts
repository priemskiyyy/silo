import { Miniflare } from "miniflare";

/** Durable Objects cannot be reached from outside, so a class hands its storage out. */
const WORKER = `
  import { DurableObject } from "cloudflare:workers";

  class Storage extends DurableObject {
    get(key) { return this.ctx.storage.get(key); }
    put(key, value) { return this.ctx.storage.put(key, value); }
    delete(key) { return this.ctx.storage.delete(key); }
    list() { return this.ctx.storage.list(); }
  }

  export class Sqlite extends Storage {}
  export class KeyValue extends Storage {}
  export default {};
`;

const getObject = (exportName: string) => ({
  type: "durable-object" as const,
  worker: "silo",
  exportName,
});

/** The runtime of Cloudflare on this machine, with an empty KV and both kinds of Durable Objects. */
export const startWorker = () =>
  new Miniflare({
    workers: [
      {
        config: {
          name: "silo",
          compatibilityDate: "2026-12-01",
          env: {
            KV: { type: "kv", id: "silo" },
            SQLITE: getObject("Sqlite"),
            KEY_VALUE: getObject("KeyValue"),
          },
          exports: {
            Sqlite: { type: "durable-object", storage: "sqlite" },
            KeyValue: { type: "durable-object", storage: "legacy-kv" },
          },
          manifest: {
            mainModule: "worker.js",
            modulesRoot: "/",
            modules: { "worker.js": { type: "esm", contents: WORKER } },
          },
        },
      },
    ],
  });
