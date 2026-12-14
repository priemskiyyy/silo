---
name: migrate-to-silo
description: "Use when introducing Silo (@priemskiyyy/silo) into an application
  that already persists data with localStorage.getItem and setItem,
  JSON.parse, a hand-written storage event listener, a useLocalStorage hook,
  or another persistence library: keeping users' existing values, moving
  legacy keys into Silo's namespace with a first migration, plain-text values
  that are not JSON, keeping legacy key names with namespace '' or a keys
  mapping, and removing the old reads, writes and listeners. Not for changing
  data Silo already owns (write-migrations)."
metadata:
  purpose: "Teach how to adopt Silo over data that is already on users' devices without resetting it: inventory the existing keys and their text, move them under Silo's namespace in a first migration or keep their names deliberately, and replace every direct read, write and storage listener with handles, so Silo becomes the only writer."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
sources:
  - src/utils/internal/Keyspace.ts
  - src/utils/internal/migrations/MigrationStore.ts
  - src/generators/createTextStorageAdapter.ts
  - priemskiyyy/silo:docs/storages.md
  - priemskiyyy/silo:docs/migrations.md
  - priemskiyyy/silo:docs/native-access.md
requires:
  - configure-storages
  - write-migrations
---

# Adopting Silo over existing storage

Read configure-storages and write-migrations first: adoption is a namespace decision plus a first migration.

Silo composes physical keys as `${namespace}:${key}` with the namespace `"silo"` by default, and text adapters parse stored text as JSON. Data an application wrote before Silo usually has neither: `theme` holds `dark`, not `silo:theme` holding `"dark"`. Declaring the same names without handling that resets every user to the fallbacks.

## Setup

List each existing key before writing the store:

| Existing key | Text on disk     | Written by                   | Read by                         |
| ------------ | ---------------- | ---------------------------- | ------------------------------- |
| `theme`      | `dark`           | `setItem("theme", value)`    | `getItem`, a `storage` listener |
| `sidebar`    | `{"open":false}` | `JSON.stringify` + `setItem` | `JSON.parse(getItem(...))`      |

Read real values from a few devices or the browser's devtools: plain text and JSON text need different handling, and so do keys with IDs inside them (`user.42.locale`).

## Core Patterns

### Move legacy keys into Silo's namespace in the first migration

```ts
import { Silo, value } from "@priemskiyyy/silo";
import type { TextFormat } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

const legacyText = {
  stringify: (value: unknown) =>
    typeof value === "string" ? value : JSON.stringify(value),
  parse: (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  },
} satisfies TextFormat;

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
        sidebar: value({
          schema: z.object({ open: z.boolean() }),
          fallback: { open: true },
        }),
      },
    },
    legacy: {
      namespace: "",
      adapters: [localStorageAdapter({ format: legacyText }), memory()],
      schema: {},
    },
  },
  migrations: {
    1: (store) => {
      const legacy = store.storage("legacy");

      legacy.move("theme", { to: "default" });
      legacy.move("sidebar", { to: "default" });
    },
  },
});
```

The `legacy` storage declares no values; it exists so the migration can address the bare keys (`namespace: ""`) and read their text leniently. `move` reads `dark` through `legacyText`, writes it through the default storage's JSON as `silo:theme` = `"dark"`, and removes `theme`. JSON text such as `{"open":false}` parses as before. A device without the old keys moves nothing, and the step is safe to rerun. Text that happens to be valid JSON (`42`, `true`) comes back as a number or boolean; let the schema coerce it (`z.coerce.string()`) when the old value was a string.

### Keep the existing names when other code still reads them

```ts
import { Silo, value } from "@priemskiyyy/silo";
import type { TextFormat } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

const plainText = {
  stringify: (value: unknown) =>
    typeof value === "string" ? value : JSON.stringify(value),
  parse: (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  },
} satisfies TextFormat;

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: { draft: value({ schema: z.string(), fallback: "" }) },
    },
    shared: {
      namespace: "",
      adapters: [localStorageAdapter({ format: plainText }), memory()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
  },
});

silo.value("shared.theme").set("dark"); // localStorage theme = dark
```

Choose this when a server reads the cookie by name, another bundle or a native shell reads the key, or the old code cannot all be replaced in one release. With `namespace: ""` the key is stored under its bare name and the format keeps the text exactly as the other readers expect. Keep this storage free of scopes: with an empty namespace, `scope("a").value("b")` and a key `b` under another store's namespace `a` are both stored at `a:b`. For names with dots or IDs in them (`user.42.locale`), use the storage's `keys` mapping instead (docs/storages.md#existing-storage-keys); its `decode` must return the logical address for every physical key it owns, including the version record `silo::version`, or `new Silo()` throws `keys.decode must reverse keys.encode`.

### Replace direct reads, writes and listeners

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");

const applyTheme = () => {
  document.documentElement.dataset["theme"] = theme.get();
};

applyTheme();
export const stopTheme = theme.subscribe(applyTheme);

export const toggleTheme = () => {
  theme.set(theme.get() === "dark" ? "light" : "dark");
};
```

Every `getItem` becomes `get()` (or a framework hook), every `setItem` and `removeItem` becomes `set()` and `remove()`, and every `window.addEventListener("storage", ...)` becomes `subscribe`. The `localStorage()` adapter already reports other tabs' writes, and the subscription also hears this tab's writes, hydration and expiry, which a `storage` listener never did. Delete the old hooks and helpers in the same change, so Silo is the only writer of its keys.

## Common Mistakes

### CRITICAL: Declaring the old names without moving the data

Wrong:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { z } from "zod";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
  },
});
```

The store reads `silo:theme`, finds nothing and renders `light` for every existing user; their `theme` key stays orphaned. Move the key in a first migration, or set the storage's `namespace` to `""` deliberately. Source: src/utils/internal/Keyspace.ts.

### CRITICAL: Reading plain text through the JSON format

`localStorage` holding `dark` (written by `setItem("theme", "dark")`) is not JSON, and the adapter's `JSON.parse` throws. Inside a migration, `store.get` or `move` on that key throws, the migration fails, and the whole store closes: values read their fallbacks and every write is refused. Without a migration, the value reports a `hydrate` error. Give the storage that reads legacy text a lenient `format` like `legacyText` above. Source: src/generators/createTextStorageAdapter.ts, docs/migrations.md#failure-semantics.

### HIGH: Keeping `setItem` calls next to the store

Wrong: leaving `localStorage.setItem("silo:theme", JSON.stringify(next))` in a settings screen while the header reads `silo.value("theme")`. A write in the same tab fires no `storage` event, so the store's snapshot and subscribers never see it, and the next `set()` overwrites it. Old code that writes a different format corrupts what Silo reads. Route every write through the handle. Source: docs/native-access.md#what-a-native-write-bypasses.

### HIGH: Keeping a hand-written `storage` listener

A leftover `window.addEventListener("storage", ...)` that parses and applies the value runs next to Silo's own observation: two code paths react to one change, and the listener still misses same-tab writes. Delete it and subscribe to the handle. Source: docs/external-observation.md.

### MEDIUM: Seeding values from the old keys at startup

Wrong: `silo.value("theme").set(globalThis.localStorage.getItem("theme") ?? "light")` on every start. It writes the fallback on devices without the old key, overwrites what the user chose through Silo with the stale old value on every start while the old key exists, and on an asynchronous storage supersedes the stored value before it was read. A migration runs once per device, before any value reads. Source: docs/migrations.md.

## Completion

- On a device with data from the old release, the first start shows the user's existing values, devtools shows `silo:` keys (or the deliberately kept names), `silo::version` once a migration ran, and no old keys where they were moved.
- A fresh profile starts on fallbacks with no errors on `silo.status` or any value's status.
- `grep` finds no `localStorage.getItem`, `setItem`, `removeItem` or `"storage"` listener left for keys Silo now owns.
