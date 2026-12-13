---
name: indexeddb-adapter
description:
  "Use when storing Silo values in IndexedDB (@priemskiyyy/silo-indexeddb):
  indexedDb({ name, store, version, sharing, available }) in a named
  asynchronous storage, large values, a Date, Map, Blob or ArrayBuffer without
  a codec, falling back to memory when the database cannot open, an existing
  database without Silo's object store, pinned versions, blocked upgrades,
  cross-tab announcements, silo.native database() access, and reading before
  hydration. Not for choosing between adapters in general
  (configure-storages)."
metadata:
  purpose: "Teach how to put large or structured values in IndexedDB through Silo: keep it out of first-frame storages, open the database before constructing the store when a memory fallback is required, give Silo its own database or object store, leave the version unpinned, and wait for hydration before read-modify-write."
  type: core
  library: "@priemskiyyy/silo-indexeddb"
  library_version: "0.1.0"
sources:
  - src/indexedDb.ts
  - src/types/IndexedDbAdapterOptions.ts
  - src/types/IndexedDbHandle.ts
  - priemskiyyy/silo:docs/adapters.md
  - priemskiyyy/silo:docs/recipes.md
requires:
  - "@priemskiyyy/silo#configure-storages"
  - "@priemskiyyy/silo#silo-store"
---

# IndexedDB storage

This skill builds on `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo#silo-store`.

`indexedDb()` stores each value by structured clone in one object store, one transaction per operation. It is asynchronous: values hydrate after the first frame, and a write resolves when its transaction commits, so `flush()` resolving means the data is durable.

## Setup

```sh
pnpm add @priemskiyyy/silo-indexeddb @priemskiyyy/silo-memory
```

```ts
// src/journal.ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
    journal: {
      adapters: [indexedDb({ name: "acme" }), memory()],
      schema: {
        entries: value({
          schema: z.array(z.object({ body: z.string(), savedAt: z.date() })),
          fallback: [],
        }),
      },
    },
  },
});
```

| Option      | Default            | Meaning                                                                                     |
| ----------- | ------------------ | ------------------------------------------------------------------------------------------- |
| `name`      | `"silo"`           | Database to open.                                                                           |
| `store`     | `"values"`         | Object store, created when the database is created or upgraded.                             |
| `version`   | none               | Version to request. Omitted, the database opens at whatever version it has.                 |
| `sharing`   | `"cross-tab"`      | Announce committed writes to other tabs and observe theirs. `"single-tab"` drops `observe`. |
| `available` | `indexedDB` exists | Replaces the probe.                                                                         |

Keep first-frame values (theme, layout) in a synchronous default storage and IndexedDB in a named one, as above; an IndexedDB candidate anywhere in a list makes that storage asynchronous.

## Core Patterns

### Store structured values directly

`Date`, `Map`, `Set`, `Blob`, `ArrayBuffer` and typed arrays survive without a codec, so `z.date()` works here though it would fail on `localStorage()`. Class instances come back as plain objects without their prototype, and a function or DOM node fails the write with `DataCloneError`, reported as a `write` error. If the same key can also land in `memory()` or move to a text adapter later, keep it to values every candidate stores.

### Wait for hydration before read-modify-write

```ts
import { silo } from "src/journal";

export const addEntry = async (body: string) => {
  const entries = silo.value("journal.entries");

  await entries.hydrated();

  if (entries.status.get().state === "error") {
    throw new Error("Saved entries could not be read");
  }

  entries.set([...entries.get(), { body, savedAt: new Date() }]);
  await entries.flush();
};
```

Right after `silo.value(key)` the snapshot is the fallback `[]`, and a write issued before the read lands supersedes it: the stored list would be replaced. Await `hydrated()`, check `status`, then write; await `flush()` before telling the user it is saved.

### Open the database before constructing the store when memory must catch failures

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { memory } from "@priemskiyyy/silo-memory";

const openStorage = async () => {
  const persistent = indexedDb({ name: "acme" });

  try {
    await persistent.native.database();
    return persistent;
  } catch (cause) {
    persistent.dispose();
    console.warn(
      "IndexedDB could not open; this session will not persist",
      cause,
    );
    return memory();
  }
};

export const createSilo = async () =>
  new Silo({
    storages: {
      default: {
        adapters: [await openStorage()],
        schema: { draft: value({ fallback: "" }) },
      },
    },
  });
```

The probe only checks that `indexedDB` exists; it opens nothing. So `[indexedDb(), memory()]` selects IndexedDB whenever the API exists, and a database that then refuses to open (some private modes, blocked site data, a corrupt profile) reports `hydrate` errors on every value instead of falling back. Opening first moves that decision before construction. Await `createSilo()` before mounting consumers. An open blocked by another connection stays pending; add a deadline in the application if startup must not wait.

### Reach the database through `native`

```ts
import { silo } from "src/journal";

export const journalDatabase = async () => {
  const storage = silo.native.journal;

  if (storage instanceof Map) {
    return undefined;
  }

  return storage.database();
};
```

Where IndexedDB won, `silo.native.journal` is `{ name, version, database() }`; `database()` resolves the live `IDBDatabase`, reopening it if the browser closed it. Where the list fell through to `memory()`, it is that adapter's `Map`, so narrow before calling. Reads are raw. Writes through the database bypass the codec, notifications and `flush()`, and other tabs never hear them.

## Common Mistakes

### HIGH: Expecting `memory()` to catch an open failure

Wrong: `adapters: [indexedDb(), memory()]` as the only defense for browsers where IndexedDB refuses to open. Candidate selection is synchronous and final, so the store keeps IndexedDB and every value reports `{ state: "error", error: { phase: "hydrate" } }`. Correct: open the database first, as above, or treat the error status as "this session does not persist". Source: docs/recipes.md#check-indexeddb-before-startup.

### HIGH: Pointing Silo at an existing database without its object store

`indexedDb({ name: "app" })` on a database another library created at version 3 opens at version 3, runs no upgrade, and every operation fails with `NotFoundError` because the `values` store was never created. Give Silo its own `name`, or pass a `version` above the existing one so the upgrade creates the store. Source: docs/adapters.md#indexeddb.

### HIGH: Pinning `version`

With `version: 2`, a tab running a later release that opened the database at version 3 makes this tab's next open fail with `VersionError`. Leave `version` out unless an upgrade is needed to create the store, and raise it only together with every release that shares the database. Source: docs/adapters.md#indexeddb.

### HIGH: Read-modify-write before hydration

`entries.set([...entries.get(), entry])` right after constructing the store or acquiring the handle reads the fallback and overwrites the stored list. Await `hydrated()` first. Source: docs/hydration-and-flush.md#hydrated.

### MEDIUM: Expecting observation to see every writer

`observe` hears only writes another Silo IndexedDB adapter on the same database and store announced over `BroadcastChannel` after committing. Writes from devtools, another library or `deleteDatabase` go unnoticed until `reload()`. With `sharing: "single-tab"` nothing is observed. Source: src/indexedDb.ts.

### MEDIUM: IndexedDB in a first-frame storage

`default: { adapters: [indexedDb(), memory()] }` for the theme renders the fallback on every load and runs migrations asynchronously. Keep first-frame values on `localStorage()` and put IndexedDB in a named storage. Source: docs/sync-vs-async.md.

## Completion

- The application's devtools show the database and the `values` store (or the configured names) after the first write.
- Every read-modify-write on an IndexedDB key awaits `hydrated()` and checks `status`.
- Startup either opens the database before constructing the store, or the UI handles a `hydrate` error as non-persistent mode.
- No `version` is pinned unless an upgrade is needed to create the object store.
