---
name: solid-values
description: "Use when reading or writing Silo values in SolidJS components
  (@priemskiyyy/silo-solid): SiloProvider with an optional scope, useValue
  returning an accessor and a setter with updaters, keys and handles from
  getters, onChange, useValueStatus and useSiloStatus accessors, useSilo and
  useScope as accessors, typing through the Register interface, reading
  accessors inside tracking scopes, primitives outside a reactive owner,
  server rendering and hydration. Not for the store's own lifecycle
  (silo-store) or scopes and sign-out (scope-values)."
metadata:
  purpose: "Teach Solid code to read Silo values through useValue accessors inside tracking scopes instead of copying them into signals or reading them once, to create primitives under a reactive owner, to pass reactive keys as getters, and to keep the store's construction and disposal outside components."
  type: framework
  library: "@priemskiyyy/silo-solid"
  library_version: "0.1.0"
  framework: solid
sources:
  - src/context/SiloProvider.ts
  - src/primitives/useValue.ts
  - src/primitives/useValueStatus.ts
  - src/primitives/useSilo.ts
  - src/primitives/internal/useObservableValue.ts
  - src/types/Register.ts
  - priemskiyyy/silo:docs/solid.md
  - priemskiyyy/silo:docs/server-rendering.md
requires:
  - "@priemskiyyy/silo#silo-store"
---

# Silo in Solid

This skill builds on `@priemskiyyy/silo#silo-store`: the primitives subscribe to the same handles. Requires Solid 1.9 or later in the 1.x line.

`useValue` returns an accessor over a Silo value and a setter that writes to the store. Components run once; the accessor is what re-runs JSX expressions, memos and effects when the value changes, including from another tab. Projects set `"jsxImportSource": "solid-js"` in `tsconfig.json`; the examples below repeat it as a pragma so each one stands alone.

## Setup

```ts
// src/silo.ts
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
        count: value({ schema: z.number().int(), fallback: 0 }),
        entries: value({ schema: z.array(z.string()), fallback: [] }),
      },
    },
  },
});

declare module "@priemskiyyy/silo-solid" {
  interface Register {
    silo: typeof silo;
  }
}
```

```tsx
/** @jsxImportSource solid-js */
import { SiloProvider } from "@priemskiyyy/silo-solid";
import type { ParentProps } from "solid-js";
import { silo } from "src/silo";

export const Providers = (props: ParentProps) => (
  <SiloProvider silo={silo}>{props.children}</SiloProvider>
);
```

The `Register` augmentation types every key and value. The provider follows its `silo` and `scope` props and never disposes the store.

| Primitive                       | Returns                                                        |
| ------------------------------- | -------------------------------------------------------------- |
| `useValue(key \| handle)`       | `[Accessor<T>, setter]`; the setter returns the value it wrote |
| `useValueStatus(key \| handle)` | `Accessor<ValueStatus>`                                        |
| `useSiloStatus()`               | `Accessor<SiloStatus>` (migrations)                            |
| `useScope()`                    | `Accessor` of the provider's scope                             |
| `useSilo()`                     | `Accessor` of the store                                        |
| `useNativeStorage()`            | `Accessor` of `silo.native`                                    |

## Core Patterns

### Read in tracking scopes, write with the setter

```tsx
/** @jsxImportSource solid-js */
import { useValue, useValueStatus } from "@priemskiyyy/silo-solid";
import { For, Show } from "solid-js";

export const Journal = () => {
  const [theme, setTheme] = useValue("theme");
  const [entries, setEntries] = useValue("entries");
  const status = useValueStatus("entries");
  const label = () => (theme() === "dark" ? "Light mode" : "Dark mode");

  return (
    <section>
      <button
        onClick={() =>
          setTheme((previous) => (previous === "dark" ? "light" : "dark"))
        }
      >
        {label()}
      </button>
      <button
        onClick={() => setEntries((previous) => [...previous, "New entry"])}
      >
        Add
      </button>
      <Show when={status().state !== "hydrating"} fallback={<p>Loading</p>}>
        <ul>
          <For each={entries()}>{(entry) => <li>{entry}</li>}</For>
        </ul>
      </Show>
    </section>
  );
};
```

Call accessors inside JSX, a derived function, `createMemo` or `createEffect`; that is what tracks them. The setter accepts a value or an updater, runs updaters against the latest store snapshot without tracking, and returns the value it wrote, so consecutive updates compose. Return a new array or object from updaters; snapshots are the stored references. `undefined` removes a key without a fallback. A refused write shows on `useValueStatus`, never as a throw.

### Render a value, react to its changes, or both

```tsx
/** @jsxImportSource solid-js */
import { useValue, useValueStatus } from "@priemskiyyy/silo-solid";
import { Show } from "solid-js";

type JournalStatusProps = { onSaveFailed: (cause: unknown) => void };

export const JournalStatus = (props: JournalStatusProps) => {
  const [entries] = useValue("entries");
  const status = useValueStatus("entries", (next) => {
    if (next.state === "error" && next.error.phase === "write") {
      props.onSaveFailed(next.error.cause);
    }
  });

  return (
    <p>
      {entries().length} entries
      <Show when={status().state === "error"}> (not saved)</Show>
    </p>
  );
};
```

`useValue`, `useValueStatus` and `useSiloStatus` each take an optional last argument, `onChange`, so every one of them has two forms: `const status = useValueStatus("entries")` reads, `useValueStatus("entries", (status) => notify(status))` reacts, and keeping the accessor of the second form does both.

`onChange` subscribes once the component has rendered and runs for each later change, local or from another tab, never for the current value and never during server rendering. It runs outside any tracking scope, so the accessors it reads create no dependencies, and it reads the current `props`. It may return a promise; a throw or a rejection is reported as an uncaught error in a microtask and other listeners still run. The accessor keeps updating. When a getter key or handle changes, the callback moves to the new value without firing for its current one. A reaction that belongs to the whole application (applying the theme to the document, logging) subscribes once to the handle outside components instead (silo-store).

### Follow props with getters

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";
import { silo } from "src/silo";

type WorkspaceThemeProps = { workspaceId: string };

export const WorkspaceTheme = (props: WorkspaceThemeProps) => {
  const [theme, setTheme] = useValue(() =>
    silo
      .scope(`workspaces:${encodeURIComponent(props.workspaceId)}`)
      .value("theme"),
  );

  return <button onClick={() => setTheme("dark")}>{theme()}</button>;
};
```

Keys and handles accept a getter, which tracks props and moves the subscription and the setter to the new value. Handles ignore the provider's scope and need neither a provider nor `Register`. The binding unsubscribes when the handle changes or the owner is disposed; releasing the scope is the application's job (scope-values).

### Reach the store and scope by calling the accessor

```tsx
/** @jsxImportSource solid-js */
import { useScope, useSilo } from "@priemskiyyy/silo-solid";

export const AccountActions = () => {
  const silo = useSilo();
  const scope = useScope();

  return (
    <>
      <button
        onClick={() =>
          silo()
            .flush()
            .catch(() => {})
        }
      >
        Save
      </button>
      <button
        onClick={() =>
          scope()
            .clear()
            .catch(() => {})
        }
      >
        Reset
      </button>
    </>
  );
};
```

`useSilo()` and `useScope()` return accessors that follow the provider's props: `useSilo()().flush()`, not `useSilo().flush()`. The handlers drop the rejections because a failed write or removal is already reported as a `write` error on each value's status.

## Common Mistakes

### HIGH: Reading an accessor once in the component body

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";

export const ThemeLabel = () => {
  const [theme] = useValue("theme");
  const current = theme();

  return <span>{current === "dark" ? "Dark" : "Light"}</span>;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";

export const ThemeLabel = () => {
  const [theme] = useValue("theme");

  return <span>{theme() === "dark" ? "Dark" : "Light"}</span>;
};
```

A Solid component body runs once. `theme()` read there captures the first snapshot, which on an asynchronous storage is the fallback, and never updates after hydration or another tab's write. Source: src/primitives/internal/useObservableValue.ts.

### HIGH: Watching the accessor with `createEffect`

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useValueStatus } from "@priemskiyyy/silo-solid";
import { createEffect, Show } from "solid-js";

type JournalStatusProps = { onSaveFailed: (cause: unknown) => void };

export const JournalStatus = (props: JournalStatusProps) => {
  const status = useValueStatus("entries");

  createEffect(() => {
    const current = status();

    if (current.state === "error" && current.error.phase === "write") {
      props.onSaveFailed(current.error.cause);
    }
  });

  return (
    <Show when={status().state === "error"}>
      <p>Not saved</p>
    </Show>
  );
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useValueStatus } from "@priemskiyyy/silo-solid";
import { Show } from "solid-js";

type JournalStatusProps = { onSaveFailed: (cause: unknown) => void };

export const JournalStatus = (props: JournalStatusProps) => {
  const status = useValueStatus("entries", (next) => {
    if (next.state === "error" && next.error.phase === "write") {
      props.onSaveFailed(next.error.cause);
    }
  });

  return (
    <Show when={status().state === "error"}>
      <p>Not saved</p>
    </Show>
  );
};
```

The effect runs once on mount, so it fires for an error that was already there; it re-runs whenever anything else it reads changes, including `props.onSaveFailed`; and changes batched into one run lose the statuses in between. The callback form runs once per change from the store's own subscription and tracks nothing. Source: docs/solid.md#shared-api.

### HIGH: Copying a value into a signal

Wrong: `const [theme, setTheme] = createSignal(silo.value("theme").get())` with an effect that writes it back. The signal never hears another tab, another component or hydration, and the effect writes the stale copy over the stored value. Use `useValue("theme")`. Source: docs/solid.md#read-and-write.

### HIGH: Primitives outside a reactive owner

Calling `useValue("theme")` in an event handler, a `setTimeout` or module code has no owner: `useContext` finds no provider (`Silo primitives must be used within a SiloProvider.` even when one is mounted), and the subscription effect is never disposed. Create primitives in the component body or in functions it calls, and use the accessor in handlers. Source: src/primitives/useValue.ts.

### HIGH: Storage-dependent markup in server-rendered HTML

The server store renders fallbacks, and a synchronous browser adapter can already hold another value during hydration, so the hydrated DOM does not match. `useValueStatus` reflects the store's real status on the server and is not a hydration boundary. Render storage-dependent markup after mount (a signal set in `onMount`, or `clientOnly`), and create one store per request on the server. Source: docs/solid.md#server-rendering.

### MEDIUM: Treating `useSilo()` or `useScope()` as the store

`useSilo().flush()` fails to compile and throws at runtime: both return accessors. Call them: `useSilo()().flush()`. Source: src/primitives/useSilo.ts.

### MEDIUM: Storing a function through the setter

`setCallback(handler)` calls `handler` as an updater. Wrap it: `setCallback(() => handler)`. Source: docs/solid.md#read-and-write.

### MEDIUM: Constructing or disposing the store in a component

`new Silo()` in a component body builds a store per instance, and `onCleanup(() => silo.dispose())` disposes one other components still read. Construct it once in a module (or per request on a server) and dispose it where it was constructed. Source: docs/solid.md#shared-api.

## Completion

- Every accessor is called inside JSX, a derived function, a memo or an effect, never captured once in the component body.
- `grep` finds no `createSignal` seeded from a Silo value, and no `createEffect` that reacts to a Silo accessor; reactions use the primitive's `onChange`.
- Keys and handles that depend on props are passed as getters.
- A server-rendered page hydrates without mismatches when the browser holds a stored value.
