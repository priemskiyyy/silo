---
name: silo-store
description: "Use when reading, writing or watching Silo values outside a component with @priemskiyyy/silo: reacting to a change from plain code, confirming that a save reached storage, waiting for the first read before updating a list, showing read and write failures, reloading data changed elsewhere, waiting for migrations, and deciding who creates and disposes the store. Not for per-user scopes and sign-out (scope-values) or component hooks (react-values, vue-values, solid-values, svelte-values)."
metadata:
  purpose: "Teach the lifecycle of one Silo store and its value handles: code outside components observes values through subscriptions instead of copies or polling, writes are optimistic and confirmed through flush and status, reads before hydration are not trusted, and only the code that constructs the store disposes it."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.3"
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

## Rules

- Create the store once at module scope in a browser or mobile application, and one per request on a server (see Common Mistakes: One store shared by server requests).
- Hold the value handle and call `get()` when the decision happens, never a copy of the value (see Read at the moment of the decision).
- Act on a change with `subscribe`, and read `get()` once first when the current value matters (see Act on a change with a subscription).
- Await `hydrated()` and check `status` for a `hydrate` error before a read-modify-write on an asynchronous storage (see Common Mistakes: Read-modify-write before hydration on an asynchronous storage).
- Await `flush()` before telling the user something was saved (see Confirm a save with `flush()`).
- Write a new reference for every change, never a mutated snapshot (see Common Mistakes: Mutating a stored value).
- Dispose only where the store was created, after `flush()` (see Dispose where the store was created).

A `Silo` owns the chosen adapters, one cached record per stored key, the write queues and the migrations. `silo.value(key)` returns that key's value handle: an observable snapshot plus writes and barriers. Code observes handles. Only the code that constructs the store disposes it.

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

- Construction picks one adapter per storage and starts migrations. It reads no values.
- Keys of the default storage are addressed bare, as in `silo.value("theme")`. Keys of every other storage are addressed as `storage.key`, as in `silo.value("journal.entries")`.

| Member       | What it does                                                                                                                                                                                                                | Reads storage |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `get()`      | Returns the current snapshot synchronously, on every adapter. It is the stored reference, not a copy.                                                                                                                       | No            |
| `subscribe`  | Calls a listener on each later change, never initially, and returns the unsubscribe.                                                                                                                                        | No            |
| `set(value)` | Commits the snapshot now and queues the write. Adapter failures go to the status, never thrown.                                                                                                                             | No            |
| `remove()`   | Returns to the fallback and queues the deletion. `set(undefined)` does the same.                                                                                                                                            | No            |
| `fallback`   | What `get()` reads while nothing is stored.                                                                                                                                                                                 | No            |
| `status`     | The value's status, an `ObservableValue<ValueStatus>`: hydrating, ready, or error with a phase and a cause.                                                                                                                 | No            |
| `hydrated()` | Resolves when the first read completed, including a failed one. Rejects only when disposal or a scope release cancels the read. Already settled on a synchronous storage, where the read happened inside `silo.value(key)`. | No            |
| `flush()`    | Resolves when every write accepted before the call reached the adapter, and rejects if one failed.                                                                                                                          | No            |
| `reload()`   | Reads storage again after pending writes, and rejects on failure.                                                                                                                                                           | Yes           |

`silo.value(key)` itself starts the read. Handles are memoized per physical key until their scope is released or the store is disposed. Calling `silo.value("theme")` in ten modules returns one object, with one read and one set of subscribers. `silo.status`, `silo.flush()` and `silo.diagnostics` read nothing.

## Core Patterns

### Act on a change with a subscription

Use this when plain code outside a component reacts to a value, such as applying the theme to the document.

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");

const applyTheme = () => {
  document.documentElement.dataset["theme"] = theme.get();
};

applyTheme();
export const stopTheme = theme.subscribe(applyTheme);
```

- Listeners take no arguments. Read `get()` inside, so a listener never sees a stale snapshot, and read once before subscribing when the current value matters.
- The listener runs for local writes, for hydration landing, on expiry, and for changes another tab or device made when the adapter observes them. A listener that throws is reported in a microtask, and the other listeners still run.
- Whoever subscribes outside a component keeps the unsubscribe and calls it.
- In a component, use the framework binding: it subscribes for you. Its `onChange` callback is how a component acts on a change, never an effect that watches the hook's value.

### Read at the moment of the decision

Use this when a handler, a router guard or an API client needs the current value once.

```ts
import { silo } from "src/silo";

export const authorizationHeader = () => {
  const user = silo.value("user").get();

  return user === undefined ? {} : { "x-user": user.id };
};
```

- `get()` always returns the current snapshot. Code that renders or caches derived state must subscribe instead, because nothing re-runs it when the value changes.

### Confirm a save with `flush()`

Use this when the user must learn whether a save reached storage.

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

- `set()` updates the snapshot and returns without reporting the outcome. A synchronous storage wrote inside the call; on an asynchronous one the write is still pending.
- Await `flush()` before telling the user something was saved, before leaving an editor on an asynchronous storage, in tests, and before `dispose()`. On a synchronous storage it is already resolved, so it costs nothing in portable code.
- A failed write keeps the value on screen and reports `{ phase: "write" }`. Every later `flush()` rejects with the same error until a newer write is accepted. Nothing retries on its own: retry with `set()`, as `retryDraft` does.
- Writes coalesce: while one is in flight, later `set()` calls replace the queued value, and `flush()` waits for the newest. `await silo.flush()` covers every value the store touched.

### Show read and write failures from `status`

Use this when the UI or a log must know that a value could not be read or saved.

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

- The error's `phase` names what failed: `hydrate` for the first read, `read` for a reload or an observed change, and `write` for a refused write.
- After a `hydrate` error the snapshot is the fallback and the stored raw data is untouched. After a `read` error the current value stays. After a `write` error the snapshot keeps what was set.
- A newer accepted write clears the error, and a later successful read clears a `hydrate` or `read` error.
- A `write` error and the value beside it stay until the application calls `set()` or `remove()`. A change from another tab is dropped for that key until then.
- Read [errors and recovery](references/errors.md) before writing retry logic or a repair path.

### Dispose where the store was created

Use this in tests, on hot module replacement and at the end of a server request.

```ts
import { silo } from "src/silo";

export const shutDown = async () => {
  await silo.flush();
  silo.dispose();
};
```

- `dispose()` is synchronous, returns nothing and is idempotent. It stops notifications and observation, and discards queued writes; an operation already sent to the adapter may still finish. It rejects outstanding promises from `hydrated()`, `flush()` and `ready()`, and disposes the chosen adapters.
- Afterwards `set()` on an old handle does nothing, and `silo.value(key)` throws `This Silo was disposed.`
- Framework providers and components never dispose the store.

## Common Mistakes

### CRITICAL: One store shared by server requests

Wrong:

```ts
import { silo } from "src/silo";

export const renderPage = () =>
  `<html data-theme="${silo.value("theme").get()}"></html>`;
```

Correct:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

const createSilo = () =>
  new Silo({
    storages: {
      default: {
        adapters: [localStorage(), memory()],
        schema: {
          theme: value({
            schema: z.enum(["light", "dark"]),
            fallback: "light",
          }),
        },
      },
    },
  });

export const renderPage = () => {
  const silo = createSilo();

  try {
    return `<html data-theme="${silo.value("theme").get()}"></html>`;
  } finally {
    silo.dispose();
  }
};
```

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

Correct:

```ts
import { silo } from "src/silo";

export const appendEntry = async (entry: string) => {
  const entries = silo.value("journal.entries");

  await entries.hydrated();

  const status = entries.status.get();

  if (status.state === "error" && status.error.phase === "hydrate") {
    throw new Error("Entries could not be loaded");
  }

  entries.set([...entries.get(), entry]);
};
```

Right after `silo.value(key)` on IndexedDB, AsyncStorage or any asynchronous adapter, `get()` is the fallback `[]`, and a write issued before the read lands supersedes it: every stored entry is replaced by one. `hydrated()` also resolves after a failed read, so check `status` before writing. Only a `hydrate` error leaves the fallback in place of the stored list. After a `read` or `write` error the snapshot is a real value, and writing again is how a refused write is retried. Source: docs/hydration-and-flush.md#hydrated.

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

A copy is stale the moment hydration lands, another tab writes or the value expires. Polling misses changes between ticks and never stops. Source: docs/reactive-values.md.

### HIGH: Expecting `subscribe` to replay or pass the value

Wrong:

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");

export const stopTheme = theme.subscribe(() => {
  document.documentElement.dataset["theme"] = theme.get();
});
```

Correct: read once, then subscribe, as in Act on a change with a subscription.

```ts
import { silo } from "src/silo";

const theme = silo.value("theme");
const applyTheme = () => {
  document.documentElement.dataset["theme"] = theme.get();
};

applyTheme();
export const stopTheme = theme.subscribe(applyTheme);
```

`subscribe(listener)` does not call the listener on subscription, so code that only initializes inside it stays empty until the first change. The listener receives no argument either: `theme.subscribe((next) => apply(next))` does not compile. Source: src/types/ObservableValue.ts.

### HIGH: Mutating a stored value

Wrong:

```ts
import { silo } from "src/silo";

export const renameUser = (name: string) => {
  const user = silo.value("user");
  const current = user.get();

  if (current === undefined) {
    return;
  }

  current.name = name;
  user.set(current);
};
```

Correct:

```ts
import { silo } from "src/silo";

export const renameUser = (name: string) => {
  const user = silo.value("user");
  const current = user.get();

  if (current === undefined) {
    return;
  }

  user.set({ ...current, name });
};
```

`get()` returns the stored reference, and `set(next)` stores `next` by reference. The mutation changes the shared snapshot for every reader and notifies nobody. Snapshots are compared with `Object.is`, so setting the same reference again is deduplicated, and subscribers and framework hooks never re-render. The same applies to an object passed to `set()` and mutated later, and to object fallbacks. Reading the latest snapshot and writing a new one composes when it runs several times in a row. Source: docs/reactive-values.md#stored-values-are-immutable.

### HIGH: Catching errors around `set()`

Wrong:

```ts
import { silo } from "src/silo";

export const saveDraft = (text: string) => {
  try {
    silo.value("draft").set(text);
  } catch {
    console.error("The draft was not saved");
  }
};
```

Correct:

```ts
import { silo } from "src/silo";

export const saveDraft = async (text: string) => {
  const draft = silo.value("draft");

  draft.set(text);
  await draft.flush();
};
```

An adapter that refuses the write (quota, blocked storage, a 5xx) never throws from `set()`; only the codec's `encode` does. Await `flush()`, which rejects with the write error, or observe `status` for `{ state: "error", error: { phase: "write" } }`. Source: docs/errors-and-recovery.md.

### HIGH: Treating `hydrated()` as success

Wrong:

```ts
import { silo } from "src/silo";

export const isFirstVisit = async () => {
  await silo.value("user").hydrated();
  return silo.value("user").get() === undefined;
};
```

Correct:

```ts
import { silo } from "src/silo";

export const isFirstVisit = async () => {
  const user = silo.value("user");

  await user.hydrated();

  const status = user.status.get();

  if (status.state === "error" && status.error.phase === "hydrate") {
    throw new Error("The stored user could not be read");
  }

  return user.get() === undefined;
};
```

`hydrated()` resolves after a failed read too: the adapter threw or the stored data failed the schema, and the value reads its fallback. Check for a `hydrate` error before treating the fallback as "nothing stored". A `read` or `write` error keeps a real value, so it does not hide stored data. Source: docs/hydration-and-flush.md#hydrated.

### HIGH: Constructing the store more than once

Wrong:

```ts
import { Silo } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";

export const getSilo = () =>
  new Silo({ storages: { default: { adapters: [memory()], schema: {} } } });
```

Correct:

```ts
import { Silo } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";

export const silo = new Silo({
  storages: { default: { adapters: [memory()], schema: {} } },
});
```

A `new Silo(...)` inside a function called from several modules, or inside a component, creates stores whose records and write queues do not know about each other over the same keys, and none of them is disposed. Export one instance; pass a factory only where a store per request or per test is the point. Source: docs/silo.md#one-store-per-application.

### MEDIUM: Disposing without flushing

`dispose()` cannot wait. Writes queued behind the one in flight are discarded, and whether the in-flight write lands depends on the adapter, so on an asynchronous storage the last edit can be lost. Call `await silo.flush()` first. Source: docs/hydration-and-flush.md#before-disposing.

## Completion

- Every `subscribe(` call outside a component stores its unsubscribe in a variable that some teardown calls. If one does not, give the subscription an owner that calls the unsubscribe.
- Make a write fail (the test-silo skill's mock adapter refuses writes) and check that the code awaiting `flush()`, or watching `status`, tells the user. If nothing is shown, await `flush()` or observe `status` and report the failure.
- Every read-modify-write on an asynchronous storage awaits `hydrated()` and checks `status` for a `hydrate` error before `set()`. If one does not, add both before the write.
- `grep -rn "new Silo(" src` finds one construction per application, or one inside a factory used per request or per test, and a `dispose()` only in that code. If there are more, export the single instance.

## References

- Read [reloading and waiting for migrations](references/reload-and-migrations.md) when an adapter does not report writes made elsewhere, or when startup must wait for migrations or report a failed one.
- Read [errors and recovery](references/errors.md) before mapping error phases, retrying reads or writes, or handling quota and blocked storage.
- Read [server rendering](references/server-rendering.md) before rendering Silo values on a server or hydrating them in the browser.
