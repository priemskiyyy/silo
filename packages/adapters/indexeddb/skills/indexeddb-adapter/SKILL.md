---
name: indexeddb-adapter
description: "Use when storing large or structured Silo values in IndexedDB with @priemskiyyy/silo-indexeddb: adding the adapter to a named storage, storing dates, maps, blobs or array buffers without a codec, falling back to memory when the database cannot open, sharing a database with other code, choosing a version, syncing tabs, reaching the database directly, and reading before hydration. Not for choosing between adapters in general (configure-storages)."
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

Read `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo#silo-store` first: this adapter is one candidate in a storage, and its values are ordinary handles.

## Rules

- Keep first-frame values in a synchronous default storage, and IndexedDB in a named one (see Common Mistakes: IndexedDB in a first-frame storage).
- Await `hydrated()` and check `status` before a read-modify-write (see Wait for hydration before read-modify-write).
- Open the database before constructing the store when a memory fallback must catch failures (see Open the database before constructing the store when memory must catch failures).
- Give Silo its own database name, and leave `version` out (see Common Mistakes: Pointing Silo at an existing database without its object store).
- Store only values that every candidate in the list can keep (see Store structured values directly).

`indexedDb()` stores each value by structured clone in one object store, one transaction per operation. It is asynchronous: values hydrate after the first frame. A write resolves when its transaction commits, so `flush()` resolving means the data is durable.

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

- Keep first-frame values such as the theme or the layout in a synchronous default storage, and IndexedDB in a named one, as above.
- An IndexedDB candidate anywhere in a list makes that storage asynchronous.

## Core Patterns

### Store structured values directly

Use this when a value holds dates, maps, sets, blobs, array buffers or typed arrays.

```ts
import { value } from "@priemskiyyy/silo";
import { z } from "zod";

export const attachments = value({
  schema: z.map(z.string(), z.instanceof(Blob)),
  fallback: new Map<string, Blob>(),
});
```

- Structured clone keeps these types without a codec. So `z.date()` works here, though it would fail on `localStorage()`.
- Class instances come back as plain objects without their prototype.
- A function or a DOM node fails the write with `DataCloneError`, reported as a `write` error.
- If the same key can also land in `memory()` or move to a text adapter later, keep it to values every candidate stores.

### Wait for hydration before read-modify-write

Use this when the next value depends on what is already stored.

```ts
import { silo } from "src/journal";

export const addEntry = async (body: string) => {
  const entries = silo.value("journal.entries");

  await entries.hydrated();

  const status = entries.status.get();

  if (status.state === "error" && status.error.phase === "hydrate") {
    throw new Error("Saved entries could not be read");
  }

  entries.set([...entries.get(), { body, savedAt: new Date() }]);
  await entries.flush();
};
```

- Right after `silo.value(key)` the snapshot is the fallback `[]`. A write issued before the read lands supersedes it, so the stored list would be replaced.
- Await `hydrated()`, check `status`, then write. Only a `hydrate` error leaves the fallback in place of the stored list. After a `read` or `write` error the snapshot is a real list, and writing again is how a refused write is retried.
- Await `flush()` before telling the user the entry is saved.

### Open the database before constructing the store when memory must catch failures

Use this when the app must keep working, without persistence, in browsers where IndexedDB refuses to open.

```ts
// src/openStorage.ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { memory } from "@priemskiyyy/silo-memory";

export const openStorage = async () => {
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

- The probe only checks that `indexedDB` exists, and opens nothing. So `[indexedDb(), memory()]` selects IndexedDB whenever the API exists.
- A database that then refuses to open reports `hydrate` errors on every value instead of falling back. Some private modes, blocked site data and corrupt profiles do that. Opening first moves the decision before construction.
- Await `createSilo()` before mounting consumers.
- An open blocked by another connection stays pending. Add a deadline in the application if startup must not wait.

### Reach the database through `native`

Use this when code needs the `IDBDatabase` itself, such as for an export.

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

- Where IndexedDB won, `silo.native.journal` is `{ name, version, database() }`. Its `database()` resolves the live `IDBDatabase`, reopening it if the browser closed it.
- Where the list fell through to `memory()`, it is that adapter's `Map`, so narrow before calling.
- Reads through the database are raw.
- Writes through the database bypass the codec, notifications and `flush()`, and other tabs never hear them.

## Common Mistakes

### HIGH: Expecting `memory()` to catch an open failure

Wrong:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { memory } from "@priemskiyyy/silo-memory";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [indexedDb({ name: "acme" }), memory()],
      schema: { draft: value({ fallback: "" }) },
    },
  },
});
```

Correct:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { openStorage } from "src/openStorage";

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

Candidate selection is synchronous and final, so the store keeps IndexedDB, and every value reports `{ state: "error", error: { phase: "hydrate" } }`. Open the database first, or treat the error status as "this session does not persist". Source: docs/recipes.md#check-indexeddb-before-startup.

### HIGH: Pointing Silo at an existing database without its object store

Wrong:

```ts
import { indexedDb } from "@priemskiyyy/silo-indexeddb";

// "app" was created by another library, at version 3
export const journal = indexedDb({ name: "app" });
```

Correct:

```ts
import { indexedDb } from "@priemskiyyy/silo-indexeddb";

export const journal = indexedDb({ name: "app-silo" });
```

The adapter opens the existing database at version 3 and runs no upgrade. Every operation then fails with `NotFoundError`, because the `values` store was never created. Give Silo its own `name`, or pass a `version` above the existing one so the upgrade creates the store. Source: docs/adapters.md#indexeddb.

### HIGH: Pinning `version`

Wrong:

```ts
import { indexedDb } from "@priemskiyyy/silo-indexeddb";

export const journal = indexedDb({ name: "acme", version: 2 });
```

Correct:

```ts
import { indexedDb } from "@priemskiyyy/silo-indexeddb";

export const journal = indexedDb({ name: "acme" });
```

A tab running a later release that opened the database at version 3 makes this tab's next open fail with `VersionError`. Leave `version` out unless an upgrade is needed to create the store. Raise it only together with every release that shares the database. Source: docs/adapters.md#indexeddb.

### HIGH: Read-modify-write before hydration

Wrong:

```ts
import { silo } from "src/journal";

export const addEntry = (body: string) => {
  const entries = silo.value("journal.entries");

  entries.set([...entries.get(), { body, savedAt: new Date() }]);
};
```

Correct:

```ts
import { silo } from "src/journal";

export const addEntry = async (body: string) => {
  const entries = silo.value("journal.entries");

  await entries.hydrated();

  const status = entries.status.get();

  if (status.state === "error" && status.error.phase === "hydrate") {
    throw new Error("Saved entries could not be read");
  }

  entries.set([...entries.get(), { body, savedAt: new Date() }]);
};
```

Right after the store is constructed or the handle is acquired, `get()` reads the fallback, and the write overwrites the stored list. Source: docs/hydration-and-flush.md#hydrated.

### MEDIUM: Expecting observation to see every writer

`observe` hears only writes that another Silo IndexedDB adapter on the same database and store announced over `BroadcastChannel` after committing. Writes from devtools, another library or `deleteDatabase` go unnoticed until `reload()`. With `sharing: "single-tab"` nothing is observed. Source: src/indexedDb.ts.

### MEDIUM: IndexedDB in a first-frame storage

`default: { adapters: [indexedDb(), memory()] }` for the theme renders the fallback on every load and runs migrations asynchronously. Keep first-frame values on `localStorage()` and put IndexedDB in a named storage. Source: docs/sync-vs-async.md.

## Completion

- After the first write, the browser's devtools show the database and the `values` store, or the configured names. If they are missing, check `silo.diagnostics.get().storages` for the adapter that was chosen.
- Every read-modify-write on an IndexedDB key awaits `hydrated()` and checks `status`. If one does not, add both before `set()`.
- Start the app with site data blocked. If values report `hydrate` errors and the UI says nothing, open the database before constructing the store, or show the session as non-persistent.
- `grep -rn "version:" src` finds no pinned version on `indexedDb()`. If one is pinned and no upgrade needs it to create the object store, remove it.
