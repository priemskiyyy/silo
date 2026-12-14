---
name: configure-storages
description: "Use when deciding where Silo values live with @priemskiyyy/silo: splitting a store into named storages, ordering candidate adapter lists so the store still constructs, gating storage on consent, choosing between localStorage, sessionStorage, IndexedDB, cookies, the URL, React Native, secure and server backends, keeping the first frame synchronous, picking a text format, keeping storages from colliding, and hearing other tabs and devices. Not for value declarations (declare-values) or keys written before Silo (migrate-to-silo)."
metadata:
  purpose: "Teach how to split a store into named storages, order each candidate adapter list so construction succeeds where persistence is optional, keep the first frame synchronous where it matters, keep storages that share a medium from colliding, and know which backends report outside changes and what a native write bypasses."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
sources:
  - src/types/Storages.ts
  - src/types/SiloOptions.ts
  - src/utils/internal/adapter/AcquiredStorages.ts
  - src/utils/internal/Keyspace.ts
  - priemskiyyy/silo:docs/storages.md
  - priemskiyyy/silo:docs/adapters.md
  - priemskiyyy/silo:docs/sync-vs-async.md
  - priemskiyyy/silo:docs/external-observation.md
  - priemskiyyy/silo:docs/native-access.md
requires:
  - declare-values
---

# Storages and adapters

Read declare-values first: every storage carries a schema of those declarations.

## Rules

- End a candidate list with `memory()` when losing data on reload is acceptable, and leave it out when persistence is required (see Order the candidate list).
- List only synchronous candidates in a storage that renders in the first frame (see Keep the first frame synchronous where it matters).
- Give storages that share a medium their own namespace (see Give storages on one medium their own namespace).
- Import `localStorage` and `sessionStorage` under an alias (see Common Mistakes: Calling the DOM global after importing the adapter).
- Write only through value handles, never through the backend or `silo.native` (see Common Mistakes: Writing around the store).
- Behind an adapter that reports no outside changes, call `reload()` or wrap it in `simulcast()` (see Hear changes made elsewhere).

A store is a set of named storages. Each has a schema, an ordered list of candidate adapters and optionally its own namespace. The `default` storage is required, and its keys are addressed bare. Every other storage's keys are addressed as `storage.key`.

## Setup

```ts
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { searchParams } from "@priemskiyyy/silo-search-params";
import { sessionStorage as sessionStorageAdapter } from "@priemskiyyy/silo-session-storage";
import { z } from "zod";

export const silo = new Silo({
  namespace: "acme",
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
    session: {
      adapters: [sessionStorageAdapter(), memory()],
      schema: { wizardStep: value({ schema: z.number().int(), fallback: 0 }) },
    },
    journal: {
      adapters: [indexedDb({ name: "acme" }), memory()],
      schema: { entries: value({ schema: z.array(z.string()), fallback: [] }) },
    },
    url: {
      adapters: [searchParams(), memory()],
      schema: {
        filter: value({ schema: z.enum(["all", "open"]), fallback: "all" }),
      },
    },
  },
});

silo.value("theme").set("dark"); // localStorage acme:theme
silo.value("journal.entries").get(); // IndexedDB acme:entries
silo.value("url.filter").set("open"); // ?filter=%22open%22, the URL hides the namespace
```

- Install one package per adapter, named `@priemskiyyy/silo-<name>`.
- Import `localStorage` and `sessionStorage` under an alias: the factories share the DOM globals' names and shadow them in the importing module.

Pick each storage's adapter by what its values need:

| Need                                                     | Adapter                                                                      | Mode  |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- | ----- |
| A preference that survives a reload, in the first frame  | `localStorage()`                                                             | sync  |
| One tab's state: a wizard step, a scroll position        | `sessionStorage()`                                                           | sync  |
| Large values, or a `Date`, `Map`, `Blob` without a codec | `indexedDb()` (indexeddb-adapter skill)                                      | async |
| A value the server reads on every request                | `cookie()`                                                                   | sync  |
| Filters and sort orders in a shareable link              | `searchParams()` (search-params-adapter skill)                               | sync  |
| React Native, read in the first frame                    | `mmkv({ storage })`                                                          | sync  |
| React Native without a native module                     | `asyncStorage({ storage })`                                                  | async |
| A token on a device                                      | `secureStore({ store })` on Expo, `keychain({ keychain })`                   | async |
| A browser extension, shared with its service worker      | `chromeStorage({ area })`                                                    | async |
| Electron main process, Node tools                        | `electronStore({ store })`, `jsonFile({ path })`, `sqlite({ database })`     | sync  |
| Tauri                                                    | `tauriStore({ store })`                                                      | async |
| Server-side, shared by every process                     | `redis({ client })`, `cloudflareKv({ namespace })`, `unstorage({ storage })` | async |
| Values that follow the user across devices               | `http({ url })` (http-adapter skill), live with `simulcast()`                | async |
| Tests, server renders, the end of a candidate list       | `memory()`                                                                   | sync  |

## Core Patterns

### Order the candidate list

Use this when you write a storage's adapter list, or gate a storage on consent.

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";

export const createSilo = (consent: { analytics: boolean }) =>
  new Silo({
    storages: {
      default: {
        adapters: [
          localStorageAdapter({ available: () => consent.analytics }),
          memory(),
        ],
        schema: { lastVisit: value<number>() },
      },
    },
  });
```

- Each storage takes the first candidate whose `available()` probe returns `true` and whose native handle and observer set up without throwing. The rest are disposed, and the choice is final for the store's life. `silo.diagnostics.get().storages` and the devtools sidebar show which adapter won.
- Every candidate is tried, including the last. If none works, `new Silo()` throws an `AggregateError` naming the storage, with each candidate's failure in `errors`.
- Every shipped adapter takes `available?: () => boolean` to replace its probe, as above. Adapters handed a client, such as an MMKV instance or a Redis client, default to `true`. The probe is synchronous and opens nothing: a database that fails to open, a later quota error or a server outage is reported on the value's status and never switches to the next candidate.
- End a list with `memory()` when losing data on reload is acceptable: the store then constructs on a server, with blocked site data and in old private windows. Values in memory are gone on reload, and nothing reports an error. When persistence is required, leave `memory()` out and handle the constructor error or the adapter's write errors.

### Keep the first frame synchronous where it matters

Use this when a value such as the theme, the layout or the locale must be right in the first frame.

```ts
import { silo } from "src/silo";

silo.value("theme").get(); // the stored theme: every default candidate is synchronous
silo.value("journal.entries").get(); // [] until IndexedDB answers
```

- A storage is synchronous only when every candidate in its list is. One asynchronous candidate anywhere in the list makes the storage asynchronous, whichever candidate wins, and makes the store's migrations asynchronous too.
- On a synchronous storage with no pending migration, `silo.value(key)` hydrates before it returns, so the first `get()` is the stored value. On an asynchronous one the first `get()` is the fallback, and the stored value arrives later.
- Put first-frame values in a synchronous default storage, and large data in a named asynchronous one.
- When the default storage is synchronous and no migration step is pending, the store reads the version record and opens the migration gate in the constructor. The first frame then keeps its persisted values.

### Choose a text format

Use this when stored text must stay readable by other code, or when JSON cannot carry a value.

```ts
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import type { TextFormat } from "@priemskiyyy/silo";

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

export const adapter = localStorageAdapter({ format: plainText });
```

- Text adapters write JSON unless given a `format` with `stringify` and `parse`. `superjson` and `devalue` fit as they are. Both keep a `Date` or a `Map` alive.
- A `stringify` that answers `undefined` is a removal. Text that does not parse fails hydration, and the raw text stays in place.
- Changing the format over existing data is a migration.
- Structured adapters take no format: memory, IndexedDB and Durable Objects. Neither do adapters whose library serializes the value: Chrome storage, Electron Store, the Tauri store, JSON files and unstorage.

### Give storages on one medium their own namespace

Use this when two storages use the same medium, such as two storages over `localStorage()`.

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";

export const silo = new Silo({
  namespace: "acme",
  storages: {
    default: {
      namespace: "acme-preferences",
      adapters: [localStorageAdapter()],
      schema: { id: value<string>() },
    },
    account: {
      namespace: "acme-account",
      adapters: [localStorageAdapter()],
      schema: { id: value<string>() },
    },
  },
});
```

- A physical key is `${namespace}:${...scopeSegments}:${key}`, and the storage name is not part of it. Two storages over one medium with the same namespace and key name write the same stored value. Separate adapter instances do not separate `localStorage`.
- The namespace is resolved per storage after selection. The storage's own namespace wins and replaces the store's. Otherwise a winning adapter with a hidden keyspace, such as `searchParams()`, gets none. Otherwise the store's namespace applies, and without one it is `"silo"`.
- Changing a namespace over existing data is a migration.
- When storages share a medium, compare `physicalKey` in `silo.diagnostics.get().records` or in the devtools.

### Hear changes made elsewhere

Use this when another tab, device or process can change a stored value.

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");
const applyTheme = () => {
  document.documentElement.dataset["theme"] = theme.get();
};

applyTheme();
export const stopTheme = theme.subscribe(applyTheme);
```

| Adapter                                     | Reports changes made elsewhere                                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `localStorage()`                            | other tabs on the origin, through the `storage` event                                                               |
| `sessionStorage()`                          | only same-session frames; two tabs share nothing                                                                    |
| `indexedDb()`                               | other Silo IndexedDB adapters on the same database and store                                                        |
| `searchParams()`                            | back and forward; other tabs on the path with `sharing: "cross-tab"`                                                |
| `chromeStorage()`                           | every context of the extension                                                                                      |
| `mmkv()`, `electronStore()`, `tauriStore()` | every writer of that backend                                                                                        |
| `icloud()`                                  | the same account's other devices                                                                                    |
| `simulcast({ adapter, channel })`           | publications on the channel, plus the wrapped adapter's own                                                         |
| everything else                             | nothing: memory, cookies, AsyncStorage, secure stores, HTTP, Redis, SQLite, JSON files, unstorage and Cloudflare KV |

- Another tab that changes the theme runs `applyTheme`, because `localStorage()` reports other tabs' writes.
- Observed changes update records the store already holds and notify their subscribers. A key never reached in this store is read normally when it is first reached.
- Behind an adapter that reports nothing, call `reload()` on the handle, or wrap the adapter in `simulcast()` (simulcast-adapter skill).
- Do not add a `storage` event listener of your own.

### Reach the backend through `silo.native`

Use this when you need the backend's own handle to inspect raw data.

```ts
import { silo } from "src/silo";

export const persistentKeys = () => {
  const storage = silo.native.default;

  if (storage === null || storage instanceof Map) {
    return [];
  }

  return Array.from({ length: storage.length }, (_, index) =>
    storage.key(index),
  );
};
```

- `silo.native.<storage>` is the winning adapter's own handle, typed as the union of the list's candidates and stable for the store's life.
- It is a `Map` for `memory()` and `Storage | null` for web storage. `null` means site data is blocked or there is no DOM, and a `Map` means the list fell through to `memory()`, so neither holds persistent keys. IndexedDB gives a `{ name, version, database() }` handle, and MMKV or Redis give back the client you passed.
- Reading is raw: physical keys, text as stored, and expiry envelopes.
- Writing through it bypasses the codec and `flush()`. The store hears about it only when the adapter observes its own backend, so a native `localStorage.setItem` in the same tab stays invisible until the next hydration.

## Common Mistakes

### HIGH: A lone browser adapter

Wrong:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter()],
      schema: { theme: value({ fallback: "light" }) },
    },
  },
});
```

Correct:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: { theme: value({ fallback: "light" }) },
    },
  },
});
```

During server rendering, in tests without a DOM, or for users who block site data, the probe fails and no candidate is left. `new Silo()` then throws `No adapter could initialize storage "default".` End the list with `memory()` when session-only data is acceptable, or use a server adapter on the server. Source: src/utils/internal/adapter/AcquiredStorages.ts.

### HIGH: Calling the DOM global after importing the adapter

Wrong:

<!-- snippet: check -->

```ts no-check expect-error=TS2339
import { localStorage } from "@priemskiyyy/silo-local-storage";

const raw = localStorage.getItem("acme:theme");
```

Correct:

```ts
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";

export const adapter = localStorageAdapter();
export const raw = globalThis.localStorage.getItem("acme:theme");
```

The import shadows `window.localStorage` in that module, so `localStorage.getItem` calls a property of the adapter factory and fails. The same applies to `sessionStorage`. Source: docs/adapters.md#localstorage-and-sessionstorage-shadow-the-dom-globals.

### HIGH: Writing around the store

Wrong:

```ts
export const chooseDarkTheme = () => {
  globalThis.localStorage.setItem("acme:theme", JSON.stringify("dark"));
};
```

Correct:

```ts
import { silo } from "src/silo";

export const chooseDarkTheme = () => {
  silo.value("theme").set("dark");
};
```

The `storage` event never fires in the tab that wrote, so the store's snapshot stays old and no subscriber runs. The codec and the schema are skipped, and `flush()` knows nothing about the write. A write through `silo.native` in the same tab has the same effect. Source: docs/native-access.md#what-a-native-write-bypasses.

### HIGH: Two storages with the same namespace on one medium

Wrong:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter()],
      schema: { id: value<string>() },
    },
    account: {
      adapters: [localStorageAdapter()],
      schema: { id: value<string>() },
    },
  },
});
```

Correct: give each storage its own `namespace`, as in Give storages on one medium their own namespace.

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";

export const silo = new Silo({
  storages: {
    default: {
      namespace: "acme-preferences",
      adapters: [localStorageAdapter()],
      schema: { id: value<string>() },
    },
    account: {
      namespace: "acme-account",
      adapters: [localStorageAdapter()],
      schema: { id: value<string>() },
    },
  },
});
```

Both storages store `id` at `silo:id`, so writing one overwrites the other with no error. Source: docs/storages.md#isolate-storages-that-share-a-backend.

### HIGH: Expecting `memory()` to catch an IndexedDB open failure

Wrong:

```ts
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { memory } from "@priemskiyyy/silo-memory";

export const journalAdapters = [indexedDb({ name: "acme" }), memory()];
```

Correct:

```ts
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { memory } from "@priemskiyyy/silo-memory";

export const openJournalAdapter = async () => {
  const persistent = indexedDb({ name: "acme" });

  try {
    await persistent.native.database();
    return persistent;
  } catch {
    persistent.dispose();
    return memory();
  }
};
```

The list selects IndexedDB whenever the API exists. If the database then fails to open, every read reports a `hydrate` error, and memory is never tried. Open the database before constructing the store when a fallback is required; the indexeddb-adapter skill has the full startup pattern. Source: docs/adapters.md#candidate-lists-and-available.

### MEDIUM: An asynchronous candidate in a first-frame storage

`adapters: [localStorageAdapter(), indexedDb(), memory()]` turns the default storage asynchronous even when `localStorage` wins. The theme then renders its fallback first, and migrations run asynchronously. Keep first-frame storages synchronous throughout the list. Source: docs/sync-vs-async.md#the-list-decides-the-mode.

### MEDIUM: Changing `format` or `namespace` over existing data

Old text no longer parses under a new format, and a new namespace composes different physical keys. Existing users then read fallbacks, with `hydrate` errors in the format case. Move the data in a migration, or keep the old setting. Source: docs/adapters.md#text-formats, docs/storages.md.

## Completion

- In a normal browser, `silo.diagnostics.get().storages` names the intended adapter for every storage, and `memory` only where that is acceptable. If one shows `memory` unexpectedly, find which earlier candidate's probe failed or threw.
- Every storage that renders in the first frame lists synchronous candidates only. If one lists an asynchronous candidate, move that value to a named storage.
- Storages that share a medium have distinct namespaces, and no two `physicalKey` values in `silo.diagnostics.get().records` overlap. If two do, give each storage its own `namespace`.
- `grep -rn "localStorage\.\|sessionStorage\.\|silo\.native" src` finds no writes outside value handles. If it finds one, write through `silo.value(key).set()` instead.
