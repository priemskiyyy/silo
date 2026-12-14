---
name: write-migrations
description:
  "Use when stored Silo data (@priemskiyyy/silo) has to change between
  releases: the migrations option keyed by version, renaming a key, reshaping
  a stored value, deleting keys the schema no longer declares, moving a key
  into another storage with copy, move and rename, rewriting every user's or
  workspace's keys with keys(), synchronous versus asynchronous steps,
  checkpoints and reruns, silo.status during migrations, failed migrations,
  and testing a step against planted data. Not for declaring new keys
  (declare-values) or adopting keys written before Silo existed
  (migrate-to-silo)."
metadata:
  purpose: "Teach how to write versioned migration steps that read raw stored data, change it only when it has the old shape, survive reruns and concurrent tabs, run in the mode the storages allow, and are tested against planted old data, so a schema change never turns existing users' values into fallbacks."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
sources:
  - src/utils/internal/migrations/Migrations.ts
  - src/utils/internal/migrations/MigrationStore.ts
  - src/types/SiloOptions.ts
  - src/types/SyncMigrationStore.ts
  - src/types/AsyncMigrationStore.ts
  - priemskiyyy/silo:docs/migrations.md
  - priemskiyyy/silo:docs/recipes.md
requires:
  - silo-store
---

# Migrations

Read silo-store first: migrations run behind the gate every value waits on.

A schema describes the current shape; data on users' devices has the shape of whichever release wrote it. When a change would make old data fail the schema, or a key moves, a migration rewrites the stored data before any value reads it.

## Setup

```ts
import { Silo, value } from "@priemskiyyy/silo";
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
  },
  migrations: {
    2: (store) => {
      const legacy = store.get("legacyTheme");

      if (typeof legacy === "string") {
        store.set("theme", legacy === "night" ? "dark" : "light");
      }

      store.remove("legacyTheme");
    },
  },
});
```

Each key is the version the step produces, a positive integer. The store reads one version record (`${namespace}::version` in the default storage, `0` when absent), runs every step above it in ascending order, and saves the version after each step. Fresh installations run every step too, so a step must do nothing when its old data is absent. Gaps in the numbering are fine. Keep old steps for as long as users can upgrade from the releases that needed them.

## Core Patterns

### Know what the step receives

| Member                  | Does                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| `get`, `set`, `remove`  | Raw adapter operations on the default storage. Keys are namespace relative, may include scopes. |
| `keys()`                | Namespace-relative keys the adapter lists, without the version record.                          |
| `storage(name)`         | The same access to another storage. An undeclared name throws.                                  |
| `copy(key, { to, as })` | Copies a raw value into storage `to` under name `as`. An absent source copies nothing.          |
| `move(key, { to, as })` | `copy`, then removes the source.                                                                |
| `rename(from, to)`      | `move` within the same storage.                                                                 |

Values are raw: what the adapter returns, before any codec or schema. On a text adapter that is the parsed `JSON` (or the storage's `format`); a codec-encoded `Date` is still its ISO string; a key with `expires` is its `{ value, expires: { at } }` envelope. The store is typed `unknown`, so narrow every value. Keys the current schema no longer declares are still reachable. Targets of `copy` and `move` use the target storage's namespace and key mapping.

### Change the shape only when the old shape is there

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

const SidebarSchema = z.object({ open: z.boolean(), width: z.number() });

export const silo = new Silo({
  storages: {
    default: {
      adapters: [memory()],
      schema: {
        sidebar: value({
          schema: SidebarSchema,
          fallback: { open: true, width: 240 },
        }),
      },
    },
  },
  migrations: {
    3: (store) => {
      const sidebar = store.get("sidebar");

      if (typeof sidebar === "boolean") {
        store.set("sidebar", { open: sidebar, width: 240 });
      }
    },
  },
});
```

Release 2 stored `sidebar` as a boolean; release 3 stores an object. The step converts only a boolean, so running it twice, or on a fresh install, changes nothing.

### Steps run in the mode of the storages

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: { theme: value<"light" | "dark">({ fallback: "light" }) },
    },
    secure: {
      adapters: [indexedDb({ name: "acme" }), memory()],
      schema: { token: value<string>() },
    },
  },
  migrations: {
    2: async (store) => {
      await store.rename("legacyTheme", "theme");
      await store.move("token", { to: "secure" });
    },
  },
});
```

When every storage is synchronous, steps get a `SyncMigrationStore`, run inside the constructor, and the first `get()` already returns migrated data. When any storage lists an asynchronous candidate, steps get an `AsyncMigrationStore` whose operations return promises (`storage(name)` stays synchronous), and `silo.status` is `migrating` until they finish. Every value's hydration and every write waits on the same gate. With a synchronous default storage, a store whose version is already current opens the gate in the constructor, so the first frame is not delayed after the upgrade has run once.

### Declare steps in their own module

```ts
import type { MigrationFor } from "@priemskiyyy/silo";
import type { storages } from "src/silo";

export const renameTheme: MigrationFor<typeof storages> = (store) => {
  store.rename("legacyTheme", "theme");
};
```

`MigrationFor<typeof storages>` resolves to `SyncMigration` or `AsyncMigration` from the storages' adapter modes, so a step written in another file gets the right store type.

### Rewrite every scope with `keys()`

```ts
import type { SyncMigration } from "@priemskiyyy/silo";

export const renameEveryUsersTheme: SyncMigration = (store) => {
  for (const key of store.keys()) {
    if (key.endsWith(":legacyTheme")) {
      store.rename(key, key.replace(/:legacyTheme$/u, ":theme"));
    }
  }
};
```

There is one version per store, shared by every storage and scope: visiting a workspace does not run a migration for it. Scoped data written by older releases is reached through `keys()`, which returns logical keys such as `users:42:legacyTheme`. It is an array of every key the adapter lists, so prefer direct `get` and `rename` when the keys are known.

### Test a step against planted data

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { expect, test } from "vitest";

test("version 2 renames the theme", () => {
  const adapter = memory();
  adapter.native.set("silo::version", 1);
  adapter.native.set("silo:legacyTheme", "dark");

  const silo = new Silo({
    storages: {
      default: {
        adapters: [adapter],
        schema: { theme: value<"light" | "dark">({ fallback: "light" }) },
      },
    },
    migrations: { 2: (store) => store.rename("legacyTheme", "theme") },
  });

  expect(silo.status.get()).toEqual({ state: "ready" });
  expect(silo.value("theme").get()).toBe("dark");
  expect(adapter.native.get("silo::version")).toBe(2);
  silo.dispose();
});
```

Seed `memory().native` with physical keys (`silo:` plus the key) and the old version, construct, then read. When the step does anything beyond `rename`, `move` or `copy`, run it twice: reset the version record and construct a second store over the same adapter before disposing the first, because disposing a store disposes its adapters and a disposed `memory()` is empty.

## Common Mistakes

### CRITICAL: A step that is not safe to rerun

Wrong:

```ts
import type { SyncMigration } from "@priemskiyyy/silo";

export const addTag: SyncMigration = (store) => {
  const tags = store.get("tags");

  store.set("tags", [...(Array.isArray(tags) ? tags : []), "imported"]);
};
```

Correct:

```ts
import type { SyncMigration } from "@priemskiyyy/silo";

export const addTag: SyncMigration = (store) => {
  const tags = store.get("tags");
  const list = Array.isArray(tags) ? tags : [];

  if (list.includes("imported")) {
    return;
  }

  store.set("tags", [...list, "imported"]);
};
```

The checkpoint is saved after each step, not with it. A step that throws after changing data, a tab closed mid-step or a failed checkpoint write makes the step run again on the next start, and two tabs opening cold at once can both run it: nothing locks across tabs. Steps that append, increment or toggle apply twice. Source: docs/migrations.md#the-concurrency-ceiling-named.

### HIGH: An inline `async` step on synchronous storages

Wrong:

```ts no-check
migrations: {
  2: async (store) => {
    await store.rename("legacyTheme", "theme");
  },
},
```

with only `localStorage()` and `memory()` candidates. TypeScript accepts a function returning a promise where `void` is expected, so this compiles; at runtime the store reports `Silo cannot await migration 2 on the synchronous local-storage adapter: a step that returns a promise needs an asynchronous adapter.` on `silo.status`, values read their fallbacks and writes are refused. Write synchronous steps when every storage is synchronous. Source: src/utils/internal/migrations/Migrations.ts.

### HIGH: Deleting old steps

Removing step `2` once step `3` ships means a user still on version `1` runs only step `3` and keeps version-1 data that now fails the schema. Keep every step users can still need; delete one only when upgrades from before it are no longer supported. Source: docs/migrations.md.

### HIGH: Treating raw values as decoded

Wrong: `const theme = store.get("theme") as "light" | "dark"`, or `new Date(store.get("seenAt"))` assuming the codec ran, or reading `store.get("token")` as a string on a key with `expires`. No codec, schema or expiry handling runs inside a migration. Narrow with `typeof`, `Array.isArray` or a schema's `safeParse`, and unwrap `{ value, expires }` envelopes yourself. Source: docs/migrations.md#keys-inside-a-migration.

### HIGH: Retrying after a failed migration on the same store

A step that throws sets `silo.status` to `{ state: "error", error: { phase: "migrate", cause } }`, rejects `ready()`, makes the values not written read their fallback with a `hydrate` error and refuses every write. Data the failing step already changed is not rolled back. There is no retry method: fix the step, construct a new store (on the next start), and make sure the step tolerates its own partial work. Source: docs/migrations.md#failure-semantics.

### MEDIUM: The URL storage as the default storage

The version record lives in the default storage. A `searchParams()` default storage has no version in a fresh or shared link, so every visit runs every step against the URL. Keep URL values in a named storage. Source: docs/adapters.md#traps.

### MEDIUM: Changing the namespace or key mapping without a plan for the checkpoint

The version record's address is composed like any key. A new store `namespace`, default-storage `namespace` or `keys` mapping moves it, the store reads version `0`, and every step runs again against data that may already be migrated. Keep the old address mapped, or rely on steps that are safe to rerun. Source: docs/migrations.md#the-lifecycle.

### MEDIUM: `keys()` on an adapter that cannot list

The Expo secure store has no key list, and `http({ keys: false })` drops it. `keys()` there fails the migration with `The <name> storage adapter cannot list its keys, so a migration cannot enumerate this namespace.` Address known keys directly on such storages. Source: src/utils/internal/migrations/MigrationStore.ts.

## Completion

- Each step has a test that plants the previous version's data and version, constructs the store, and asserts the migrated values, the stored version and `silo.status` `ready`.
- Every step leaves data unchanged when run a second time.
- Steps are synchronous exactly when every storage's candidates are synchronous.
- No step below the oldest supported upgrade path was deleted.
