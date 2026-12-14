---
name: react-values
description: "Use when reading or writing Silo values in React components
  (@priemskiyyy/silo-react): SiloProvider with an optional scope, useValue
  with value or updater setters and onChange, useValueStatus for loading,
  error and server-rendered placeholders, useSiloStatus for migrations,
  useScope, useSilo, useNativeStorage, typing every hook through the Register
  interface, value handles passed to hooks, React Server Components and
  hydration mismatches, StrictMode, and component tests over memory(). Not
  for the store's own lifecycle (silo-store) or scopes and sign-out
  (scope-values)."
metadata:
  purpose: "Teach React code to read Silo values through useValue and useValueStatus instead of copying them into component state, to type the hooks once through Register, to gate first-frame and server-rendered markup on status, and to leave the store's construction and disposal outside components."
  type: framework
  library: "@priemskiyyy/silo-react"
  library_version: "0.1.0"
  framework: react
sources:
  - src/context/SiloProvider.tsx
  - src/hooks/useValue.ts
  - src/hooks/useValueStatus.ts
  - src/hooks/useSiloStatus.ts
  - src/hooks/internal/useObservableValue.ts
  - src/types/Register.ts
  - priemskiyyy/silo:docs/react.md
  - priemskiyyy/silo:docs/server-rendering.md
requires:
  - "@priemskiyyy/silo#silo-store"
---

# Silo in React

This skill builds on `@priemskiyyy/silo#silo-store`: the hooks subscribe to the same handles. Requires React 19.2 or later.

The hooks are `useSyncExternalStore` subscriptions to Silo value handles. The value lives in the store; a component renders the current snapshot and calls the setter, and every component reading the key, in every tab the adapter observes, updates together.

## Setup

```tsx
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

export const AppSchema = {
  theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
  draft: value({ schema: z.string(), fallback: "" }),
  user: value({ schema: z.object({ id: z.string(), name: z.string() }) }),
};

export const JournalSchema = {
  entries: value({ schema: z.array(z.string()), fallback: [] }),
};

export const silo = new Silo({
  storages: {
    default: { adapters: [localStorageAdapter(), memory()], schema: AppSchema },
    journal: {
      adapters: [indexedDb({ name: "acme" }), memory()],
      schema: JournalSchema,
    },
  },
});

declare module "@priemskiyyy/silo-react" {
  interface Register {
    silo: typeof silo;
  }
}
```

```tsx
import { SiloProvider } from "@priemskiyyy/silo-react";
import type { PropsWithChildren } from "react";
import { silo } from "src/silo";

export const Providers = ({ children }: PropsWithChildren) => (
  <SiloProvider silo={silo}>{children}</SiloProvider>
);
```

The `Register` augmentation, once next to the store, types every key and value the hooks accept. The provider only puts the store (and an optional scope) in context: mounting or unmounting it never disposes the store or releases scopes.

| Hook                            | Returns                                     | Starts a read |
| ------------------------------- | ------------------------------------------- | ------------- |
| `useValue(key \| handle)`       | `[value, setValue]`                         | key: yes      |
| `useValueStatus(key \| handle)` | `ValueStatus`                               | key: yes      |
| `useSiloStatus()`               | `SiloStatus` (migrations)                   | no            |
| `useScope()`                    | the provider's scope, for `clear`/`release` | no            |
| `useSilo()`                     | the store, for `flush()` or `scope()`       | no            |
| `useNativeStorage()`            | `silo.native`                               | no            |

## Core Patterns

### Read and write with `useValue`

```tsx
import { useValue } from "@priemskiyyy/silo-react";

export const ThemeToggle = () => {
  const [theme, setTheme] = useValue("theme");

  return (
    <button
      onClick={() =>
        setTheme((previous) => (previous === "dark" ? "light" : "dark"))
      }
    >
      {theme}
    </button>
  );
};

export const Composer = () => {
  const [draft, setDraft] = useValue("draft");
  const [entries] = useValue("journal.entries");

  return (
    <label>
      {entries.length} entries
      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
    </label>
  );
};
```

The value is typed from the schema: `TValue` with a fallback, `TValue | undefined` without. Default-storage keys are bare, others `storage.key`. Updaters run synchronously against the latest store snapshot, so consecutive calls compose before React rerenders. The setter is stable for the same handle and belongs in dependency arrays as is. A refused write never throws from the setter; it shows on `useValueStatus`, and the value set stays on screen.

### Render a value, react to its changes, or both

```tsx
import { useValue, useValueStatus } from "@priemskiyyy/silo-react";

type DraftEditorProps = { onSaveFailed: (cause: unknown) => void };

export const DraftEditor = ({ onSaveFailed }: DraftEditorProps) => {
  const [draft, setDraft] = useValue("draft");
  const status = useValueStatus("draft", (next) => {
    if (next.state === "error" && next.error.phase === "write") {
      onSaveFailed(next.error.cause);
    }
  });

  return (
    <label>
      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      {status.state === "error" ? <span>Not saved</span> : null}
    </label>
  );
};
```

`useValue`, `useValueStatus` and `useSiloStatus` each take an optional last argument, `onChange`, so every one of them has two forms:

| Form  | Call                                               | Use it to                    |
| ----- | -------------------------------------------------- | ---------------------------- |
| Read  | `const status = useValueStatus("draft")`           | render the current value     |
| React | `useValueStatus("draft", (status) => ...)`         | act on each later change     |
| Both  | `const status = useValueStatus("draft", onChange)` | render it and act on changes |

`onChange` runs for each change after the component mounted, from this tab or another, and never for the value it mounted with; read the value in render when the reaction needs it then. It always sees the current render's props and state, so it needs no `useCallback`, and it may return a promise. It runs from its own listener: a throw or a rejection is reported as an uncaught error in a microtask, other listeners still run, and rendering is unaffected. The component still re-renders on every change, because the hook also reads the value. When the key or handle changes, the callback follows the new value without firing for its current one. A reaction that belongs to the whole application (applying the theme to the document, logging, analytics) subscribes once to the handle outside React instead (silo-store).

### Gate first-frame and server-rendered markup on status

```tsx
import { useValue, useValueStatus } from "@priemskiyyy/silo-react";

export const Entries = () => {
  const [entries] = useValue("journal.entries");
  const status = useValueStatus("journal.entries");

  if (status.state === "hydrating") {
    return <p>Loading entries</p>;
  }

  if (status.state === "error" && status.error.phase === "hydrate") {
    return <p>Saved entries could not be read.</p>;
  }

  return (
    <ul>
      {entries.map((entry) => (
        <li key={entry}>{entry}</li>
      ))}
    </ul>
  );
};
```

On an asynchronous storage the first render shows the fallback, and the stored value arrives when hydration lands. `useValueStatus` returns `{ state: "hydrating" }` on the server and on the hydrating render in the browser, so gating on it renders the same markup on both sides; after hydration it reports the real status. A component that only watches status does not rerender when the value changes. `useSiloStatus()` reads `migrating` on the server and on the hydrating render, then the store's real status; gate the tree on it to show a repair message when `state` is `error`.

### Scope a subtree, or pass handles

```tsx
import { SiloProvider, useScope, useValue } from "@priemskiyyy/silo-react";
import { silo } from "src/silo";

const AccountTheme = () => {
  const [theme] = useValue("theme");
  const account = useScope();

  return (
    <button onClick={() => account.clear().catch(() => {})}>
      Reset {theme}
    </button>
  );
};

type AccountProps = { userId: string };

export const Account = ({ userId }: AccountProps) => (
  <SiloProvider silo={silo} scope={`users:${encodeURIComponent(userId)}`}>
    <AccountTheme />
  </SiloProvider>
);

type WorkspaceThemeProps = { workspaceId: string };

export const WorkspaceTheme = ({ workspaceId }: WorkspaceThemeProps) => {
  const [theme, setTheme] = useValue(
    silo.scope(`workspaces:${encodeURIComponent(workspaceId)}`).value("theme"),
  );

  return <button onClick={() => setTheme("dark")}>{theme}</button>;
};
```

Key-based hooks read under the nearest provider's `scope`; changing it re-points them without remounting. A handle passed to `useValue` or `useValueStatus` selects that exact value, ignores the provider's scope and needs neither a provider nor `Register`; changing the handle retargets the subscription. Hooks only unsubscribe; releasing a scope is the application's job (scope-values). The reset handler drops the rejection of `clear()` because a failed removal is already reported as a `write` error on each value's status.

### Test components against a real store

```tsx
import { Silo } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { SiloProvider, useValue } from "@priemskiyyy/silo-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { AppSchema, JournalSchema } from "src/silo";

const Theme = () => {
  const [theme, setTheme] = useValue("theme");

  return <button onClick={() => setTheme("dark")}>{theme}</button>;
};

test("the theme toggles and persists", async () => {
  const preferences = memory();
  preferences.native.set("silo:theme", "light");
  const silo = new Silo({
    storages: {
      default: { adapters: [preferences], schema: AppSchema },
      journal: { adapters: [memory()], schema: JournalSchema },
    },
  });

  render(
    <SiloProvider silo={silo}>
      <Theme />
    </SiloProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "light" }));
  await silo.flush();

  expect(screen.getByRole("button").textContent).toBe("dark");
  expect(preferences.native.get("silo:theme")).toBe("dark");

  silo.dispose();
});
```

Build the test store from the application's exported schemas over `memory()`. With `Register` augmented, `SiloProvider` accepts it when every candidate list in the application ends in `memory()`. The test-silo skill covers the mock adapter for held reads and refused writes.

## Common Mistakes

### HIGH: Copying a value into component state

Wrong:

```tsx
import { useEffect, useState } from "react";
import { silo } from "src/silo";

export const ThemeLabel = () => {
  const [theme, setTheme] = useState(silo.value("theme").get());

  useEffect(() => {
    silo.value("theme").set(theme);
  }, [theme]);

  return <button onClick={() => setTheme("dark")}>{theme}</button>;
};
```

Correct:

```tsx
import { useValue } from "@priemskiyyy/silo-react";

export const ThemeLabel = () => {
  const [theme, setTheme] = useValue("theme");

  return <button onClick={() => setTheme("dark")}>{theme}</button>;
};
```

The copy never hears another tab, another component or a later hydration. On an asynchronous storage it is taken before the read lands, so the effect writes the fallback over the stored value on mount. Source: docs/react.md#usevalue.

### HIGH: Watching the hook's value with `useEffect`

Wrong:

```tsx
import { useValueStatus } from "@priemskiyyy/silo-react";
import { useEffect } from "react";

type DraftStatusProps = { onSaveFailed: (cause: unknown) => void };

export const DraftStatus = ({ onSaveFailed }: DraftStatusProps) => {
  const status = useValueStatus("draft");

  useEffect(() => {
    if (status.state === "error" && status.error.phase === "write") {
      onSaveFailed(status.error.cause);
    }
  }, [status, onSaveFailed]);

  return status.state === "error" ? <span>Not saved</span> : null;
};
```

Correct:

```tsx
import { useValueStatus } from "@priemskiyyy/silo-react";

type DraftStatusProps = { onSaveFailed: (cause: unknown) => void };

export const DraftStatus = ({ onSaveFailed }: DraftStatusProps) => {
  const status = useValueStatus("draft", (next) => {
    if (next.state === "error" && next.error.phase === "write") {
      onSaveFailed(next.error.cause);
    }
  });

  return status.state === "error" ? <span>Not saved</span> : null;
};
```

The effect acts one render and commit late, fires on mount for an error that was already there, can miss a status that changed twice before React rendered, and reruns whenever the parent passes a new `onSaveFailed`. The callback form runs once per change from the store's own subscription and always calls the current `onSaveFailed`. Source: docs/react.md#usevalue.

### HIGH: Constructing or disposing the store in a component

Wrong: `const silo = useMemo(() => new Silo({ ... }), [])` with `useEffect(() => () => silo.dispose(), [])`. A render that is thrown away builds a store nobody disposes, and in StrictMode development React runs the cleanup once right after mounting, disposing the store while the tree still uses it: writes stop and `silo.value()` throws `This Silo was disposed.` Construct the store at module scope (or per request on a server) and dispose it where it was constructed. Source: docs/react.md#siloprovider.

### HIGH: Mutating the previous value in an updater

Wrong: `setEntries((entries) => { entries.push(entry); return entries; })`. The snapshot is the stored reference and is compared with `Object.is`, so returning the mutated array changes the shared value without notifying anyone and nothing rerenders. Return a new value: `setEntries((entries) => [...entries, entry])`. Source: docs/react.md#usevalue.

### HIGH: Gating server-rendered markup on `useValue` alone

Wrong: rendering `theme === "dark" ? <Moon /> : <Sun />` from `useValue("theme")` in a server-rendered page. The server store has no browser storage and renders the fallback; the browser's synchronous `localStorage` already holds the stored value during hydration, so React reports a hydration mismatch. Gate on `useValueStatus("theme")`, which is `hydrating` on both sides, or render the fallback (`silo.value("theme").fallback`) until it is `ready`. Source: docs/server-rendering.md.

### HIGH: Missing the `Register` augmentation

Without `declare module "@priemskiyyy/silo-react" { interface Register { silo: typeof silo } }`, key-based hooks accept any string and return `unknown`, so a typo compiles and every value needs a cast. Declare it once next to the store; handles passed to hooks are typed without it. Source: src/types/Register.ts.

### MEDIUM: Storing a function through the setter

`setCallback(handler)` calls `handler` as an updater, like `useState`. Wrap it: `setCallback(() => handler)`. Source: docs/react.md#usevalue.

### MEDIUM: Key-based hooks outside a provider

`useValue("theme")` without a `SiloProvider` above throws `Silo hooks must be used within a SiloProvider.` Wrap the tree once at the root, or pass a handle (`useValue(silo.value("theme"))`), which needs no provider. Source: src/hooks/useValue.ts.

### MEDIUM: Passing the store from a Server Component

`@priemskiyyy/silo-react` is marked `"use client"`, and a store is not serializable, so a Server Component cannot hand it to a Client Component as a prop. Import or create it inside the client integration. Source: docs/server-rendering.md#react-server-components.

## Completion

- `grep` finds no `useState` or `useEffect` that copies a Silo value or writes one back.
- No `useEffect` lists a value returned by `useValue`, `useValueStatus` or `useSiloStatus` in its dependencies; reactions to a change use the hook's `onChange`.
- Hovering `useValue("key")` shows the schema type, and a misspelled key fails `tsc`.
- A server-rendered page hydrates without warnings when the browser holds a stored value that differs from the fallback.
- The store is constructed outside components and disposed only by the code that created it.
