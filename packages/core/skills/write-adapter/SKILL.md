---
name: write-adapter
description: "Use when connecting @priemskiyyy/silo to a backend no shipped adapter covers: wrapping a string store such as a native key-value module, a KV service or a file, wrapping a structured backend, choosing synchronous or asynchronous mode, probing the platform, reporting changes made elsewhere, releasing resources on dispose, and proving the adapter with the shared conformance suite. Not for choosing among shipped adapters (configure-storages)."
metadata:
  purpose: "Teach how to map a storage backend onto the adapter contract and nothing more: pick the generator and the mode, report failures and outside changes faithfully, keep keys and values opaque, leave ordering, coalescing and decoding to the core, release only what the adapter opened, and prove it with the conformance suite."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.2"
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

## Rules

- Build the adapter with `createTextStorageAdapter` or `createStorageAdapter`, never as a hand-written object (see Setup).
- Declare `mode: "async"` whenever any operation returns a promise (see Common Mistakes: A mode that does not match every operation).
- Probe without opening anything, and resolve the platform inside the operations (see Probe cheaply, open lazily).
- Let backend failures throw, and forward every operation as it comes (see Common Mistakes: Swallowing write failures).
- Release only what the adapter opened (see Common Mistakes: Closing what the application owns in `dispose()`).
- Prove the adapter with `testStorageAdapter` (see Prove the contract with the conformance suite).

An adapter reads and writes adapter-level values at opaque physical keys, says whether its platform is present, and reports changes it did not make. The core owns everything else: key composition, codecs and schemas, snapshots, write ordering and coalescing, `flush()`, expiry and migrations.

## Setup

| Backend holds                                    | Generator                  | Format owned by                  |
| ------------------------------------------------ | -------------------------- | -------------------------------- |
| Strings: web storage, MMKV, a KV service, a file | `createTextStorageAdapter` | the adapter (`JSON` or `format`) |
| Structured values: IndexedDB, a `Map`, a table   | `createStorageAdapter`     | the backend                      |

- Read [structured backends](references/structured-backend.md) when the backend stores structured values, such as IndexedDB, a `Map` or a table.
- Both generators are exported from `@priemskiyyy/silo`. They return a `SyncStorageAdapter` or an `AsyncStorageAdapter` from the mapping's `mode`.
- Use them rather than writing the object by hand. They make `dispose()` idempotent, silence observers after disposal, and refuse operations after disposal with an error naming the adapter and key. They also keep absent `keys` and `observe` absent.
- Pick the mode from the slowest operation. `mode: "sync"` promises that every operation settles in the calling frame, and `"async"` promises that every operation returns a promise.
- A backend whose first read needs asynchronous setup, such as opening a database or loading a file, is asynchronous, even if later reads could come from a cache. One asynchronous candidate makes the whole storage asynchronous and moves its first frame to fallbacks, so never choose `async` for a backend that can answer synchronously.
- Most adapters declare no keyspace. `keyspace: { namespace: "hidden" }` tells the store to leave its namespace out of this adapter's keys when it wins its list, as `searchParams()` does for a query string the page owns. Leaving it out, or declaring `"visible"`, keeps the prefix, which is right for any medium other scripts share. A storage's own `namespace` overrides it.
- Keys are opaque either way. Store the key exactly as received. If the backend restricts characters, encode reversibly, and decode in `keys()` and in observed changes.
- A package mirrors the closest shipped adapter. `src/index.ts` exports the factory and its options type only, and `src/<name>.ts` holds one exported arrow function. The options with JSDoc live in `src/types/<Name>AdapterOptions.ts`, next to a conformance test.

## Core Patterns

### Wrap a string store with `createTextStorageAdapter`

Use this when the backend stores strings, such as a native key-value module, a KV service or a file.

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

- The text generator stringifies on `write`. A `stringify` that answers `undefined` becomes `remove`. It parses on `read`, and throws from `get` when text does not parse, so the core reports a `hydrate` error.
- `read` may answer `null` or `undefined` for an absent key.
- Observed text is decoded the same way. Text that does not decode is reported as `{ key, error }` instead of replacing the snapshot. The generator does not read the key again, so the mapping does it: `readChange` asks the backend, because a message can arrive after a newer write and its text is then too old. The backend read is guarded on its own, so an exception thrown by a consumer of `listener` is never reported as corrupt storage.
- Taking the store as an option and importing nothing from the platform package lets the module load anywhere.

### Probe cheaply, open lazily

Use this when the platform can be missing, blocked or replaced, as in a browser or on a server.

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

- `available()` is called once per candidate at construction. It must be synchronous, open nothing, and answer `false` instead of throwing: a blocked-storage getter throws, and a server has no `window`.
- Resolve the platform inside the operations, or in a getter for `native`, never at import or as the factory's first line. A candidate list ending in `memory()` can then fall back.
- `native` is identity-stable for the adapter's life, and `null` where the platform is absent. If the underlying object can be replaced or force-closed, expose a stable wrapper, as the IndexedDB adapter does.
- Every shipped adapter accepts `available?: () => boolean`, and every text adapter accepts `format?: TextFormat`. Keep those names.

### Prove the contract with the conformance suite

Use this for every adapter, next to its source.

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

- `testStorageAdapter` registers a `describe` block, and Vitest is its optional peer.
- It checks mode consistency, round trips of a value corpus, absent versus `null`, and refusal after disposal. When the adapter has them, it also checks `keys()` and `observe`. Pass `values` to add backend-specific entries to the corpus.
- `externalWrite` writes through the backend as another client would. Without it the observation block is skipped.
- Backend semantics need their own tests: quota, real cross-tab delivery and a cold factory.

## Common Mistakes

### CRITICAL: A mode that does not match every operation

Wrong:

```ts
import { createStorageAdapter } from "@priemskiyyy/silo";

type Client = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
};

export const remote = (client: Client) =>
  createStorageAdapter({
    mode: "sync",
    name: "remote",
    native: client,
    get: (key) => client.get(key),
    set: (key, value) => client.set(key, value),
    remove: (key) => client.del(key),
    available: () => true,
    dispose: () => {},
  });
```

Correct:

```ts
import { createStorageAdapter } from "@priemskiyyy/silo";

type Client = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
};

export const remote = (client: Client) =>
  createStorageAdapter({
    mode: "async",
    name: "remote",
    native: client,
    get: (key) => client.get(key),
    set: (key, value) => client.set(key, value),
    remove: (key) => client.del(key),
    available: () => true,
    dispose: () => {},
  });
```

The core takes the promise object as the raw value, and conformance fails with `a "sync" adapter must return a settled value from every operation, never a promise`. The same slip in the `read` of a `createTextStorageAdapter` mapping is quieter: a promise is not text, so every key reads as absent with a ready status. With `mode: "async"`, every operation returns a promise. Source: src/testing/testStorageAdapter.ts, src/generators/createTextStorageAdapter.ts.

### HIGH: Swallowing write failures

Wrong:

```ts
import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { NativeStore } from "src/nativeKeyValue";

export const nativeKeyValue = (storage: NativeStore) =>
  createTextStorageAdapter({
    mode: "sync",
    name: "native-key-value",
    native: storage,
    read: (key) => storage.getString(key),
    write: (key, text) => {
      try {
        storage.set(key, text);
      } catch {}
    },
    remove: (key) => storage.delete(key),
    available: () => true,
    dispose: () => {},
  });
```

Correct:

```ts
import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { NativeStore } from "src/nativeKeyValue";

export const nativeKeyValue = (storage: NativeStore) =>
  createTextStorageAdapter({
    mode: "sync",
    name: "native-key-value",
    native: storage,
    read: (key) => storage.getString(key),
    write: (key, text) => storage.set(key, text),
    remove: (key) => storage.delete(key),
    available: () => true,
    dispose: () => {},
  });
```

The core catches a thrown or rejected `set`, keeps the optimistic snapshot and reports the `write` phase, and `flush()` rejects. A swallowed failure makes a full disk look like a successful save. Source: docs/writing-an-adapter.md#rules.

### HIGH: Touching the platform at import or in the factory

Wrong:

```ts
const storage = globalThis.localStorage;

export const readText = (key: string) => storage.getItem(key);
```

Correct:

```ts
export const readPlatform = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};
```

Reading `localStorage` at module scope, or as the factory's first line, throws when site data is blocked. On a server it captures `undefined`, which every later operation trips over, so a list ending in `memory()` cannot fall back cleanly. Resolve the platform inside the operations, as in Probe cheaply, open lazily. Source: docs/writing-an-adapter.md#rules.

### HIGH: Caching, deduplicating or coalescing writes in the adapter

Wrong:

```ts
import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { NativeStore } from "src/nativeKeyValue";

export const nativeKeyValue = (storage: NativeStore) => {
  const lastWritten = new Map<string, string>();

  return createTextStorageAdapter({
    mode: "sync",
    name: "native-key-value",
    native: storage,
    read: (key) => storage.getString(key),
    write: (key, text) => {
      if (lastWritten.get(key) === text) {
        return;
      }

      lastWritten.set(key, text);
      storage.set(key, text);
    },
    remove: (key) => storage.delete(key),
    available: () => true,
    dispose: () => {},
  });
};
```

Correct:

```ts
import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { NativeStore } from "src/nativeKeyValue";

export const nativeKeyValue = (storage: NativeStore) =>
  createTextStorageAdapter({
    mode: "sync",
    name: "native-key-value",
    native: storage,
    read: (key) => storage.getString(key),
    write: (key, text) => storage.set(key, text),
    remove: (key) => storage.delete(key),
    available: () => true,
    dispose: () => {},
  });
```

The core already keeps one write in flight with a latest-wins pending slot per key. An adapter that batches, debounces or skips unchanged writes reorders them under the core, or resolves `flush()` before data is durable. It can also drop a write that was meant to overwrite another client's value. Source: docs/writing-an-adapter.md#rules.

### HIGH: Closing what the application owns in `dispose()`

Wrong:

```ts
import { createStorageAdapter } from "@priemskiyyy/silo";

type Client = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  quit(): Promise<void>;
};

export const remote = (client: Client) =>
  createStorageAdapter({
    mode: "async",
    name: "remote",
    native: client,
    get: (key) => client.get(key),
    set: (key, value) => client.set(key, value),
    remove: (key) => client.del(key),
    available: () => true,
    dispose: () => {
      client.quit();
    },
  });
```

Correct:

```ts
import { createStorageAdapter } from "@priemskiyyy/silo";

type Client = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  quit(): Promise<void>;
};

export const remote = (client: Client) =>
  createStorageAdapter({
    mode: "async",
    name: "remote",
    native: client,
    get: (key) => client.get(key),
    set: (key, value) => client.set(key, value),
    remove: (key) => client.del(key),
    available: () => true,
    dispose: () => {},
  });
```

Quitting a Redis client, or closing a database the application handed over, breaks every other user of that client when one store is disposed. Stores are disposed in tests, on hot module replacement and per request. Release only listeners and connections the adapter itself created, as `nativeKeyValue` stops its `observe` subscriptions in `dispose`. Source: docs/writing-an-adapter.md#rules.

### MEDIUM: Rewriting keys

Lowercasing, trimming or stripping the namespace from the key the core passed breaks `keys()` enumeration in migrations, and breaks observed changes, which match physical keys exactly. Store keys unchanged, or encode reversibly and decode in `keys()` and `observe`. Source: docs/writing-an-adapter.md#rules.

### MEDIUM: Echoing the adapter's own writes later

The core drops an observed report that arrives while its own write to that key is in flight, which covers platforms that echo synchronously. What comes inside the write call, or says what the write says, is taken for the echo; any other report makes the core read the key once more when the write is over. A platform that delivers the echo after the write settled makes the core treat it as an outside change. Filter such echoes in the adapter, and never listen on a second channel object that hears your own posts. Source: docs/writing-an-adapter.md#what-self-suppression-means.

### MEDIUM: Answering `null` for an absent key from a structured `get`

`undefined` means absent and nothing else, and `null` is an ordinary stored value. A structured `get` returning `null` for a missing row turns every absent key into a stored `null` that skips the fallback. Text mappings may return `null` from `read`, because the generator maps it to absent. Source: src/types/StorageAdapterShape.ts.

## Completion

- `testStorageAdapter` passes for the adapter, including its `keys` and `observe` blocks when it has them. If a block fails, fix the mapping it names, not the test.
- A store with the adapter followed by `memory()` constructs on a server and with the platform blocked. If construction throws, move platform access out of the factory and make `available()` answer `false`.
- A rejected backend write shows as `{ state: "error", error: { phase: "write" } }` on the value and makes `flush()` reject. If it does not, remove any `try` around the backend write.
- Disposing the store leaves the application's client open and usable. If it closes, release only what the adapter created.
