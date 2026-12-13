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

### React to changes with `onChange`

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";

export const ThemeSync = () => {
  const [theme] = useValue("theme", (next) => {
    document.documentElement.dataset["theme"] = next;
  });

  return <span>{theme()}</span>;
};
```

`onChange` runs after each later change, local or from another tab, never for the current value.

### Follow props with getters

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";
import { silo } from "src/silo";

export const WorkspaceTheme = (props: { workspaceId: string }) => {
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
      <button onClick={() => silo().flush()}>Save</button>
      <button onClick={() => scope().clear()}>Reset</button>
    </>
  );
};
```

`useSilo()` and `useScope()` return accessors that follow the provider's props: `useSilo()().flush()`, not `useSilo().flush()`.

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
- `grep` finds no `createSignal` seeded from a Silo value.
- Keys and handles that depend on props are passed as getters.
- A server-rendered page hydrates without mismatches when the browser holds a stored value.
