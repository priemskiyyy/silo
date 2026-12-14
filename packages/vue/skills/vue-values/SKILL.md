---
name: vue-values
description: "Use when reading or writing Silo values in Vue 3 components
  (@priemskiyyy/silo-vue): SiloProvider with an optional scope, useValue as a
  writable computed ref for v-model, keys and handles from refs or getters,
  onChange, useValueStatus and useSiloStatus, useScope and useSilo as
  computed refs, typing through the Register interface, calling composables
  during setup, server rendering and hydration, and component tests. Not for
  the store's own lifecycle (silo-store) or scopes and sign-out
  (scope-values)."
metadata:
  purpose: "Teach Vue code to bind Silo values through useValue's writable computed ref instead of copying them into refs, to call composables during setup so their subscriptions attach on mount, to pass reactive keys as getters, and to keep the store's construction and disposal outside components."
  type: framework
  library: "@priemskiyyy/silo-vue"
  library_version: "0.1.0"
  framework: vue
sources:
  - src/context/SiloProvider.ts
  - src/composables/useValue.ts
  - src/composables/useValueStatus.ts
  - src/composables/useSilo.ts
  - src/composables/internal/useObservableValue.ts
  - src/types/Register.ts
  - priemskiyyy/silo:docs/vue.md
  - priemskiyyy/silo:docs/server-rendering.md
requires:
  - "@priemskiyyy/silo#silo-store"
---

# Silo in Vue

This skill builds on `@priemskiyyy/silo#silo-store`: the composables subscribe to the same handles. Requires Vue 3.5 or later.

`useValue` returns a writable computed ref over a Silo value: reading `.value` returns the store's snapshot, assigning it writes to the store, and every component bound to the key updates together, including when another tab changed it.

## Setup

```ts
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

export const AppSchema = {
  theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
  draft: value({ schema: z.string(), fallback: "" }),
  count: value({ schema: z.number().int(), fallback: 0 }),
};

export const silo = new Silo({
  storages: {
    default: { adapters: [localStorageAdapter(), memory()], schema: AppSchema },
  },
});

declare module "@priemskiyyy/silo-vue" {
  interface Register {
    silo: typeof silo;
  }
}
```

```vue
<!-- src/App.vue -->
<script setup lang="ts">
import { SiloProvider } from "@priemskiyyy/silo-vue";
import { silo } from "src/silo";
import Settings from "src/Settings.vue";
</script>

<template>
  <SiloProvider :silo="silo">
    <Settings />
  </SiloProvider>
</template>
```

The `Register` augmentation types every key and value. The provider follows its `silo` and `scope` props and never disposes the store.

| Composable                      | Returns                                            |
| ------------------------------- | -------------------------------------------------- |
| `useValue(key \| handle)`       | `WritableComputedRef<T>`; assign `.value` to write |
| `useValueStatus(key \| handle)` | `Ref<ValueStatus>`                                 |
| `useSiloStatus()`               | `Ref<SiloStatus>` (migrations)                     |
| `useScope()`                    | `ComputedRef` of the provider's scope              |
| `useSilo()`                     | `ComputedRef` of the store                         |
| `useNativeStorage()`            | `ComputedRef` of `silo.native`                     |

## Core Patterns

### Bind values with `v-model` and assignments

```vue
<script setup lang="ts">
import { useValue, useValueStatus } from "@priemskiyyy/silo-vue";

const theme = useValue("theme");
const count = useValue("count");
const status = useValueStatus("theme");
</script>

<template>
  <select v-model="theme">
    <option value="light">Light</option>
    <option value="dark">Dark</option>
  </select>
  <button @click="count++">{{ count }}</button>
  <p v-if="status.state === 'error'">The preference could not be saved.</p>
</template>
```

Assigning `.value` (or `v-model`) calls `set` on the handle; assigning `undefined` on a key without a fallback removes it. Each read sees the latest store snapshot, so consecutive assignments compose before the next render. There are no updater functions: `callback.value = handler` stores the function itself. A refused write shows on `useValueStatus`, never as a throw.

### Render a value, react to its changes, or both

```vue
<script setup lang="ts">
import { useValue, useValueStatus } from "@priemskiyyy/silo-vue";
import { computed } from "vue";

const emit = defineEmits<{ saveFailed: [cause: unknown] }>();

const draft = useValue("draft");
const status = useValueStatus("draft", (next) => {
  if (next.state === "error" && next.error.phase === "write") {
    emit("saveFailed", next.error.cause);
  }
});
const characters = computed(() => draft.value.length);
</script>

<template>
  <textarea v-model="draft"></textarea>
  <p>{{ characters }} characters</p>
  <p v-if="status.state === 'error'">Not saved</p>
</template>
```

`useValue`, `useValueStatus` and `useSiloStatus` each take an optional last argument, `onChange`, so every one of them has two forms: `const status = useValueStatus("draft")` reads, `useValueStatus("draft", (status) => notify(status))` reacts, and keeping the returned ref of the second form does both. Derive from the ref with `computed`.

`onChange` attaches when the component mounts and runs for each later change, local or from another tab, never for the current value and never during server rendering. It runs synchronously from the store's notification, outside Vue's scheduler, so it sees every change, and it closes over `setup`, so it reads the current props. It may return a promise; a throw or a rejection is reported as an uncaught error in a microtask and other listeners still run. The ref keeps updating. When a getter key or handle changes, the callback moves to the new value without firing for its current one. A reaction that belongs to the whole application (applying the theme to the document, logging) subscribes once to the handle outside components instead (silo-store). Snapshots keep their identity and are never deeply proxied by the binding, so treat them as read-only and assign a new value to change one.

### Follow props with getters

```vue
<script setup lang="ts">
import { useValue, useValueStatus } from "@priemskiyyy/silo-vue";
import { silo } from "src/silo";

type WorkspaceThemeProps = { workspaceId: string };

const props = defineProps<WorkspaceThemeProps>();

const handle = () =>
  silo
    .scope(`workspaces:${encodeURIComponent(props.workspaceId)}`)
    .value("theme");
const theme = useValue(handle);
const status = useValueStatus(handle);
</script>

<template>
  <button @click="theme = 'dark'">{{ theme }}</button>
  <p v-if="status.state === 'error'">The theme could not be saved.</p>
</template>
```

Keys and handles accept a plain value, a ref or a getter. A getter tracks the prop and moves the subscription and writes to the new value when it changes; passing `props.workspaceId` into a string once binds it at setup. Handles need neither a provider nor `Register`, and ignore the provider's scope. The binding unsubscribes when the handle changes or the component unmounts; releasing the scope is the application's job (scope-values).

### Reach the store and scope through `.value`

```vue
<script setup lang="ts">
import { useScope, useSilo } from "@priemskiyyy/silo-vue";

const silo = useSilo();
const scope = useScope();

const handleSave = () => silo.value.flush().catch(() => {});
const handleReset = () => scope.value.clear().catch(() => {});
</script>

<template>
  <button @click="handleSave">Save</button>
  <button @click="handleReset">Reset</button>
</template>
```

`useSilo()` and `useScope()` return computed refs that follow the provider's props: call `useSilo().value.flush()`, not `useSilo().flush()`. The handlers drop the rejections because a failed write or removal is already reported as a `write` error on each value's status.

## Common Mistakes

### HIGH: Copying a value into a `ref`

Wrong:

```ts
import { ref, watch } from "vue";
import { silo } from "src/silo";

export const useTheme = () => {
  const theme = ref(silo.value("theme").get());

  watch(theme, (next) => silo.value("theme").set(next));

  return theme;
};
```

Correct:

```ts
import { useValue } from "@priemskiyyy/silo-vue";

export const useTheme = () => useValue("theme");
```

The copy never hears another tab, another component or a later hydration, and on an asynchronous storage it holds the fallback; the watcher then writes stale values back. Source: docs/vue.md#read-and-write.

### HIGH: Watching the composable's value with `watch`

Wrong:

```vue
<script setup lang="ts">
import { useValueStatus } from "@priemskiyyy/silo-vue";
import { watch } from "vue";

const emit = defineEmits<{ saveFailed: [cause: unknown] }>();

const status = useValueStatus("draft");

watch(status, (next) => {
  if (next.state === "error" && next.error.phase === "write") {
    emit("saveFailed", next.error.cause);
  }
});
</script>

<template>
  <p v-if="status.state === 'error'">Not saved</p>
</template>
```

Correct:

```vue
<script setup lang="ts">
import { useValueStatus } from "@priemskiyyy/silo-vue";

const emit = defineEmits<{ saveFailed: [cause: unknown] }>();

const status = useValueStatus("draft", (next) => {
  if (next.state === "error" && next.error.phase === "write") {
    emit("saveFailed", next.error.cause);
  }
});
</script>

<template>
  <p v-if="status.state === 'error'">Not saved</p>
</template>
```

The watcher runs on Vue's scheduler, a tick after the change, so two status changes before the next flush arrive as one, and `immediate: true` would fire for the status the component mounted with. The callback form runs once per change, synchronously, from the store's own subscription. Source: docs/vue.md#shared-api.

### HIGH: Calling composables outside `setup`

Calling `useValue("theme")` in an event handler, a timer or a module-level helper runs without a component instance: `inject` finds no provider (`Silo composables must be used within a SiloProvider.` even when one is mounted), and the subscription, which attaches in `onMounted`, never attaches. Call composables synchronously in `setup` or in composables called from it; use the returned ref in handlers. Source: src/composables/internal/useObservableValue.ts.

### HIGH: Storage-dependent markup in server-rendered HTML

The server store renders fallbacks; a synchronous browser adapter can already hold another value during hydration, and Vue reports a hydration mismatch. `useValueStatus` reflects the store's real status on the server and is not a hydration boundary. Render storage-dependent markup after mount (a `mounted` flag set in `onMounted`, or a client-only wrapper), and create one store per request on the server. Source: docs/vue.md#server-rendering.

### MEDIUM: Treating `useSilo()` or `useScope()` as the store

`useSilo().flush()` fails to compile and throws at runtime: both return computed refs. Read `.value`. Source: src/composables/useSilo.ts.

### MEDIUM: Constructing or disposing the store in a component

`new Silo()` in `setup` builds a store per component instance, and `onUnmounted(() => silo.dispose())` disposes one that other components still read. Construct it once in a module (or per request on a server) and dispose it where it was constructed. Source: docs/vue.md#shared-api.

### MEDIUM: Augmenting the wrong module

`Register` must be declared on `"@priemskiyyy/silo-vue"`. Declaring it on the core package or the React binding leaves Vue keys typed as `string` and values as `unknown`. Source: src/types/Register.ts.

## Completion

- `grep` finds no `ref(` or `watch(` that copies a Silo value or writes one back, and no `watch` on a ref a Silo composable returned; reactions use the composable's `onChange`.
- Every composable call sits synchronously in `setup` or in a composable called from it.
- Keys and handles that depend on props are passed as getters.
- A server-rendered page hydrates without mismatch warnings when the browser holds a stored value.
