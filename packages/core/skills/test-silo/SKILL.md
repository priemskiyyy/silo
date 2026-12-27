---
name: test-silo
description: "Use when testing code that uses @priemskiyyy/silo: building a fresh store per test, seeding persisted data, testing loading states, refused writes and quota errors, simulating another tab's change, testing expiry without fake timers, waiting for writes without sleeps, testing candidate lists and migrations, and disposing stores between tests. Not for testing an adapter implementation (write-adapter) or rendering components (react-values, vue-values, solid-values, svelte-values)."
metadata:
  purpose: "Teach how to test application code against a real Silo store over memory() or the mock adapter, seeded under physical keys, driven deterministically through held calls, emitted changes, an injected clock and flush barriers, and disposed after every test, instead of mocking Silo, sleeping or sharing the application's store."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.2"
sources:
  - src/mock.ts
  - src/mock/createMockAdapter.ts
  - src/utils/Silo.ts
  - priemskiyyy/silo:docs/testing.md
requires:
  - silo-store
---

# Testing code that uses Silo

Read silo-store first: tests drive the same handles, barriers and status.

## Rules

- Build a fresh store per test from the application's schema, and dispose it (see Dispose every store).
- Seed and assert adapter contents under physical keys such as `silo:theme` (see Create a store per test, seeded under physical keys).
- Use the mock adapter to hold reads, refuse writes and emit outside changes (see Hold an asynchronous read to test the loading state).
- Await `flush()` or `hydrated()` and move the injected clock, never sleep or fake timers (see Move the clock, not the timers).

Test against a real store, and swap only the adapters. Use `memory()` when the test needs stored values. Use `createMockAdapter()` when it needs to control when operations finish, fail them, or report changes from another tab.

## Setup

```sh
pnpm add -D @priemskiyyy/silo-memory vitest
```

```ts
// src/schema.ts
import { value } from "@priemskiyyy/silo";
import type { SiloSchema } from "@priemskiyyy/silo";
import { z } from "zod";

export const AppSchema = {
  theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
  draft: value({ schema: z.string(), fallback: "" }),
} satisfies SiloSchema;
```

- Export the schema constants from the application, so tests build stores from the same declarations with different adapters.
- `createMockAdapter` ships in `@priemskiyyy/silo/mock` and needs no extra package.

| `createMockAdapter` option | Effect                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------ |
| `mode: "async"`            | An `AsyncStorageAdapter`; the default is synchronous.                                            |
| `hold: true`               | Async only: every `get`, `set` and `remove` stays open until the test settles its recorded call. |
| `onCall`                   | Runs in every `get`, `set` and `remove` after it is recorded; throwing fails that operation.     |
| `observe: false`           | Drops `observe`, like a backend that reports nothing.                                            |
| `keys: false`              | Drops `keys`, so a migration that enumerates fails.                                              |
| `available: false`         | The probe answers `false`, to test a candidate list falling through.                             |

The controls that `createMockAdapter` returns carry:

- `adapter`, to list in a storage;
- `store`, the backing `Map`, keyed by physical key;
- `calls`, every recorded read, write and removal, each with `settle()` and `fail(error)`;
- `emit(change)` and `disposeCount()`.

## Core Patterns

### Create a store per test, seeded under physical keys

Use this when the code under test reads values a returning user already has.

```ts
import { Silo } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("a returning user sees the stored theme", () => {
  const adapter = memory();
  adapter.native.set("silo:theme", "dark");
  adapter.native.set("silo:users:42:theme", "light");

  const silo = new Silo({
    storages: { default: { adapters: [adapter], schema: AppSchema } },
  });

  expect(silo.value("theme").get()).toBe("dark");
  expect(silo.scope("users:42").value("theme").get()).toBe("light");

  silo.dispose();
});
```

- Persisted data lives at `${namespace}:${...scopeSegments}:${key}`. With the default namespace that is `silo:theme`, and with `namespace: "acme"` it is `acme:theme`.
- The migration version lives at `silo::version`.
- A synchronous store with no pending migration reads seeded values on the first `get()`, so there is nothing to await.

### Hold an asynchronous read to test the loading state

Use this when the test must see the state before an asynchronous read lands.

```ts
import { Silo } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("the theme is hydrating until the read settles", async () => {
  const mock = createMockAdapter({ mode: "async", hold: true });
  mock.store.set("silo:theme", "dark");
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: AppSchema } },
  });
  const theme = silo.value("theme");

  expect(theme.status.get()).toEqual({ state: "hydrating" });
  expect(theme.get()).toBe("light");

  const read = mock.calls.find((call) => call.operation === "get");

  if (read === undefined) {
    throw new Error("Expected the store to read the theme");
  }

  read.settle();
  await theme.hydrated();

  expect(theme.status.get()).toEqual({ state: "ready" });
  expect(theme.get()).toBe("dark");

  silo.dispose();
});
```

- `settle()` applies the operation to `mock.store` and resolves it. `fail(error)` rejects it and leaves the store alone.
- The explicit guard matters: `mock.calls[0]?.settle()` skips silently when nothing was read, and the test still passes.
- When the store declares migrations, the version record `silo::version` is read before any value. Find calls by operation and key rather than by index.

### Refuse a write

Use this when the test covers a quota error or another refused write.

```ts
import { Silo } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("a refused write is reported, not thrown", async () => {
  const mock = createMockAdapter({
    onCall: (call) => {
      if (call.operation === "set") {
        throw new Error("quota exceeded");
      }
    },
  });
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: AppSchema } },
  });
  const draft = silo.value("draft");

  draft.set("unsaved");

  expect(draft.get()).toBe("unsaved");
  expect(draft.status.get()).toEqual({
    state: "error",
    error: { phase: "write", cause: new Error("quota exceeded") },
  });
  await expect(draft.flush()).rejects.toThrow("quota exceeded");

  silo.dispose();
});
```

- The snapshot keeps the value, the status reports the `write` phase, and `flush()` rejects with the cause.

### Report a change from another tab

Use this when the code under test reacts to writes made elsewhere.

```ts
import { Silo } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("subscribers hear another tab's write", () => {
  const mock = createMockAdapter();
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: AppSchema } },
  });
  const theme = silo.value("theme");
  const seen: string[] = [];
  const stop = theme.subscribe(() => seen.push(theme.get()));

  mock.emit({ key: "silo:theme", value: "dark" });

  expect(seen).toEqual(["dark"]);

  stop();
  silo.dispose();
});
```

- `emit` reports a change without touching `mock.store`. A change with `{ key: null }` means everything changed and makes the store read again.
- A change that arrives while a local write is in flight or queued, or after it was refused, is dropped: the local write wins. When a write that was in flight is over, the key is read once more, so a mock with `hold` has one more `get` to settle.

### Move the clock, not the timers

Use this when the test covers expiry or waits for writes.

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { expect, test } from "vitest";

test("a dismissal expires after a week", async () => {
  let clock = 0;
  const silo = new Silo({
    storages: {
      default: {
        adapters: [memory()],
        schema: {
          dismissed: value({
            fallback: false,
            expires: { in: 7 * 86_400_000 },
          }),
        },
      },
    },
    now: () => clock,
  });
  const dismissed = silo.value("dismissed");

  dismissed.set(true);
  clock = 7 * 86_400_000 + 1;
  await dismissed.reload();

  expect(dismissed.get()).toBe(false);
  expect(dismissed.status.get()).toEqual({ state: "ready" });
  expect(silo.native.default.has("silo:dismissed")).toBe(false);

  silo.dispose();
});
```

- Expiry reads the clock passed as `now` and is checked when a raw value arrives. The test advances the clock and calls `reload()` to read the stored envelope again.
- A second store over the same adapter would not work. Disposing a store disposes its adapters, and a disposed `memory()` is empty and refuses reads.
- `await silo.flush()` replaces every sleep: it resolves when accepted writes reached the adapter, and rejects if one failed.

### Dispose every store

Use this in every test file that builds stores.

```ts
import { Silo } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { afterEach, expect, test } from "vitest";
import { AppSchema } from "src/schema";

const stores = new Set<{ dispose: () => void }>();

const createSilo = () => {
  const silo = new Silo({
    storages: { default: { adapters: [memory()], schema: AppSchema } },
  });
  stores.add(silo);
  return silo;
};

afterEach(() => {
  for (const silo of stores) {
    silo.dispose();
  }
  stores.clear();
});

test("drafts start empty", () => {
  expect(createSilo().value("draft").get()).toBe("");
});
```

- Disposal stops observers, rejects pending barriers and disposes adapters.
- `mock.disposeCount()` proves teardown ran. A candidate that lost its list is disposed at construction, so it reports one disposal before the test does anything.

## Common Mistakes

### HIGH: Seeding the schema key instead of the physical key

Wrong:

```ts
import { createMockAdapter } from "@priemskiyyy/silo/mock";

export const mock = createMockAdapter();
mock.store.set("theme", "dark");
```

Correct:

```ts
import { createMockAdapter } from "@priemskiyyy/silo/mock";

export const mock = createMockAdapter();
mock.store.set("silo:theme", "dark");
```

The store reads `silo:theme`, so the test sees the fallback. It either fails confusingly or, worse, passes for the wrong reason when the fallback equals the expected value. Source: docs/testing.md#the-controls.

### HIGH: Importing the application's store into tests

Wrong:

```ts
import { expect, test } from "vitest";
import { silo } from "src/silo";

test("drafts start empty", () => {
  expect(silo.value("draft").get()).toBe("");
});
```

Correct:

```ts
import { Silo } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("drafts start empty", () => {
  const silo = new Silo({
    storages: { default: { adapters: [memory()], schema: AppSchema } },
  });

  expect(silo.value("draft").get()).toBe("");
  silo.dispose();
});
```

The application's module-level store keeps its records, write queues and adapter between tests. One test's writes leak into the next, and test order changes results. Over `localStorage()` in jsdom the data also persists across the tests in a file. Source: docs/testing.md.

### HIGH: Asserting an asynchronous store right after construction

Wrong:

```ts
import { Silo } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("the stored theme is read", () => {
  const mock = createMockAdapter({ mode: "async" });
  mock.store.set("silo:theme", "dark");
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: AppSchema } },
  });

  expect(silo.value("theme").get()).toBe("dark");
  silo.dispose();
});
```

Correct:

```ts
import { Silo } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("the stored theme is read", async () => {
  const mock = createMockAdapter({ mode: "async" });
  mock.store.set("silo:theme", "dark");
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: AppSchema } },
  });
  const theme = silo.value("theme");

  await theme.hydrated();

  expect(theme.get()).toBe("dark");
  silo.dispose();
});
```

On an asynchronous mock or an IndexedDB store, the first `get()` reads the fallback: the stored value arrives after the read settles. Await `hydrated()`, or settle the held call first, then assert. Source: docs/testing.md#read-what-was-persisted.

### HIGH: Sleeping until a write lands

Wrong:

```ts
import { Silo } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("the draft is saved", async () => {
  const mock = createMockAdapter({ mode: "async" });
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: AppSchema } },
  });
  const draft = silo.value("draft");

  draft.set("saved");
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(mock.store.get("silo:draft")).toBe("saved");
  silo.dispose();
});
```

Correct:

```ts
import { Silo } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { expect, test } from "vitest";
import { AppSchema } from "src/schema";

test("the draft is saved", async () => {
  const mock = createMockAdapter({ mode: "async" });
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: AppSchema } },
  });
  const draft = silo.value("draft");

  draft.set("saved");
  await draft.flush();

  expect(mock.store.get("silo:draft")).toBe("saved");
  silo.dispose();
});
```

The sleep is slow and flaky, and the test passes even when the write failed. `await handle.flush()` or `await silo.flush()` resolves exactly when the writes reached the adapter, and rejects when one failed. Source: docs/hydration-and-flush.md.

### MEDIUM: Mocking Silo or the framework hooks

`vi.mock("@priemskiyyy/silo-react")` returning a canned tuple tests none of hydration, status, coalescing or external changes. It also drifts from the real hook signatures. A real store over `memory()` is as cheap as a mock and behaves like production. Source: docs/testing.md#choose-the-right-layer.

### MEDIUM: Expecting `memory()` to prove text encoding

`memory()` keeps structured clones, so a `Date` or a `Map` round-trips in a test. The same test fails against `localStorage()`, where JSON turns them into a string and `{}`. Test codecs and formats against the real text adapter in jsdom, clearing storage between tests, or against the codec directly. Source: docs/testing.md#choose-the-right-layer.

### MEDIUM: A mock-adapter store under a typed `SiloProvider`

When the application augments `Register`, `SiloProvider` accepts only stores whose storages match the registered ones. A test store over `memory()` fits when every candidate list in the application ends in `memory()`. A `createMockAdapter()` store does not, because its `native` is the mock's controls, and `tsc` rejects it. Use `memory()` stores for provider-based component tests. When a component test needs held reads or refused writes, pass handles from a mock store straight to the hooks. Source: src/mock/createMockAdapter.ts.

## Completion

- Every test builds its own store and disposes it, and no test imports the application's store instance. If one does, build the store from the exported schema as in Dispose every store.
- Seeds and assertions on adapter contents use physical keys. If one uses a schema key, prefix it with the namespace.
- No test sleeps or uses fake timers to wait for Silo. If one does, await `flush()`, `hydrated()` or `ready()` instead. Settle held calls, or move `now` where the test needs time to pass.
- The loading, refused-write and other-tab paths each have a test that drives them through the mock adapter. If one is missing, add it from the matching pattern.
