---
name: migrate-to-silo
description: "Use when introducing @priemskiyyy/silo into an application that already saves data with localStorage calls, a useLocalStorage hook or another persistence library: keeping every user's existing values, moving old keys under Silo in a first migration, reading old plain-text values that are not JSON, keeping old key names that other code still reads, and removing the old reads, writes and storage listeners. Not for changing data Silo already owns (write-migrations)."
metadata:
  purpose: "Teach how to adopt Silo over data that is already on users' devices without resetting it: inventory the existing keys and their text, move them under Silo's namespace in a first migration or keep their names deliberately, and replace every direct read, write and storage listener with handles, so Silo becomes the only writer."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.3"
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

## Rules

- List every existing key and the text it holds on disk before declaring the store (see Setup).
- Move old keys under Silo's namespace in the first migration (see Move old keys into Silo's namespace in the first migration).
- Read old plain text through a lenient format, never through the default JSON (see Common Mistakes: Reading plain text through the JSON format).
- Keep the old names only while other code still reads them (see Keep the existing names when other code still reads them).
- Replace every direct read, write and storage listener with a handle in the same change (see Replace direct reads, writes and listeners).

Silo composes physical keys as `${namespace}:${key}`, with the namespace `"silo"` by default. Text adapters parse stored text as JSON. Data an application wrote before Silo usually has neither. For example, the old key `theme` holds `dark`. Silo reads `silo:theme` holding `"dark"`. Declaring the same names without handling that resets every user to the fallbacks.

## Setup

List each existing key before writing the store:

| Existing key | Text on disk     | Written by                       | Read by                          |
| ------------ | ---------------- | -------------------------------- | -------------------------------- |
| `theme`      | `dark`           | `setItem("theme", value)`        | `getItem` and a storage listener |
| `sidebar`    | `{"open":false}` | `JSON.stringify`, then `setItem` | `JSON.parse(getItem(...))`       |

Read real values from a few devices or from the browser's devtools. Plain text and JSON text need different handling, and so do keys with IDs inside them, such as `user.42.locale`.

## Core Patterns

### Move old keys into Silo's namespace in the first migration

Use this when nothing outside the application reads the old keys.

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

- The `legacy` storage declares no values. It exists so the migration can address the bare keys with `namespace: ""` and read their text leniently.
- `move` reads `dark` through `legacyText`. It writes the value through the default storage's JSON as `silo:theme` holding `"dark"`, then removes `theme`. JSON text such as `{"open":false}` parses as before.
- A device without the old keys moves nothing, and the step is safe to rerun.
- Text that happens to be valid JSON, such as `42` or `true`, comes back as a number or a boolean. When the old values were strings, use `parse: (text) => text` instead, or let the schema coerce them with `z.coerce.string()`.

### Keep the existing names when other code still reads them

Use this when something outside the store still reads the old keys:

- a server reads the cookie by name;
- another bundle or a native shell reads the key;
- the old code cannot all be replaced in one release.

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

- With `namespace: ""` the key is stored under its bare name, and the format keeps the text exactly as the other readers expect.
- Keep this storage free of scopes. With an empty namespace, `scope("a").value("b")` is stored at `a:b`. So is a key `b` under another store's namespace `a`.
- For names with dots or IDs in them, such as `user.42.locale`, use the storage's `keys` mapping instead (docs/storages.md#existing-storage-keys).
- Its `decode` must return the logical address for every physical key it owns, including the version record `silo::version`. Otherwise `new Silo()` throws `keys.decode must reverse keys.encode`.

### Replace direct reads, writes and listeners

Use this for every place the old code touched the keys Silo now owns.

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

| Old code                                  | Silo replacement             |
| ----------------------------------------- | ---------------------------- |
| `getItem`                                 | `get()`, or a framework hook |
| `setItem`                                 | `set()`                      |
| `removeItem`                              | `remove()`                   |
| `window.addEventListener("storage", ...)` | `subscribe`                  |

- The `localStorage()` adapter already reports other tabs' writes.
- The subscription also hears this tab's writes, hydration and expiry, which a storage listener never did.
- Delete the old hooks and helpers in the same change, so Silo is the only writer of its keys.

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

Correct:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import type { TextFormat } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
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
      adapters: [localStorageAdapter()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
    legacy: {
      namespace: "",
      adapters: [localStorageAdapter({ format: legacyText })],
      schema: {},
    },
  },
  migrations: {
    1: (store) => {
      store.storage("legacy").move("theme", { to: "default" });
    },
  },
});
```

The store reads `silo:theme`, finds nothing and renders `light` for every existing user, and their `theme` key stays orphaned. Move the key in a first migration, or set the storage's `namespace` to `""` deliberately. Source: src/utils/internal/Keyspace.ts.

### CRITICAL: Reading plain text through the JSON format

Wrong:

```ts
import type { Storages } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";

export const legacy = {
  namespace: "",
  adapters: [localStorageAdapter(), memory()],
  schema: {},
} satisfies Storages[string];
```

Correct:

```ts
import type { Storages, TextFormat } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";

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

export const legacy = {
  namespace: "",
  adapters: [localStorageAdapter({ format: legacyText }), memory()],
  schema: {},
} satisfies Storages[string];
```

`legacy` is the storage the first migration moves keys out of, listed as `storages.legacy`. `localStorage` holding `dark`, written by `setItem("theme", "dark")`, is not JSON. The adapter's `JSON.parse` throws on it. Inside a migration, `store.get` or `move` on that key throws, the migration fails and the whole store closes: values read their fallbacks and every write is refused. Without a migration, the value reports a `hydrate` error. Give the storage that reads old text a lenient format such as `legacyText`. Source: src/generators/createTextStorageAdapter.ts, docs/migrations.md#failure-semantics.

### HIGH: Keeping `setItem` calls next to the store

Wrong:

```ts
export const chooseDarkTheme = () => {
  globalThis.localStorage.setItem("silo:theme", JSON.stringify("dark"));
};
```

Correct:

```ts
import { silo } from "src/silo";

export const chooseDarkTheme = () => {
  silo.value("theme").set("dark");
};
```

A write in the same tab fires no `storage` event, so the store's snapshot and subscribers never see it, and the next `set()` overwrites it. Old code that writes a different format corrupts what Silo reads. Route every write through the handle. Source: docs/native-access.md#what-a-native-write-bypasses.

### HIGH: Keeping a hand-written `storage` listener

Wrong:

```ts
const applyStoredTheme = (event: StorageEvent) => {
  if (event.key !== "silo:theme") {
    return;
  }

  document.documentElement.dataset["theme"] = event.newValue ?? "light";
};

window.addEventListener("storage", applyStoredTheme);
```

Correct:

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");
const applyTheme = () => {
  document.documentElement.dataset["theme"] = theme.get();
};

applyTheme();
export const stopTheme = theme.subscribe(applyTheme);
```

The leftover listener runs next to Silo's own observation, so two code paths react to one change, and it still misses same-tab writes. Delete it and subscribe to the handle. Source: docs/external-observation.md.

### MEDIUM: Seeding values from the old keys at startup

`silo.value("theme").set(globalThis.localStorage.getItem("theme") ?? "light")` on every start fails three ways:

- it writes the fallback on devices without the old key;
- while the old key exists, it overwrites what the user chose through Silo with the stale old value on every start;
- on an asynchronous storage, it supersedes the stored value before it was read.

A migration runs once per device, before any value reads. Source: docs/migrations.md.

## Completion

- On a device with data from the old release, the first start shows the user's existing values. The devtools show `silo:` keys, or the deliberately kept names, plus `silo::version` once a migration ran, and no old keys where they were moved. If a value reads its fallback, check the key's text against the format and the migration's `move` calls.
- A fresh profile starts on fallbacks with no errors on `silo.status` or on any value's status. If one reports an error, read its cause and fix the format or the step.
- `grep -rn "getItem\|setItem\|removeItem\|\"storage\"" src` finds nothing left for keys Silo now owns. If it does, replace the call with the handle as above.
