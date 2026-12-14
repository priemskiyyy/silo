---
name: svelte-values
description: "Use when reading or writing Silo values in Svelte 5 components with @priemskiyyy/silo-svelte: binding a stored value through current, reacting to its changes from a component, following props with getter keys, calling utilities during component initialization, reaching the store and its scope, typing keys once, and server rendering in SvelteKit. Not for the store's own lifecycle (silo-store) or scopes and sign-out (scope-values)."
metadata:
  purpose: "Teach Svelte 5 code to read Silo values through the object useValue returns instead of copying or destructuring its current snapshot, to call utilities during component initialization, to pass reactive keys as getters, and to keep the store's construction and disposal outside components."
  type: framework
  library: "@priemskiyyy/silo-svelte"
  library_version: "0.1.0"
  framework: svelte
sources:
  - src/context/SiloProvider.svelte
  - src/utilities/useValue.svelte.ts
  - src/utilities/internal/useObservableValue.svelte.ts
  - src/utilities/useSilo.ts
  - src/types/Register.ts
  - priemskiyyy/silo:docs/svelte.md
  - priemskiyyy/silo:docs/server-rendering.md
requires:
  - "@priemskiyyy/silo#silo-store"
---

# Silo in Svelte

This skill builds on `@priemskiyyy/silo#silo-store`: the utilities subscribe to the same handles. Requires Svelte 5.7 or later and a Svelte-aware bundler, such as SvelteKit or Vite with the Svelte plugin. The package ships components and rune modules through the `svelte` export condition.

## Rules

- Keep the object `useValue(key)` returns, read its `current` in markup or a rune, and write it by assignment or `bind:value`. Never destructure it or copy it into `$state` (see Bind and assign `current`).
- React to a change with the utility's `onChange` callback, never with `$effect` watching `current` (see Render a value, react to its changes, or both).
- Call utilities during component initialization (see Common Mistakes: Utilities outside component initialization).
- Pass keys and handles that depend on props as getters (see Follow props with getters).
- Render storage-dependent markup after mount on server-rendered pages (see Common Mistakes: Storage-dependent markup in server-rendered HTML).
- Construct and dispose the store outside components (see Common Mistakes: Constructing or disposing the store in a component).

`useValue` returns an object whose `current` property reads the store's snapshot and writes to the store when assigned. Reading `current` in markup or a rune subscribes through Svelte's `createSubscriber`. So every component bound to the key updates together, including when another tab changed it.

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
        draft: value({ schema: z.string(), fallback: "" }),
        count: value({ schema: z.number().int(), fallback: 0 }),
      },
    },
  },
});

declare module "@priemskiyyy/silo-svelte" {
  interface Register {
    silo: typeof silo;
  }
}
```

```svelte
<!-- src/App.svelte -->
<script lang="ts">
  import { SiloProvider } from "@priemskiyyy/silo-svelte";
  import { silo } from "./silo";
  import Settings from "./Settings.svelte";
</script>

<SiloProvider {silo}>
  <Settings />
</SiloProvider>
```

- The `Register` augmentation types every key and value.
- The provider follows its `silo` and `scope` props and never disposes the store.

| Utility            | Returns                                                 |
| ------------------ | ------------------------------------------------------- |
| `useValue`         | `{ current }`, readable and writable                    |
| `useValueStatus`   | `{ current: ValueStatus }`, the value's status          |
| `useSiloStatus`    | `{ current: SiloStatus }`, the store's migration status |
| `useScope`         | `{ current }` with the provider's scope                 |
| `useSilo`          | `{ current }` with the store                            |
| `useNativeStorage` | `{ current }` with `silo.native`                        |

## Core Patterns

### Bind and assign `current`

Use this when a component renders a stored value and changes it.

```svelte
<script lang="ts">
  import { useValue, useValueStatus } from "@priemskiyyy/silo-svelte";

  const theme = useValue("theme");
  const draft = useValue("draft");
  const count = useValue("count");
  const status = useValueStatus("draft");
</script>

<select bind:value={theme.current}>
  <option value="light">Light</option>
  <option value="dark">Dark</option>
</select>
<textarea bind:value={draft.current}></textarea>
<button onclick={() => count.current++}>{count.current}</button>
{#if status.current.state === "error" && status.current.error.phase === "write"}
  <p>The draft could not be saved.</p>
{/if}
```

- Assigning `current` calls `set` on the handle. Assigning `undefined` on a key without a fallback removes it.
- Each read sees the latest store snapshot, so consecutive assignments compose before the next render.
- There are no updater functions: `callback.current = handler` stores the function. Snapshots are the stored references and are not deeply proxied, so assign a new object or array instead of mutating one.
- A refused write shows on `useValueStatus`, never as a throw.

### Render a value, react to its changes, or both

Use this when a component must act on a change, such as telling its parent that a save failed.

```svelte
<script lang="ts">
  import { useValue, useValueStatus } from "@priemskiyyy/silo-svelte";

  type DraftEditorProps = { onSaveFailed: (cause: unknown) => void };

  const { onSaveFailed }: DraftEditorProps = $props();

  const draft = useValue("draft");
  const status = useValueStatus("draft", (next) => {
    if (next.state === "error" && next.error.phase === "write") {
      onSaveFailed(next.error.cause);
    }
  });
  const characters = $derived(draft.current.length);
</script>

<textarea bind:value={draft.current}></textarea>
<p>{characters} characters</p>
{#if status.current.state === "error" && status.current.error.phase === "write"}
  <p>Not saved</p>
{/if}
```

`useValue`, `useValueStatus` and `useSiloStatus` each take an optional last argument. It is the `onChange` callback, so every one of them has two forms:

| Form  | Call                                               | Use it to                        |
| ----- | -------------------------------------------------- | -------------------------------- |
| Read  | `const status = useValueStatus("draft")`           | Render the current value         |
| React | `useValueStatus("draft", onChange)`                | Act on each later change         |
| Both  | `const status = useValueStatus("draft", onChange)` | Render it and act on its changes |

Derive with `$derived` in a component. A helper in a rune module (`.svelte.ts`) returns a getter instead, so reads stay reactive, and is called during component initialization like the utilities themselves.

- `onChange` subscribes in an effect once the component has mounted and runs for each later change, local or from another tab. It never runs for the current value, and never during server rendering.
- It is not tracked, and it reads the current props. It may return a promise: a throw or a rejection is reported as an uncaught error in a microtask, and other listeners still run.
- `current` keeps updating. When a getter key or handle changes, the callback moves to the new value without firing for its current one.
- A reaction that belongs to the whole application, such as applying the theme to the document or logging, subscribes once to the handle outside components instead (silo-store).

### Follow props with getters

Use this when the key or the handle depends on a prop.

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";
  import { silo } from "./silo";

  type WorkspaceThemeProps = { workspaceId: string };

  const { workspaceId }: WorkspaceThemeProps = $props();

  const theme = useValue(() =>
    silo.scope(`workspaces:${encodeURIComponent(workspaceId)}`).value("theme"),
  );
</script>

<button onclick={() => (theme.current = "dark")}>{theme.current}</button>
```

- Keys and handles accept a getter, which tracks props and moves the subscription and writes to the new value.
- Handles ignore the provider's scope and need neither a provider nor `Register`.
- The binding unsubscribes when the handle changes or the component is destroyed. Releasing the scope is the application's job (scope-values).

### Reach the store and scope through `current`

Use this when a component flushes the store or clears the provider's scope.

```svelte
<script lang="ts">
  import { useScope, useSilo } from "@priemskiyyy/silo-svelte";

  const silo = useSilo();
  const scope = useScope();

  const handleSave = () => silo.current.flush().catch(() => {});
  const handleReset = () => scope.current.clear().catch(() => {});
</script>

<button onclick={handleSave}>Save</button>
<button onclick={handleReset}>Reset</button>
```

- `useSilo()` and `useScope()` follow the provider's props through `current`. Call `useSilo().current.flush()`, not `useSilo().flush()`.
- The handlers drop the rejections, because a failed write or removal is already reported as a `write` error on each value's status.

## Common Mistakes

### HIGH: Destructuring `current`

Wrong:

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";

  const { current: theme } = useValue("theme");
</script>

<p>{theme}</p>
```

Correct:

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";

  const theme = useValue("theme");
</script>

<p>{theme.current}</p>
```

Destructuring reads the snapshot once during initialization, which on an asynchronous storage is the fallback, and never updates. Assigning the destructured variable writes nothing. Source: docs/svelte.md#read-and-write.

### HIGH: Watching `current` with `$effect`

Wrong:

```svelte
<script lang="ts">
  import { useValueStatus } from "@priemskiyyy/silo-svelte";

  type DraftStatusProps = { onSaveFailed: (cause: unknown) => void };

  const { onSaveFailed }: DraftStatusProps = $props();

  const status = useValueStatus("draft");

  $effect(() => {
    const current = status.current;

    if (current.state === "error" && current.error.phase === "write") {
      onSaveFailed(current.error.cause);
    }
  });
</script>

{#if status.current.state === "error" && status.current.error.phase === "write"}
  <p>Not saved</p>
{/if}
```

Correct:

```svelte
<script lang="ts">
  import { useValueStatus } from "@priemskiyyy/silo-svelte";

  type DraftStatusProps = { onSaveFailed: (cause: unknown) => void };

  const { onSaveFailed }: DraftStatusProps = $props();

  const status = useValueStatus("draft", (next) => {
    if (next.state === "error" && next.error.phase === "write") {
      onSaveFailed(next.error.cause);
    }
  });
</script>

{#if status.current.state === "error" && status.current.error.phase === "write"}
  <p>Not saved</p>
{/if}
```

The effect runs once after mount, so it fires for an error that was already there; it re-runs whenever anything else it reads changes, `onSaveFailed` included; and changes between two runs collapse into one. The callback form runs once per change from the store's own subscription and tracks nothing. Source: docs/svelte.md#shared-api.

### HIGH: Copying a value into `$state`

Wrong:

```svelte
<script lang="ts">
  import { silo } from "./silo";

  let theme = $state(silo.value("theme").get());

  $effect(() => {
    silo.value("theme").set(theme);
  });
</script>

<select bind:value={theme}>
  <option value="light">Light</option>
  <option value="dark">Dark</option>
</select>
```

Correct:

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";

  const theme = useValue("theme");
</script>

<select bind:value={theme.current}>
  <option value="light">Light</option>
  <option value="dark">Dark</option>
</select>
```

The copy never hears another tab, another component or hydration, and the effect writes the stale copy back over the stored value. Source: docs/svelte.md#read-and-write.

### HIGH: Utilities outside component initialization

Wrong:

```ts
import { useValue } from "@priemskiyyy/silo-svelte";

export const toggleTheme = () => {
  const theme = useValue("theme");

  theme.current = theme.current === "dark" ? "light" : "dark";
};
```

Correct:

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";

  const theme = useValue("theme");

  const handleToggle = () => {
    theme.current = theme.current === "dark" ? "light" : "dark";
  };
</script>

<button onclick={handleToggle}>{theme.current}</button>
```

An event handler, a timeout or a plain module runs outside component initialization. `getContext` and `$effect` only work while a component initializes, so Svelte throws its own initialization error. Call utilities at the top level of `<script>` or in a rune-module helper called from there, and use the returned object in handlers. Source: src/utilities/useValue.svelte.ts.

### HIGH: Storage-dependent markup in server-rendered HTML

Wrong:

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";

  const theme = useValue("theme");
</script>

<span>{theme.current === "dark" ? "Moon" : "Sun"}</span>
```

Correct:

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";
  import { onMount } from "svelte";

  const theme = useValue("theme");
  let isMounted = $state(false);

  onMount(() => {
    isMounted = true;
  });
</script>

{#if isMounted}
  <span>{theme.current === "dark" ? "Moon" : "Sun"}</span>
{/if}
```

The server store renders fallbacks. A synchronous browser adapter can already hold another value during hydration, and the hydrated DOM does not match. `useValueStatus` reflects the store's real status on the server and is not a hydration boundary. Render storage-dependent markup after mount, with a flag set in `$effect` or `onMount`, and create one store per request in SvelteKit server code. Source: docs/svelte.md#server-rendering.

### MEDIUM: A key captured from a prop at initialization

`useValue(preferenceKey)` with `const { preferenceKey } = $props()` binds the key the component was created with; a later prop change keeps reading the old key. Pass a getter: `useValue(() => preferenceKey)`. Source: docs/svelte.md#read-and-write.

### MEDIUM: Treating `useSilo()` or `useScope()` as the store

`useSilo().flush()` fails to compile and throws at runtime: both return `{ current }`. Source: src/utilities/useSilo.ts.

### MEDIUM: Constructing or disposing the store in a component

`new Silo()` in a component's script builds a store per instance, and `onDestroy(() => silo.dispose())` disposes one other components still read. Construct it once in a module (or per request on a server) and dispose it where it was constructed. Source: docs/svelte.md#shared-api.

## Completion

- No `useValue` result is destructured, and markup reads `.current` on the object. If one is destructured, keep the object instead.
- `grep` finds no `$state` seeded from a Silo value. If one is, replace it with `useValue`.
- No `$effect` reacts to a Silo `current`. If one does, move the reaction into the utility's `onChange`.
- Every utility call sits in component initialization or in a helper called from it. If one does not, move it there and use the returned object in the handler.
- A server-rendered page hydrates without mismatches when the browser holds a stored value. If it does not, render that markup after mount.
