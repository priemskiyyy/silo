---
name: test-silo
description:
  "Use when writing tests for code that uses Silo (@priemskiyyy/silo):
  a fresh store per test over memory() or createMockAdapter from
  @priemskiyyy/silo/mock, seeding persisted data under physical keys like
  silo:theme, holding asynchronous reads open to test loading states,
  refused writes and quota errors with onCall, changes from another tab with
  emit, expiry with the now option instead of fake timers, flush() instead of
  sleeps, candidate lists, migrations, and disposing stores between tests.
  Not for testing an adapter implementation (write-adapter) or rendering
  components (the framework skills)."
metadata:
  purpose: "Teach how to test application code against a real Silo store over memory() or the mock adapter, seeded under physical keys, driven deterministically through held calls, emitted changes, an injected clock and flush barriers, and disposed after every test, instead of mocking Silo, sleeping or sharing the application's store."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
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

Test against a real store. Swap only the adapters: `memory()` when the test needs stored values, `createMockAdapter()` when it needs to control when operations finish, fail them, or report changes from another tab.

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

Export the schema constants from the application, so tests build stores from the same declarations with different adapters. `createMockAdapter` ships in `@priemskiyyy/silo/mock`; it needs no extra package.

| `createMockAdapter` option | Effect                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------ |
| `mode: "async"`            | An `AsyncStorageAdapter`; the default is synchronous.                                            |
| `hold: true`               | Async only: every `get`, `set` and `remove` stays open until the test settles its recorded call. |
| `onCall`                   | Runs in every `get`, `set` and `remove` after it is recorded; throwing fails that operation.     |
| `observe: false`           | Drops `observe`, like a backend that reports nothing.                                            |
| `keys: false`              | Drops `keys`, so a migration that enumerates fails.                                              |
| `available: false`         | The probe answers `false`, to test a candidate list falling through.                             |

The controls carry `adapter` (list it in a storage), `store` (the backing `Map`, keyed by physical key), `calls` (every `get`, `set` and `remove` with `settle()` and `fail(error)`), `emit(change)` and `disposeCount()`.

## Core Patterns

### A store per test, seeded under physical keys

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

Persisted data lives at `${namespace}:${...scopeSegments}:${key}`: `silo:theme` with the default namespace, `acme:theme` with `namespace: "acme"`, and the migration version at `silo::version`. A synchronous store with no pending migration reads seeded values on the first `get()`, so there is nothing to await.

### Hold an asynchronous read to test the loading state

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

`settle()` applies the operation to `mock.store` and resolves it; `fail(error)` rejects it and leaves the store alone. The explicit guard matters: `mock.calls[0]?.settle()` skips silently when nothing was read and the test still passes. When the store declares migrations, the version record (`silo::version`) is read before any value, so find calls by operation and key rather than by index.

### Refuse a write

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

### Report a change from another tab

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

`emit` reports a change without touching `mock.store`; `{ key: null }` means "everything changed" and makes the store re-read. A change that arrives while a local write is in flight or queued is dropped: the local write wins.

### Move the clock, not the timers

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

Expiry reads the clock passed as `now` and is checked when a raw value arrives, so the test advances the clock and calls `reload()` to read the stored envelope again. A second store over the same adapter would not work: disposing a store disposes its adapters, and a disposed `memory()` is empty and refuses reads. `await silo.flush()` replaces every sleep: it resolves when accepted writes reached the adapter and rejects if one failed.

### Dispose every store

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

Disposal stops observers, rejects pending barriers and disposes adapters. `mock.disposeCount()` proves teardown ran; a candidate that lost its list is disposed at construction, so it reports one disposal before the test does anything.

## Common Mistakes

### HIGH: Seeding the schema key instead of the physical key

Wrong:

```ts
import { createMockAdapter } from "@priemskiyyy/silo/mock";

const mock = createMockAdapter();
mock.store.set("theme", "dark");
```

Correct: `mock.store.set("silo:theme", "dark")`. The store reads `silo:theme`, so the test sees the fallback and either fails confusingly or, worse, passes for the wrong reason when the fallback equals the expected value. Source: docs/testing.md#the-controls.

### HIGH: Importing the application's store into tests

The application's module-level store keeps its records, write queues and adapter between tests, so one test's writes leak into the next and test order changes results. Over `localStorage()` in jsdom the data also persists across tests in a file. Build a fresh store per test from the exported schema over `memory()` or the mock adapter, and dispose it. Source: docs/testing.md.

### HIGH: Asserting an asynchronous store right after construction

`expect(silo.value("theme").get()).toBe("dark")` on a `mode: "async"` mock or an IndexedDB store reads the fallback: the stored value arrives after the read settles. Await `hydrated()` (or settle the held call first), then assert. Source: docs/testing.md#read-what-was-persisted.

### HIGH: Sleeping until a write lands

`await new Promise((resolve) => setTimeout(resolve, 50))` before checking `mock.store` is slow and flaky, and passes even when the write failed. `await handle.flush()` or `await silo.flush()` resolves exactly when the writes reached the adapter and rejects when one failed. Source: docs/hydration-and-flush.md.

### MEDIUM: Mocking Silo or the framework hooks

`vi.mock("@priemskiyyy/silo-react")` returning a canned tuple tests none of hydration, status, coalescing or external changes, and drifts from the real hook signatures. A real store over `memory()` is as cheap as a mock and behaves like production. Source: docs/testing.md#choose-the-right-layer.

### MEDIUM: Expecting `memory()` to prove text encoding

`memory()` keeps structured clones, so a `Date` or a `Map` round-trips in a test that will fail against `localStorage()`, where JSON turns them into a string and `{}`. Test codecs and formats against the real text adapter in jsdom (clearing storage between tests), or against the codec directly. Source: docs/testing.md#choose-the-right-layer.

### MEDIUM: A mock-adapter store under a typed `SiloProvider`

When the application augments `Register`, `SiloProvider` accepts only stores whose storages match the registered ones. A test store over `memory()` fits when every candidate list in the application ends in `memory()`; a `createMockAdapter()` store does not, because its `native` is the mock's controls, and `tsc` rejects it. Use `memory()` stores for provider-based component tests, and pass handles from a mock store straight to the hooks when a component test needs held reads or refused writes. Source: src/mock/createMockAdapter.ts.

## Completion

- Every test builds its own store and disposes it; no test imports the application's store instance.
- Seeds and assertions on adapter contents use physical keys.
- No test sleeps or uses fake timers to wait for Silo; it awaits `flush()`, `hydrated()` or `ready()`, settles held calls, or moves `now`.
- Loading, refused-write and other-tab paths each have a test that drives them through the mock adapter.
