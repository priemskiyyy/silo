---
name: svelte-values
description: "Use when reading or writing Silo values in Svelte 5 components
  (@priemskiyyy/silo-svelte): SiloProvider with an optional scope, useValue
  returning an object with a writable current for bind:value, keys and
  handles from getters, onChange, useValueStatus and useSiloStatus, useSilo
  and useScope as current getters, typing through the Register interface,
  calling utilities during component initialization, not destructuring
  current, server rendering and hydration in SvelteKit. Not for the store's
  own lifecycle (silo-store) or scopes and sign-out (scope-values)."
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

This skill builds on `@priemskiyyy/silo#silo-store`: the utilities subscribe to the same handles. Requires Svelte 5.7 or later and a Svelte-aware bundler (SvelteKit, or Vite with the Svelte plugin): the package ships components and rune modules through the `svelte` export condition.

`useValue` returns an object whose `current` property reads the store's snapshot and writes to the store when assigned. Reading `current` in markup or a rune subscribes through Svelte's `createSubscriber`, so every component bound to the key updates together, including when another tab changed it.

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

The `Register` augmentation types every key and value. The provider follows its `silo` and `scope` props and never disposes the store.

| Utility                         | Returns                                 |
| ------------------------------- | --------------------------------------- |
| `useValue(key \| handle)`       | `{ current }`, readable and writable    |
| `useValueStatus(key \| handle)` | `{ current: ValueStatus }`              |
| `useSiloStatus()`               | `{ current: SiloStatus }` (migrations)  |
| `useScope()`                    | `{ current }` with the provider's scope |
| `useSilo()`                     | `{ current }` with the store            |
| `useNativeStorage()`            | `{ current }` with `silo.native`        |

## Core Patterns

### Bind and assign `current`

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
{#if status.current.state === "error"}
  <p>The draft could not be saved.</p>
{/if}
```

Assigning `current` calls `set` on the handle; assigning `undefined` on a key without a fallback removes it. Each read sees the latest store snapshot, so consecutive assignments compose before the next render. There are no updater functions: `callback.current = handler` stores the function. A refused write shows on `useValueStatus`, never as a throw. Snapshots are the stored references and are not deeply proxied; assign a new object or array instead of mutating one.

### Derive in a rune module

```ts
// src/theme.svelte.ts
import { useValue } from "@priemskiyyy/silo-svelte";

export const useThemeClass = () => {
  const theme = useValue("theme", (next) => {
    document.documentElement.classList.toggle("dark", next === "dark");
  });

  return {
    get current() {
      return `theme-${theme.current}`;
    },
  };
};
```

Wrap reads in a getter (or `$derived` in a component) so they stay reactive. `onChange` runs for each later change, local or from another tab, never for the current value. Call such helpers during component initialization, like the utilities themselves.

### Follow props with getters

```svelte
<script lang="ts">
  import { useValue } from "@priemskiyyy/silo-svelte";
  import { silo } from "./silo";

  let { workspaceId }: { workspaceId: string } = $props();

  const theme = useValue(() =>
    silo.scope(`workspaces:${encodeURIComponent(workspaceId)}`).value("theme"),
  );
</script>

<button onclick={() => (theme.current = "dark")}>{theme.current}</button>
```

Keys and handles accept a getter, which tracks props and moves the subscription and writes to the new value. Handles ignore the provider's scope and need neither a provider nor `Register`. The binding unsubscribes when the handle changes or the component is destroyed; releasing the scope is the application's job (scope-values).

### Reach the store and scope through `current`

```ts
// src/account.svelte.ts
import { useScope, useSilo } from "@priemskiyyy/silo-svelte";

export const useAccountActions = () => {
  const silo = useSilo();
  const scope = useScope();

  return {
    save: () => silo.current.flush(),
    reset: () => scope.current.clear(),
  };
};
```

`useSilo()` and `useScope()` follow the provider's props through `current`: `useSilo().current.flush()`, not `useSilo().flush()`.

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

Correct: keep the object, `const theme = useValue("theme")`, and read `theme.current` in markup. Destructuring reads the snapshot once during initialization, which on an asynchronous storage is the fallback, and never updates; assigning the destructured variable writes nothing. Source: docs/svelte.md#read-and-write.

### HIGH: Copying a value into `$state`

Wrong: `let theme = $state(silo.value("theme").get())` with an `$effect` that calls `silo.value("theme").set(theme)`. The copy never hears another tab, another component or hydration, and the effect writes the stale copy back over the stored value. Use `useValue("theme")` and bind `theme.current`. Source: docs/svelte.md#read-and-write.

### HIGH: Utilities outside component initialization

Calling `useValue("theme")` in an event handler, a timeout or a plain module fails: `getContext` and `$effect` only work while a component initializes, so Svelte throws its own initialization error. Call utilities at the top level of `<script>` or in a rune-module helper called from there, and use the returned object in handlers. Source: src/utilities/useValue.svelte.ts.

### HIGH: Storage-dependent markup in server-rendered HTML

The server store renders fallbacks; a synchronous browser adapter can already hold another value during hydration, and the hydrated DOM does not match. `useValueStatus` reflects the store's real status on the server and is not a hydration boundary. Render storage-dependent markup after mount (a flag set in `$effect` or `onMount`), and create one store per request in SvelteKit server code. Source: docs/svelte.md#server-rendering.

### MEDIUM: A key captured from a prop at initialization

`useValue(preferenceKey)` with `let { preferenceKey } = $props()` binds the key the component was created with; a later prop change keeps reading the old key. Pass a getter: `useValue(() => preferenceKey)`. Source: docs/svelte.md#read-and-write.

### MEDIUM: Treating `useSilo()` or `useScope()` as the store

`useSilo().flush()` fails to compile and throws at runtime: both return `{ current }`. Source: src/utilities/useSilo.ts.

### MEDIUM: Constructing or disposing the store in a component

`new Silo()` in a component's script builds a store per instance, and `onDestroy(() => silo.dispose())` disposes one other components still read. Construct it once in a module (or per request on a server) and dispose it where it was constructed. Source: docs/svelte.md#shared-api.

## Completion

- No `useValue` result is destructured; markup reads `.current` on the object.
- `grep` finds no `$state` seeded from a Silo value.
- Every utility call sits in component initialization or a helper called from it.
- A server-rendered page hydrates without mismatches when the browser holds a stored value.
