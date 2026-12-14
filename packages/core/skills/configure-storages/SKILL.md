---
name: configure-storages
description: "Use when deciding where Silo values live (@priemskiyyy/silo):
  the storages option with a default storage and named ones addressed as
  storage.key, candidate adapter lists such as [localStorage(), memory()],
  available() probes gated by consent, choosing between localStorage,
  sessionStorage, IndexedDB, cookies, the URL, MMKV, AsyncStorage, secure
  stores, Redis or HTTP, synchronous versus asynchronous storages and the
  first frame, text formats such as superjson, namespaces and colliding keys,
  which adapters hear other tabs and devices, and silo.native. Not for the
  value declarations themselves (declare-values) or existing keys written
  before Silo (migrate-to-silo)."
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

A store is a set of named storages. Each has a schema, an ordered list of candidate adapters and optionally its own namespace. The `default` storage is required and its keys are addressed bare; every other storage's keys are addressed as `storage.key`.

## Setup

```ts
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

Install one package per adapter (`@priemskiyyy/silo-<name>`). Import `localStorage` and `sessionStorage` under an alias: the factories share the DOM globals' names and shadow them in the importing module.

## Core Patterns

### Order the candidate list

At construction each storage takes the first candidate whose `available()` probe returns `true` and whose native handle and observer set up without throwing; the rest are disposed. Every candidate is tried, including the last. If none works, `new Silo()` throws an `AggregateError` naming the storage, with each candidate's failure in `errors`. The choice is final for the store's life.

- End a list with `memory()` when losing data on reload is acceptable: the store then constructs on a server, with blocked site data and in old private windows. Values in memory are gone on reload, and nothing reports an error.
- Leave `memory()` out when persistence is required, and handle the constructor error or the adapter's write errors instead.
- The probe is synchronous and opens nothing. An IndexedDB database that exists but fails to open, a later quota error or a server outage is reported on the value's status; it never switches to the next candidate.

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

Every shipped adapter takes `available?: () => boolean` to replace its probe. Adapters handed a client (an MMKV instance, a Redis client) default to `true`. `silo.diagnostics.get().storages` and the devtools sidebar show which adapter won.

### Pick the adapter by what the value needs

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
| Values that follow the user across devices               | `http({ url })` (http-adapter), live with `simulcast()`                      | async |
| Tests, server renders, the end of a candidate list       | `memory()`                                                                   | sync  |

### Keep the first frame synchronous where it matters

A storage is synchronous only when every candidate in its list is. One asynchronous candidate anywhere in the list makes the storage asynchronous, whichever candidate wins, and makes the store's migrations asynchronous too. On a synchronous storage with no pending migration, `silo.value(key)` hydrates before it returns, so the first `get()` is the stored value. On an asynchronous one the first `get()` is the fallback and the stored value arrives later. Put first-frame values (theme, layout, locale) in a synchronous default storage and large data in a named asynchronous one; when the default storage is synchronous and no migration step is pending, the store reads the version record and opens the migration gate in the constructor, so the first frame keeps its persisted values.

### Choose a text format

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

Text adapters write `JSON` unless given a `format` with `stringify` and `parse`; `superjson` and `devalue` fit as they are and keep a `Date` or a `Map` alive. `stringify` answering `undefined` is a removal, text that does not parse fails hydration with the raw text left in place, and changing the format over existing data is a migration. Structured adapters (`memory`, `indexedDb`, Durable Objects) and library-serialized ones (`chromeStorage`, `electronStore`, `tauriStore`, `jsonFile`, `unstorage`) take no `format`.

### Give storages on one medium their own namespace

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

A physical key is `${namespace}:${...scopeSegments}:${key}`; the storage name is not part of it. Two storages over the same medium with the same namespace and key name write the same stored value, and separate adapter instances do not separate `localStorage`. The namespace is resolved per storage after selection: the storage's own `namespace` (which replaces the store's), else nothing when the winning adapter declares a hidden keyspace (`searchParams()`), else the store's `namespace`, else `"silo"`. Changing a namespace over existing data is a migration. Compare `physicalKey` in `silo.diagnostics.get().records` or the devtools when storages share a medium.

### Know which adapters hear other writers

| Adapter                                     | Reports changes made elsewhere                                                                                             |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `localStorage()`                            | other tabs on the origin, through the `storage` event                                                                      |
| `sessionStorage()`                          | only same-session frames; two tabs share nothing                                                                           |
| `indexedDb()`                               | other Silo IndexedDB adapters on the same database and store                                                               |
| `searchParams()`                            | back and forward; other tabs on the path with `sharing: "cross-tab"`                                                       |
| `chromeStorage()`                           | every context of the extension                                                                                             |
| `mmkv()`, `electronStore()`, `tauriStore()` | every writer of that backend                                                                                               |
| `icloud()`                                  | the same account's other devices                                                                                           |
| `simulcast({ adapter, channel })`           | publications on the channel, plus the wrapped adapter's own                                                                |
| everything else                             | nothing: `memory`, `cookie`, `asyncStorage`, secure stores, `http`, `redis`, `sqlite`, `jsonFile`, `unstorage`, Cloudflare |

Observed changes update records the store already holds and notify their subscribers; a key never reached in this store is read normally when it is first reached. Behind an adapter that reports nothing, call `reload()` on the handle, or wrap the adapter in `simulcast()` (simulcast-adapter skill). Do not add a `storage` event listener of your own.

### Reach the backend through `silo.native`

```ts
import { silo } from "src/silo";

export const persistentKeys = () => {
  const storage = silo.native.default;

  if (storage instanceof Map) {
    return [...storage.keys()];
  }

  return [];
};
```

`silo.native.<storage>` is the winning adapter's own handle (`Map` for `memory()`, `Storage | null` for web storage, a `{ name, version, database() }` handle for IndexedDB, the client you passed for MMKV or Redis), typed as the union of the list's candidates and stable for the store's life. Reading is raw: physical keys, text as stored, expiry envelopes. Writing through it bypasses the codec and `flush()`, and the store hears about it only when the adapter observes its own backend: a native `localStorage.setItem` in the same tab stays invisible until the next hydration.

## Common Mistakes

### HIGH: A lone browser adapter

Wrong: `adapters: [localStorage()]` in a store that is also constructed during server rendering, in tests without a DOM, or for users who block site data. The probe fails, no candidate is left and `new Silo()` throws `No adapter could initialize storage "default".` Correct: `[localStorage(), memory()]` when session-only data is acceptable, or a server adapter on the server. Source: src/utils/internal/adapter/AcquiredStorages.ts.

### HIGH: Calling the DOM global after importing the adapter

Wrong:

```ts no-check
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

Wrong: `globalThis.localStorage.setItem("silo:theme", "\"dark\"")` or `silo.native.default.set(...)` in the same tab to "sync" a value. The `storage` event never fires in the tab that wrote, so the store's snapshot stays old, no subscriber runs, the codec and schema are skipped and `flush()` knows nothing about it. Write through `silo.value(key).set()`. Source: docs/native-access.md#what-a-native-write-bypasses.

### HIGH: Two storages with the same namespace on one medium

`default` and `account` both over `localStorage()` with the store's namespace both store `id` at `silo:id`, so writing one overwrites the other with no error. Give each its own `namespace`. Source: docs/storages.md#isolate-storages-that-share-a-backend.

### HIGH: Expecting `memory()` to catch an IndexedDB open failure

`[indexedDb(), memory()]` selects IndexedDB whenever the API exists. If the database then fails to open, every read reports a `hydrate` error and memory is never tried. Open the database before constructing the store when a fallback is required; the indexeddb-adapter skill has the startup pattern. Source: docs/adapters.md#candidate-lists-and-available.

### MEDIUM: An asynchronous candidate in a first-frame storage

`adapters: [localStorageAdapter(), indexedDb(), memory()]` turns the default storage asynchronous even when `localStorage` wins, so the theme renders its fallback first and migrations run asynchronously. Keep first-frame storages synchronous throughout the list. Source: docs/sync-vs-async.md#the-list-decides-the-mode.

### MEDIUM: Changing `format` or `namespace` over existing data

Old text no longer parses under a new format, and a new namespace composes different physical keys, so existing users read fallbacks (with `hydrate` errors in the format case). Move the data in a migration, or keep the old setting. Source: docs/adapters.md#text-formats, docs/storages.md.

## Completion

- `silo.diagnostics.get().storages` names the intended adapter for every storage in a normal browser, and `memory` only where that is acceptable.
- Every storage that renders in the first frame lists synchronous candidates only.
- Storages that share a medium have distinct namespaces, and `physicalKey` values in diagnostics do not overlap.
- No code writes to the backend except through value handles.
