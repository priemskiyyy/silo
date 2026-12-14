---
name: write-adapter
description:
  "Use when connecting Silo (@priemskiyyy/silo) to a backend no shipped
  adapter covers: createTextStorageAdapter for string stores (a native
  key-value module, a KV service, a file) and createStorageAdapter for
  structured ones, sync versus async mode, available() probes, opaque
  physical keys, observe with StorageChange reports and echo suppression,
  the keyspace declaration, dispose, the options type, and the shared
  testStorageAdapter conformance suite from @priemskiyyy/silo/testing. Not
  for choosing among shipped adapters (configure-storages)."
metadata:
  purpose: "Teach how to map a storage backend onto the adapter contract and nothing more: pick the generator and the mode, report failures and outside changes faithfully, keep keys and values opaque, leave ordering, coalescing and decoding to the core, release only what the adapter opened, and prove it with the conformance suite."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
sources:
  - src/generators/createTextStorageAdapter.ts
  - src/generators/createStorageAdapter.ts
  - src/types/StorageAdapterShape.ts
  - src/types/StorageChange.ts
  - src/types/TextStorageChange.ts
  - src/types/KeyspaceDeclaration.ts
  - src/testing/testStorageAdapter.ts
  - priemskiyyy/silo:docs/writing-an-adapter.md
  - priemskiyyy/silo:docs/testing-adapters.md
requires:
  - configure-storages
---

# Writing a storage adapter

Read configure-storages first: an adapter is one candidate in a storage's list.

An adapter reads and writes adapter-level values at opaque physical keys, says whether its platform is present, and reports changes it did not make. The core owns everything else: key composition, codecs and schemas, snapshots, write ordering and coalescing, `flush()`, expiry and migrations.

## Setup

| Backend holds                                    | Generator                  | Format owned by                  |
| ------------------------------------------------ | -------------------------- | -------------------------------- |
| Strings: web storage, MMKV, a KV service, a file | `createTextStorageAdapter` | the adapter (`JSON` or `format`) |
| Structured values: IndexedDB, a `Map`, a table   | `createStorageAdapter`     | the backend                      |

Both are exported from `@priemskiyyy/silo` and return a `SyncStorageAdapter` or `AsyncStorageAdapter` from the mapping's `mode`. Use them rather than writing the object by hand: they make `dispose()` idempotent, silence observers after disposal, refuse operations after disposal with an error naming the adapter and key, and keep absent `keys` and `observe` absent.

A package mirrors the closest shipped adapter: `src/index.ts` exports the factory and its options type only, `src/<name>.ts` holds one exported arrow function, `src/types/<Name>AdapterOptions.ts` the options with JSDoc, plus a conformance test.

## Core Patterns

### A text adapter over a synchronous native store

```ts
// src/nativeKeyValue.ts
import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { TextFormat, TextStorageChange } from "@priemskiyyy/silo";

export type NativeStore = {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
  getAllKeys(): string[];
  addOnValueChangedListener(listener: (key: string) => void): {
    remove: () => void;
  };
};

export type NativeKeyValueAdapterOptions = {
  /** The store the application created. The adapter never closes it. */
  storage: NativeStore;
  /** Overrides the probe. Defaults to available, since the store was handed over. */
  available?: () => boolean;
  /** How values become text. Defaults to `JSON`. */
  format?: TextFormat;
};

export const nativeKeyValue = ({
  storage,
  available = () => true,
  format,
}: NativeKeyValueAdapterOptions) => {
  const stops = new Set<() => void>();
  const readChange = (key: string): TextStorageChange => {
    try {
      return { key, text: storage.getString(key) };
    } catch (cause) {
      return { key, error: { cause } };
    }
  };

  return createTextStorageAdapter({
    mode: "sync",
    name: "native-key-value",
    native: storage,
    format,
    read: (key) => storage.getString(key),
    write: (key, text) => storage.set(key, text),
    remove: (key) => storage.delete(key),
    keys: () => storage.getAllKeys(),
    available,
    dispose: () => {
      for (const stop of [...stops]) {
        stop();
      }
    },
    observe: (listener) => {
      const subscription = storage.addOnValueChangedListener((key) =>
        listener(readChange(key)),
      );
      const stop = () => {
        stops.delete(stop);
        subscription.remove();
      };

      stops.add(stop);

      return stop;
    },
  });
};
```

The text generator stringifies on `write` (a `stringify` answering `undefined` becomes `remove`), parses on `read`, and throws from `get` when text does not parse, so the core reports a `hydrate` error. `read` may answer `null` or `undefined` for an absent key. Observed text is decoded the same way; text that does not decode is reported as `{ key, error }` instead of replacing the snapshot. The backend read is guarded on its own, so an exception thrown by a consumer of `listener` is never reported as corrupt storage. Taking the store as an option and importing nothing from the platform package lets the module load anywhere.

### A structured adapter over an asynchronous backend

```ts
import { createStorageAdapter } from "@priemskiyyy/silo";

type Table = {
  read(key: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
  drop(key: string): Promise<void>;
  list(): Promise<string[]>;
};

export type RemoteTableAdapterOptions = {
  table: Table;
  available?: () => boolean;
};

export const remoteTable = ({
  table,
  available = () => true,
}: RemoteTableAdapterOptions) =>
  createStorageAdapter({
    mode: "async",
    name: "remote-table",
    native: table,
    get: (key) => table.read(key),
    set: (key, value) => table.write(key, value),
    remove: (key) => table.drop(key),
    keys: () => table.list(),
    available,
    dispose: () => {},
  });
```

`set` receives the adapter-level value: the codec's output, wrapped in `{ value, expires: { at } }` for an expiring key. `get` returns that same shape, `undefined` for an absent key; `null` is a stored value. Resolve `set` when the write is durable, because `flush()` resolving is what the application relies on. `dispose` is synchronous on both modes. Here the table belongs to the application, so disposing releases nothing.

### Pick the mode from the slowest operation

`mode: "sync"` promises that every operation settles in the calling frame; `"async"` that every operation returns a promise. A backend whose first read needs asynchronous setup (opening a database, loading a file) is asynchronous, even if later reads could come from a cache. One asynchronous candidate makes the whole storage asynchronous and moves its first frame to fallbacks, so do not choose `async` for a backend that can answer synchronously.

### Probe cheaply, open lazily

`available()` is called once per candidate at construction. It must be synchronous, open nothing, and answer `false` instead of throwing: a blocked-storage getter throws, and a server has no `window`. Resolve the platform inside the operations (or a getter for `native`), never at import or as the factory's first line, so a candidate list ending in `memory()` can fall back. `native` is identity-stable for the adapter's life, `null` where the platform is absent; if the underlying object can be replaced or force-closed, expose a stable wrapper, as the IndexedDB adapter does. Every shipped adapter accepts `available?: () => boolean`, and every text adapter `format?: TextFormat`; keep those names.

### Declare how the medium treats the namespace

`keyspace: { namespace: "hidden" }` tells the store to leave its namespace out of this adapter's keys when it wins its list, as `searchParams()` does for a query string the page owns. Absent, or `"visible"`, keeps the prefix, which is right for any medium other scripts share. A storage's own `namespace` overrides it. Most adapters declare nothing. Keys are opaque either way: store the key exactly as received; if the backend restricts characters, encode reversibly and decode in `keys()` and in observed changes.

### Prove the contract with the conformance suite

```ts
// src/nativeKeyValue.fixture.ts
import type { NativeStore } from "src/nativeKeyValue";

export const createFakeNativeStore = (): NativeStore => {
  const values = new Map<string, string>();
  const listeners = new Set<(key: string) => void>();
  const notify = (key: string) => {
    for (const listener of [...listeners]) {
      listener(key);
    }
  };

  return {
    getString: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
      notify(key);
    },
    delete: (key) => {
      values.delete(key);
      notify(key);
    },
    getAllKeys: () => [...values.keys()],
    addOnValueChangedListener: (listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
};
```

```ts
import { testStorageAdapter } from "@priemskiyyy/silo/testing";
import { nativeKeyValue } from "src/nativeKeyValue";
import { createFakeNativeStore } from "src/nativeKeyValue.fixture";

testStorageAdapter({
  name: "native-key-value",
  createAdapter: () => nativeKeyValue({ storage: createFakeNativeStore() }),
  externalWrite: (adapter, change) => {
    if (change.key === null) {
      for (const key of adapter.native.getAllKeys()) {
        adapter.native.delete(key);
      }
      return;
    }

    adapter.native.set(change.key, JSON.stringify(change.value));
  },
});
```

`testStorageAdapter` (Vitest is its optional peer) registers a `describe` block that checks mode consistency, round trips of a value corpus (`values` adds backend-specific ones), absent versus `null`, refusal after disposal, and, when the adapter has them, `keys()` and `observe`. `externalWrite` writes through the backend as another client would; without it the observation block is skipped. Backend semantics (quota, real cross-tab delivery, a cold factory) need their own tests.

## Common Mistakes

### CRITICAL: A mode that does not match every operation

Wrong: `createStorageAdapter({ mode: "sync", get: (key) => client.get(key), ... })` where `client.get` returns a promise. The core takes the promise object as the raw value, and conformance fails with `a "sync" adapter must return a settled value from every operation, never a promise`. The same slip in a `createTextStorageAdapter` mapping's `read` is quieter: a promise is not text, so every key reads as absent with a `ready` status. Declare `mode: "async"`, and with it every operation returns a promise. Source: src/testing/testStorageAdapter.ts, src/generators/createTextStorageAdapter.ts.

### HIGH: Swallowing write failures

Wrong:

```ts no-check
write: (key, text) => {
  try {
    storage.set(key, text);
  } catch {}
},
```

The core catches a thrown or rejected `set`, keeps the optimistic snapshot and reports `{ phase: "write" }`; `flush()` rejects. A swallowed failure makes a full disk look like a successful save. Let it throw. Source: docs/writing-an-adapter.md#rules.

### HIGH: Touching the platform at import or in the factory

Wrong: `const storage = globalThis.localStorage;` at module scope or as the factory's first line. It throws when site data is blocked, and on a server it captures `undefined` that every later operation trips over, so a list ending in `memory()` cannot fall back cleanly.

Correct:

```ts
import { createTextStorageAdapter } from "@priemskiyyy/silo";

const platform = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const webStorage = () =>
  createTextStorageAdapter<Storage | null>({
    mode: "sync",
    name: "web-storage",
    get native() {
      return platform();
    },
    read: (key) => platform()?.getItem(key),
    write: (key, text) => {
      const storage = platform();

      if (storage === null) {
        throw new Error(
          `Cannot write "${key}": this environment has no localStorage.`,
        );
      }

      storage.setItem(key, text);
    },
    remove: (key) => platform()?.removeItem(key),
    available: () => platform() !== null,
    dispose: () => {},
  });
```

Source: docs/writing-an-adapter.md#rules.

### HIGH: Caching, deduplicating or coalescing writes in the adapter

The core already keeps one write in flight with a latest-wins pending slot per key. An adapter that batches, debounces or skips "unchanged" writes reorders them under the core, resolves `flush()` before data is durable, or drops a write that was meant to overwrite another client's value. Forward each operation as it comes. Source: docs/writing-an-adapter.md#rules.

### HIGH: Closing what the application owns in `dispose()`

`dispose: () => client.quit()` on a Redis client, or closing a database the application handed over, breaks every other user of that client when one store is disposed (tests, hot module replacement, a per-request store). Release only listeners and connections the adapter itself created. Source: docs/writing-an-adapter.md#rules.

### MEDIUM: Rewriting keys

Lowercasing, trimming or stripping the namespace from the key the core passed breaks `keys()` enumeration in migrations and observed changes, which match physical keys exactly. Store keys unchanged, or encode reversibly and decode in `keys()` and `observe`. Source: docs/writing-an-adapter.md#rules.

### MEDIUM: Echoing the adapter's own writes later

The core drops an observed report that arrives while its own write to that key is in flight, which covers platforms that echo synchronously. A platform that delivers the echo after the write settled makes the core treat it as an outside change. Filter such echoes in the adapter, and never listen on a second channel object that hears your own posts. Source: docs/writing-an-adapter.md#what-self-suppression-means.

### MEDIUM: Answering `null` for an absent key from a structured `get`

`undefined` means absent and nothing else; `null` is an ordinary stored value. A structured `get` returning `null` for a missing row turns every absent key into a stored `null` that skips the fallback. (Text mappings may return `null` from `read`; the generator maps it to absent.) Source: src/types/StorageAdapterShape.ts.

## Completion

- `testStorageAdapter` passes for the adapter, including its `keys` and `observe` blocks when it has them.
- A store with the adapter followed by `memory()` constructs on a server and with the platform blocked.
- A rejected backend write shows as `{ state: "error", error: { phase: "write" } }` on the value and makes `flush()` reject.
- Disposing the store leaves the application's client open and usable.
