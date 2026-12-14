---
name: solid-values
description: "Use when reading or writing Silo values in SolidJS components with @priemskiyyy/silo-solid: reading a stored value through an accessor, writing it with updaters, reacting to its changes from a component, following props with getter keys, reaching the store and its scope, typing keys once, and server rendering. Not for the store's own lifecycle (silo-store) or scopes and sign-out (scope-values)."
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

## Rules

- Read a value through the `useValue(key)` accessor inside a tracking scope, such as JSX or a memo, and write it with the setter. Never copy it into a signal (see Read in tracking scopes, write with the setter).
- React to a change with the primitive's `onChange` callback, never with `createEffect` watching the accessor (see Render a value, react to its changes, or both).
- Create primitives in the component body or in functions it calls (see Common Mistakes: Primitives outside a reactive owner).
- Pass keys and handles that depend on props as getters (see Follow props with getters).
- Render storage-dependent markup after mount on server-rendered pages (see Common Mistakes: Storage-dependent markup in server-rendered HTML).
- Construct and dispose the store outside components (see Common Mistakes: Constructing or disposing the store in a component).

`useValue` returns an accessor over a Silo value and a setter that writes to the store. Components run once. The accessor is what re-runs JSX expressions, memos and effects when the value changes, including from another tab. Projects set `"jsxImportSource": "solid-js"` in `tsconfig.json`, and the examples below repeat it as a pragma so each one stands alone.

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

- The `Register` augmentation types every key and value.
- The provider follows its `silo` and `scope` props and never disposes the store.

| Primitive          | Returns                                                        |
| ------------------ | -------------------------------------------------------------- |
| `useValue`         | `[Accessor<T>, setter]`; the setter returns the value it wrote |
| `useValueStatus`   | An `Accessor<ValueStatus>` of the value's status               |
| `useSiloStatus`    | An `Accessor<SiloStatus>` of the store's migration status      |
| `useScope`         | An `Accessor` of the provider's scope                          |
| `useSilo`          | An `Accessor` of the store                                     |
| `useNativeStorage` | An `Accessor` of `silo.native`                                 |

## Core Patterns

### Read in tracking scopes, write with the setter

Use this when a component renders a stored value and changes it.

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

- Call accessors inside JSX, a derived function, `createMemo` or `createEffect`. That is what tracks them.
- The setter accepts a value or an updater. It runs updaters against the latest store snapshot without tracking and returns the value it wrote, so consecutive updates compose.
- Return a new array or object from updaters, because snapshots are the stored references. Setting `undefined` removes a key without a fallback.
- A refused write shows on `useValueStatus`, never as a throw.

### Render a value, react to its changes, or both

Use this when a component must act on a change, such as telling its parent that a save failed.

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
  const isUnsaved = () => {
    const current = status();

    return current.state === "error" && current.error.phase === "write";
  };

  return (
    <p>
      {entries().length} entries
      <Show when={isUnsaved()}> (not saved)</Show>
    </p>
  );
};
```

`useValue`, `useValueStatus` and `useSiloStatus` each take an optional last argument. It is the `onChange` callback, so every one of them has two forms:

| Form  | Call                                                 | Use it to                        |
| ----- | ---------------------------------------------------- | -------------------------------- |
| Read  | `const status = useValueStatus("entries")`           | Render the current value         |
| React | `useValueStatus("entries", onChange)`                | Act on each later change         |
| Both  | `const status = useValueStatus("entries", onChange)` | Render it and act on its changes |

- `onChange` subscribes once the component has rendered and runs for each later change, local or from another tab. It never runs for the current value, and never during server rendering.
- It runs outside any tracking scope, so the accessors it reads create no dependencies, and it reads the current `props`. It may return a promise: a throw or a rejection is reported as an uncaught error in a microtask, and other listeners still run.
- The accessor keeps updating. When a getter key or handle changes, the callback moves to the new value without firing for its current one.
- A reaction that belongs to the whole application, such as applying the theme to the document or logging, subscribes once to the handle outside components instead (silo-store).

### Follow props with getters

Use this when the key or the handle depends on a prop.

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

- Keys and handles accept a getter, which tracks props and moves the subscription and the setter to the new value.
- Handles ignore the provider's scope and need neither a provider nor `Register`.
- The binding unsubscribes when the handle changes or the owner is disposed. Releasing the scope is the application's job (scope-values).

### Reach the store and scope by calling the accessor

Use this when a component flushes the store or clears the provider's scope.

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

- `useSilo()` and `useScope()` return accessors that follow the provider's props. Call `useSilo()().flush()`, not `useSilo().flush()`.
- The handlers drop the rejections, because a failed write or removal is already reported as a `write` error on each value's status.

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
  const isUnsaved = () => {
    const current = status();

    return current.state === "error" && current.error.phase === "write";
  };

  createEffect(() => {
    const current = status();

    if (current.state === "error" && current.error.phase === "write") {
      props.onSaveFailed(current.error.cause);
    }
  });

  return (
    <Show when={isUnsaved()}>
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
  const isUnsaved = () => {
    const current = status();

    return current.state === "error" && current.error.phase === "write";
  };

  return (
    <Show when={isUnsaved()}>
      <p>Not saved</p>
    </Show>
  );
};
```

The effect runs once on mount, so it fires for an error that was already there; it re-runs whenever anything else it reads changes, including `props.onSaveFailed`; and changes batched into one run lose the statuses in between. The callback form runs once per change from the store's own subscription and tracks nothing. Source: docs/solid.md#shared-api.

### HIGH: Copying a value into a signal

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { createEffect, createSignal } from "solid-js";
import { silo } from "src/silo";

export const ThemeButton = () => {
  const [theme, setTheme] = createSignal(silo.value("theme").get());

  createEffect(() => {
    silo.value("theme").set(theme());
  });

  return <button onClick={() => setTheme("dark")}>{theme()}</button>;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";

export const ThemeButton = () => {
  const [theme, setTheme] = useValue("theme");

  return <button onClick={() => setTheme("dark")}>{theme()}</button>;
};
```

The signal never hears another tab, another component or hydration, and the effect writes the stale copy over the stored value. Source: docs/solid.md#read-and-write.

### HIGH: Primitives outside a reactive owner

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";

export const DarkButton = () => (
  <button
    onClick={() => {
      const [, setTheme] = useValue("theme");

      setTheme("dark");
    }}
  >
    Dark
  </button>
);
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";

export const DarkButton = () => {
  const [, setTheme] = useValue("theme");

  return <button onClick={() => setTheme("dark")}>Dark</button>;
};
```

An event handler, a `setTimeout` or module code has no owner. `useContext` finds no provider and throws `Silo primitives must be used within a SiloProvider.` even when one is mounted, and the subscription effect is never disposed. Create primitives in the component body or in functions it calls, and use the accessor in handlers. Source: src/primitives/useValue.ts.

### HIGH: Storage-dependent markup in server-rendered HTML

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";

export const ThemeIcon = () => {
  const [theme] = useValue("theme");

  return <span>{theme() === "dark" ? "Moon" : "Sun"}</span>;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useValue } from "@priemskiyyy/silo-solid";
import { createSignal, onMount, Show } from "solid-js";

export const ThemeIcon = () => {
  const [theme] = useValue("theme");
  const [isMounted, setIsMounted] = createSignal(false);

  onMount(() => setIsMounted(true));

  return (
    <Show when={isMounted()}>
      <span>{theme() === "dark" ? "Moon" : "Sun"}</span>
    </Show>
  );
};
```

The server store renders fallbacks. A synchronous browser adapter can already hold another value during hydration, so the hydrated DOM does not match. `useValueStatus` reflects the store's real status on the server and is not a hydration boundary. Render storage-dependent markup after mount, with a signal set in `onMount` or with `clientOnly`, and create one store per request on the server. Source: docs/solid.md#server-rendering.

### MEDIUM: Treating `useSilo()` or `useScope()` as the store

`useSilo().flush()` fails to compile and throws at runtime: both return accessors. Call them: `useSilo()().flush()`. Source: src/primitives/useSilo.ts.

### MEDIUM: Storing a function through the setter

`setCallback(handler)` calls `handler` as an updater. Wrap it: `setCallback(() => handler)`. Source: docs/solid.md#read-and-write.

### MEDIUM: Constructing or disposing the store in a component

`new Silo()` in a component body builds a store per instance, and `onCleanup(() => silo.dispose())` disposes one other components still read. Construct it once in a module (or per request on a server) and dispose it where it was constructed. Source: docs/solid.md#shared-api.

## Completion

- Every accessor is called inside JSX, a derived function, a memo or an effect, never captured once in the component body. If one is captured, call it where it is used.
- `grep` finds no `createSignal` seeded from a Silo value. If one is, replace it with `useValue`.
- No `createEffect` reacts to a Silo accessor. If one does, move the reaction into the primitive's `onChange`.
- Keys and handles that depend on props are passed as getters. If one is passed as a plain value, wrap it in a getter.
- A server-rendered page hydrates without mismatches when the browser holds a stored value. If it does not, render that markup after mount.
