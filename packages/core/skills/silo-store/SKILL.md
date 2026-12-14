---
name: silo-store
description:
  "Use when reading, writing or observing Silo values (@priemskiyyy/silo)
  outside a framework hook, or deciding who creates and disposes the store:
  silo.value(key) handles with get, subscribe, set, remove, fallback and
  status, waiting with hydrated(), flush() and reload(), silo.status and
  ready() during migrations, write and hydrate errors, stored values that must
  not be mutated, synchronous versus asynchronous first reads, one store per
  application or per server request, and dispose(). Not for per-user scopes
  and sign-out (scope-values) or component hooks (react-values, vue-values,
  solid-values, svelte-values)."
metadata:
  purpose: "Teach the lifecycle of one Silo store and its value handles: code outside components observes values through subscriptions instead of copies or polling, writes are optimistic and confirmed through flush and status, reads before hydration are not trusted, and only the code that constructs the store disposes it."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
sources:
  - src/utils/Silo.ts
  - src/types/SiloValue.ts
  - src/types/ObservableValue.ts
  - src/utils/internal/values/SiloValues.ts
  - src/utils/internal/values/ValueRecord.ts
  - priemskiyyy/silo:docs/silo.md
  - priemskiyyy/silo:docs/reactive-values.md
  - priemskiyyy/silo:docs/hydration-and-flush.md
  - priemskiyyy/silo:docs/errors-and-recovery.md
  - priemskiyyy/silo:docs/server-rendering.md
requires:
  - declare-values
---

# The Silo store and value handles

Read declare-values first: the store is built from those declarations.

A `Silo` owns the chosen adapters, one cached record per stored key, the write queues and the migrations. `silo.value(key)` returns that key's handle: an observable snapshot plus writes and barriers. Code observes handles; only the code that constructs the store disposes it.

## Setup

```ts
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { localStorage } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorage(), memory()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
        draft: value({ schema: z.string(), fallback: "" }),
        user: value({ schema: z.object({ id: z.string(), name: z.string() }) }),
      },
    },
    journal: {
      adapters: [indexedDb({ name: "acme" }), memory()],
      schema: { entries: value({ schema: z.array(z.string()), fallback: [] }) },
    },
  },
});
```

Create the store once, at module scope, in a browser or mobile application; on a server, create one per request (see Common Mistakes). Construction picks one adapter per storage and starts migrations; it reads no values. Default-storage keys are addressed bare (`silo.value("theme")`), every other storage as `storage.key` (`silo.value("journal.entries")`).

| Member       | Does                                                                                           | Reads storage |
| ------------ | ---------------------------------------------------------------------------------------------- | ------------- |
| `get()`      | The current snapshot, synchronously, on every adapter. The stored reference, not a copy.       | no            |
| `subscribe`  | Calls a listener on each later change. Never calls it initially. Returns the unsubscribe.      | no            |
| `set(value)` | Commits the snapshot now and queues the write. Adapter failures go to `status`, never thrown.  | no            |
| `remove()`   | Back to the fallback, deletion queued. `set(undefined)` does the same.                         | no            |
| `fallback`   | What `get()` reads while nothing is stored.                                                    | no            |
| `status`     | `ObservableValue<ValueStatus>`: `hydrating`, `ready`, or `error` with `phase` and `cause`.     | no            |
| `hydrated()` | Resolves when the first read completed, including a failed one.                                | no            |
| `flush()`    | Resolves when every write accepted before the call reached the adapter; rejects if one failed. | no            |
| `reload()`   | Reads storage again after pending writes; rejects on failure.                                  | yes           |

`silo.value(key)` itself starts the read. Handles are memoized per physical key until their scope is released or the store is disposed, so calling `silo.value("theme")` in ten modules returns one object with one read and one set of subscribers. `silo.status`, `silo.flush()` and `silo.diagnostics` read nothing.

## Core Patterns

### Observe a value with a subscription

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");

const applyTheme = () => {
  document.documentElement.dataset["theme"] = theme.get();
};

applyTheme();
export const stopTheme = theme.subscribe(applyTheme);
```

Listeners take no arguments: read `get()` inside, so a listener never sees a stale snapshot. Read once before subscribing when the current value matters. The listener runs for local writes, hydration landing, expiry and changes another tab or device made, if the adapter observes them. A listener that throws is reported in a microtask and the others still run. Whoever subscribes outside a component keeps the unsubscribe and calls it. In components, use the framework binding; it subscribes for you, and its `onChange` callback is how a component acts on a change, never an effect that watches the hook's value.

### Read at the moment of the decision

```ts
import { silo } from "src/silo";

export const authorizationHeader = () => {
  const user = silo.value("user").get();

  return user === undefined ? {} : { "x-user": user.id };
};
```

`get()` in a handler, a router guard or an API client always returns the current snapshot. Code that renders or caches derived state must subscribe, because nothing re-runs it when the value changes.

### Replace values, never mutate them

```ts
import { silo } from "src/silo";

export const rename = (name: string) => {
  const user = silo.value("user");
  const current = user.get();

  if (current === undefined) {
    return;
  }

  user.set({ ...current, name });
};

export const addEntry = (entry: string) => {
  const entries = silo.value("journal.entries");

  entries.set([...entries.get(), entry]);
};
```

`get()` returns the stored reference and `set(next)` stores `next` by reference. Snapshots are compared with `Object.is`, so only a new reference notifies. Reading the latest snapshot and writing a new one composes when called several times in a row.

### Confirm a save with `flush()`

```ts
import { silo } from "src/silo";

export const saveDraft = async (text: string) => {
  const draft = silo.value("draft");

  draft.set(text);

  try {
    await draft.flush();
    return { saved: true } as const;
  } catch (cause) {
    return { saved: false, cause } as const;
  }
};

export const retryDraft = async () => {
  const draft = silo.value("draft");

  draft.set(draft.get());
  await draft.flush();
};
```

`set()` updates the snapshot and returns without reporting the outcome: on a synchronous storage the adapter wrote inside the call, on an asynchronous one the write is still pending. Await `flush()` before telling the user something was saved, before navigating away from an editor on an asynchronous storage, in tests, and before `dispose()`. On a synchronous storage it is already resolved, so it costs nothing in portable code. A failed write keeps the value on screen, reports `{ phase: "write" }` and makes every later `flush()` reject with the same error until a newer write is accepted. Nothing retries on its own: retry with `set()`. Writes coalesce: while one is in flight, later `set()` calls replace the queued value, and `flush()` waits for the newest. `await silo.flush()` covers every value the store touched.

### Wait for the first read before read-modify-write

```ts
import { silo } from "src/silo";

export const appendEntry = async (entry: string) => {
  const entries = silo.value("journal.entries");

  await entries.hydrated();

  if (entries.status.get().state === "error") {
    throw new Error("Entries could not be loaded");
  }

  entries.set([...entries.get(), entry]);
};
```

On an asynchronous storage the first `get()` is the fallback, and a write issued before the read lands supersedes it: the stored list would be replaced by `[entry]`. `hydrated()` resolves when the first read completed, including when it failed, so check `status` for the outcome. It rejects only when disposal or a scope release cancels the read. On a synchronous storage the read already happened inside `silo.value(key)` and the promise is already settled.

### Watch status for failures

```ts
import { silo } from "src/silo";

const draft = silo.value("draft");

export const stopDraftStatus = draft.status.subscribe(() => {
  const status = draft.status.get();

  if (status.state !== "error") {
    return;
  }

  console.warn(`draft ${status.error.phase} failed`, status.error.cause);
});
```

`hydrate`: the stored raw could not be read or decoded; the snapshot is the fallback and the raw data is untouched. `read`: a reload or an observed change failed; the current value is kept. `write`: the adapter refused the write; the snapshot keeps what was set. A newer accepted write or a later successful read clears the error. Read [errors and recovery](references/errors.md) before writing retry logic or a repair path.

### Reload when the backend changed behind the store

```ts
import { silo } from "src/silo";

export const refreshUser = async () => {
  const user = silo.value("user");

  await user.reload();

  return user.get();
};
```

Adapters without `observe` (`memory`, `cookie`, `http`, `asyncStorage`, `redis` and others; see configure-storages) never tell the store about writes made elsewhere. `reload()` reads again after pending writes, keeps the current value if the read fails (status `read`), and rejects with the failure. A newer local write or observed change supersedes it.

### Gate on migrations with `silo.status`

```ts
import { silo } from "src/silo";

export const start = async () => {
  await silo.ready();

  return silo.value("theme").get();
};

export const stopStoreStatus = silo.status.subscribe(() => {
  const status = silo.status.get();

  if (status.state === "error") {
    console.error("Stored data needs repair", status.error.cause);
  }
});
```

`silo.status` is `migrating`, `ready`, or `error` with `phase: "migrate"`. While it is `migrating`, every read and write waits. After a failure every write is refused, so a value set anyway keeps the edit with a `write` error, and the values not written read their fallback with a `hydrate` error. When every storage is synchronous, migrations finish inside the constructor and `ready()` is already settled. The write-migrations skill covers the steps.

### Dispose where the store was created

```ts
import { silo } from "src/silo";

export const shutDown = async () => {
  await silo.flush();
  silo.dispose();
};
```

`dispose()` is synchronous, returns nothing and is idempotent. It stops notifications and observation, discards queued writes (an operation already sent to the adapter may still finish), rejects outstanding `hydrated()`, `flush()` and `ready()` promises, and disposes the chosen adapters. Afterwards `set()` on an old handle does nothing and `silo.value(key)` throws `This Silo was disposed.` Dispose in tests, on hot module replacement and at the end of a server request. Framework providers and components never dispose it.

## Common Mistakes

### CRITICAL: One store shared by server requests

A module-level store used while rendering on a server holds every request's writes in one set of records, so one user's values can render for another. Browser adapters are unavailable there, so such a store runs on `memory()`, or throws from the constructor when its list has no other candidate. Create a store per request from a factory and dispose it when the response finishes. Read [server rendering](references/server-rendering.md) before rendering Silo values on a server. Source: docs/server-rendering.md.

### CRITICAL: Read-modify-write before hydration on an asynchronous storage

Wrong:

```ts
import { silo } from "src/silo";

export const appendEntry = (entry: string) => {
  const entries = silo.value("journal.entries");

  entries.set([...entries.get(), entry]);
};
```

Correct: `await entries.hydrated()` and check `status` first, as in the pattern above. Right after `silo.value(key)` on IndexedDB, AsyncStorage or any async adapter, `get()` is the fallback `[]`, and the write supersedes the pending read: every stored entry is replaced by one. Source: docs/hydration-and-flush.md#hydrated.

### HIGH: Copying `get()` into a variable or polling it

Wrong:

```ts
import { silo } from "src/silo";

let theme = silo.value("theme").get();

setInterval(() => {
  theme = silo.value("theme").get();
}, 1_000);

export const currentTheme = () => theme;
```

Correct:

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");

export const currentTheme = () => theme.get();

export const stopTheme = theme.subscribe(() => {
  document.documentElement.dataset["theme"] = theme.get();
});
```

A copy is stale the moment hydration lands, another tab writes or the value expires; polling misses changes between ticks and never stops. Hold the handle and call `get()` when needed, or subscribe. Source: docs/reactive-values.md.

### HIGH: Expecting `subscribe` to replay or pass the value

`subscribe(listener)` does not call the listener on subscription, and the listener receives no argument. `theme.subscribe((next) => apply(next))` does not compile; code that only initializes inside the listener stays empty until the first change. Read `get()`, then subscribe. Source: src/types/ObservableValue.ts.

### HIGH: Mutating a stored value

Wrong:

```ts
import { silo } from "src/silo";

const entries = silo.value("journal.entries");

entries.get().push("new entry");
entries.set(entries.get());
```

Correct: `entries.set([...entries.get(), "new entry"])`. The mutation changes the shared snapshot for every reader, notifies nobody, and setting the same reference again is deduplicated, so subscribers and framework hooks never re-render. The same applies to an object passed to `set()` and mutated later, and to object fallbacks. Source: docs/reactive-values.md#stored-values-are-immutable.

### HIGH: Catching errors around `set()`

Wrong: `try { draft.set(text) } catch { showError() }`. An adapter that refuses the write (quota, blocked storage, a 5xx) never throws from `set()`; only the codec's `encode` does. Await `draft.flush()` in the `try`, or observe `status` for `{ state: "error", error: { phase: "write" } }`. Source: docs/errors-and-recovery.md.

### HIGH: Treating `hydrated()` as success

`await value.hydrated()` resolves after a failed read too: the adapter threw or the stored data failed the schema, and the value reads its fallback. Check `value.status.get()` before treating the fallback as "nothing stored". Source: docs/hydration-and-flush.md#hydrated.

### HIGH: Constructing the store more than once

A `new Silo(...)` inside a function called from several modules, or inside a component, creates stores whose records and write queues do not know about each other over the same keys, and none of them is disposed. Export one instance; pass a factory only where a store per request or per test is the point. Source: docs/silo.md#one-store-per-application.

### MEDIUM: Disposing without flushing

`dispose()` cannot wait. Writes queued behind the one in flight are discarded, and whether the in-flight write lands depends on the adapter, so on an asynchronous storage the last edit can be lost. `await silo.flush()` first. Source: docs/hydration-and-flush.md#before-disposing.

## Completion

- Every subscription created outside a component has an owner that calls its unsubscribe.
- Code that saves user data awaits `flush()` or observes `status` and tells the user when a write failed.
- Read-modify-write on an asynchronous storage awaits `hydrated()` and checks `status` first.
- The store is constructed once per application (or per request or test) and disposed only by that code.

## References

- Read [errors and recovery](references/errors.md) before mapping error phases, retrying reads or writes, or handling quota and blocked storage.
- Read [server rendering](references/server-rendering.md) before rendering Silo values on a server or hydrating them in the browser.
