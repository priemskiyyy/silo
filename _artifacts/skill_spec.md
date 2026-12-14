# Silo skill spec

Silo declares stored values once with a schema and a fallback, reads them synchronously from a cache that hydrates from any storage adapter, writes through coalesced writes, and renders them with typed bindings for React, Vue, Solid and Svelte. The skills teach agents to hold handles and subscriptions instead of copied values, to wait for hydration and flush where it matters, to keep stored data readable across schema and adapter changes, and to wire adapters the way their backends behave.

## Domains

| Domain                        | Description                                                                                                       | Skills                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Declaring values and storages | Stored values with schemas, codecs, fallbacks and expiry, and the storages and candidate adapters that hold them. | declare-values, configure-storages                                                       |
| Reading and writing values    | Value handles, subscriptions, hydration, flush, failures, scopes and the store's lifecycle.                       | silo-store, scope-values                                                                 |
| Values in components          | The React, Vue, Solid and Svelte bindings over one store.                                                         | react-values, vue-values, solid-values, svelte-values                                    |
| Evolving stored data          | Migrations between schema versions and adoption over existing persistence code.                                   | write-migrations, migrate-to-silo                                                        |
| Storage adapters              | Adapters for a backend, existing or new, and the bridge that adds live updates.                                   | write-adapter, indexeddb-adapter, search-params-adapter, http-adapter, simulcast-adapter |
| Testing                       | Tests for code that reads and writes values, with the mock and memory adapters.                                   | test-silo                                                                                |
| Inspecting the store          | Seeing storages, records and events during development.                                                           | silo-devtools                                                                            |

## Skill Inventory

| Skill                 | Type      | Domain             | Package                         | Failure modes |
| --------------------- | --------- | ------------------ | ------------------------------- | ------------- |
| declare-values        | core      | declaring          | packages/core                   | 7             |
| configure-storages    | core      | declaring          | packages/core                   | 7             |
| silo-store            | core      | values             | packages/core                   | 9             |
| scope-values          | core      | values             | packages/core                   | 7             |
| write-migrations      | core      | data-evolution     | packages/core                   | 8             |
| migrate-to-silo       | core      | data-evolution     | packages/core                   | 5             |
| write-adapter         | core      | adapters           | packages/core                   | 8             |
| test-silo             | core      | testing            | packages/core                   | 7             |
| react-values          | framework | framework-bindings | packages/react                  | 8             |
| vue-values            | framework | framework-bindings | packages/vue                    | 6             |
| solid-values          | framework | framework-bindings | packages/solid                  | 7             |
| svelte-values         | framework | framework-bindings | packages/svelte                 | 7             |
| indexeddb-adapter     | core      | adapters           | packages/adapters/indexeddb     | 6             |
| search-params-adapter | core      | adapters           | packages/adapters/search-params | 6             |
| http-adapter          | core      | adapters           | packages/adapters/http          | 6             |
| simulcast-adapter     | core      | adapters           | packages/adapters/simulcast     | 5             |
| silo-devtools         | core      | tooling            | packages/devtools               | 4             |

## Failure Mode Inventory

### declare-values (7 failure modes)

| #   | Mistake                                                    | Priority | Source                                                             |
| --- | ---------------------------------------------------------- | -------- | ------------------------------------------------------------------ |
| 1   | Seeding defaults with `set()` at startup                   | CRITICAL | docs/hydration-and-flush.md#hydrated, docs/defaults-and-removal.md |
| 2   | Type-only declarations for data others write               | HIGH     | docs/schema-and-codecs.md#validating-with-a-standard-schema        |
| 3   | A `Date`, `Map` or `Set` on a text adapter without a codec | HIGH     | docs/schema-and-codecs.md#what-survives-a-round-trip               |
| 4   | A transform whose output fails the schema                  | HIGH     | docs/schema-and-codecs.md#validating-with-a-standard-schema        |
| 5   | Asynchronous validators                                    | MEDIUM   | src/utils/value.ts                                                 |
| 6   | Removing `expires` from a key that has data                | MEDIUM   | docs/ttl.md#adding-expiry-is-not-a-breaking-change                 |
| 7   | A `null` fallback on a nullable key                        | MEDIUM   | docs/defaults-and-removal.md#null-is-an-ordinary-value             |

### configure-storages (7 failure modes)

| #   | Mistake                                                 | Priority | Source                                                                  |
| --- | ------------------------------------------------------- | -------- | ----------------------------------------------------------------------- |
| 1   | A lone browser adapter                                  | HIGH     | src/utils/internal/adapter/AcquiredStorages.ts                          |
| 2   | Calling the DOM global after importing the adapter      | HIGH     | docs/adapters.md#localstorage-and-sessionstorage-shadow-the-dom-globals |
| 3   | Writing around the store                                | HIGH     | docs/native-access.md#what-a-native-write-bypasses                      |
| 4   | Two storages with the same namespace on one medium      | HIGH     | docs/storages.md#isolate-storages-that-share-a-backend                  |
| 5   | Expecting `memory()` to catch an IndexedDB open failure | HIGH     | docs/adapters.md#candidate-lists-and-available                          |
| 6   | An asynchronous candidate in a first-frame storage      | MEDIUM   | docs/sync-vs-async.md#the-list-decides-the-mode                         |
| 7   | Changing `format` or `namespace` over existing data     | MEDIUM   | docs/adapters.md#text-formats, docs/storages.md                         |

### silo-store (9 failure modes)

| #   | Mistake                                                       | Priority | Source                                              |
| --- | ------------------------------------------------------------- | -------- | --------------------------------------------------- |
| 1   | One store shared by server requests                           | CRITICAL | docs/server-rendering.md                            |
| 2   | Read-modify-write before hydration on an asynchronous storage | CRITICAL | docs/hydration-and-flush.md#hydrated                |
| 3   | Copying `get()` into a variable or polling it                 | HIGH     | docs/reactive-values.md                             |
| 4   | Expecting `subscribe` to replay or pass the value             | HIGH     | src/types/ObservableValue.ts                        |
| 5   | Mutating a stored value                                       | HIGH     | docs/reactive-values.md#stored-values-are-immutable |
| 6   | Catching errors around `set()`                                | HIGH     | docs/errors-and-recovery.md                         |
| 7   | Treating `hydrated()` as success                              | HIGH     | docs/hydration-and-flush.md#hydrated                |
| 8   | Constructing the store more than once                         | HIGH     | docs/silo.md#one-store-per-application              |
| 9   | Disposing without flushing                                    | MEDIUM   | docs/hydration-and-flush.md#before-disposing        |

### scope-values (7 failure modes)

| #   | Mistake                                             | Priority | Source                                                   |
| --- | --------------------------------------------------- | -------- | -------------------------------------------------------- |
| 1   | Untrusted IDs as raw segments                       | CRITICAL | docs/scopes.md#a-segment-may-contain-the-separator       |
| 2   | Writing scoped values before the ID exists          | HIGH     | docs/scopes.md#in-react                                  |
| 3   | Sign-out that only releases                         | HIGH     | docs/scopes.md#clear                                     |
| 4   | Releasing while components still use the handles    | HIGH     | docs/scopes.md#release                                   |
| 5   | Never releasing per-document scopes                 | HIGH     | docs/scopes.md#cached-handles                            |
| 6   | Expecting a scoped value to inherit from its parent | MEDIUM   | docs/scopes.md#global-workspace-and-user-values-together |
| 7   | An empty namespace with scopes                      | MEDIUM   | docs/scopes.md#do-not-mix-an-empty-namespace-with-scopes |

### write-migrations (8 failure modes)

| #   | Mistake                                                                 | Priority | Source                                           |
| --- | ----------------------------------------------------------------------- | -------- | ------------------------------------------------ |
| 1   | A step that is not safe to rerun                                        | CRITICAL | docs/migrations.md#the-concurrency-ceiling-named |
| 2   | An inline `async` step on synchronous storages                          | HIGH     | src/utils/internal/migrations/Migrations.ts      |
| 3   | Deleting old steps                                                      | HIGH     | docs/migrations.md                               |
| 4   | Treating raw values as decoded                                          | HIGH     | docs/migrations.md#keys-inside-a-migration       |
| 5   | Retrying after a failed migration on the same store                     | HIGH     | docs/migrations.md#failure-semantics             |
| 6   | The URL storage as the default storage                                  | MEDIUM   | docs/adapters.md#traps                           |
| 7   | Changing the namespace or key mapping without a plan for the checkpoint | MEDIUM   | docs/migrations.md#the-lifecycle                 |
| 8   | `keys()` on an adapter that cannot list                                 | MEDIUM   | src/utils/internal/migrations/MigrationStore.ts  |

### migrate-to-silo (5 failure modes)

| #   | Mistake                                         | Priority | Source                                                                           |
| --- | ----------------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| 1   | Declaring the old names without moving the data | CRITICAL | src/utils/internal/Keyspace.ts                                                   |
| 2   | Reading plain text through the JSON format      | CRITICAL | src/generators/createTextStorageAdapter.ts, docs/migrations.md#failure-semantics |
| 3   | Keeping `setItem` calls next to the store       | HIGH     | docs/native-access.md#what-a-native-write-bypasses                               |
| 4   | Keeping a hand-written `storage` listener       | HIGH     | docs/external-observation.md                                                     |
| 5   | Seeding values from the old keys at startup     | MEDIUM   | docs/migrations.md                                                               |

### write-adapter (8 failure modes)

| #   | Mistake                                                    | Priority | Source                                                                        |
| --- | ---------------------------------------------------------- | -------- | ----------------------------------------------------------------------------- |
| 1   | A mode that does not match every operation                 | CRITICAL | src/testing/testStorageAdapter.ts, src/generators/createTextStorageAdapter.ts |
| 2   | Swallowing write failures                                  | HIGH     | docs/writing-an-adapter.md#rules                                              |
| 3   | Touching the platform at import or in the factory          | HIGH     | docs/writing-an-adapter.md#rules                                              |
| 4   | Caching, deduplicating or coalescing writes in the adapter | HIGH     | docs/writing-an-adapter.md#rules                                              |
| 5   | Closing what the application owns in `dispose()`           | HIGH     | docs/writing-an-adapter.md#rules                                              |
| 6   | Rewriting keys                                             | MEDIUM   | docs/writing-an-adapter.md#rules                                              |
| 7   | Echoing the adapter's own writes later                     | MEDIUM   | docs/writing-an-adapter.md#what-self-suppression-means                        |
| 8   | Answering `null` for an absent key from a structured `get` | MEDIUM   | src/types/StorageAdapterShape.ts                                              |

### test-silo (7 failure modes)

| #   | Mistake                                                  | Priority | Source                                  |
| --- | -------------------------------------------------------- | -------- | --------------------------------------- |
| 1   | Seeding the schema key instead of the physical key       | HIGH     | docs/testing.md#the-controls            |
| 2   | Importing the application's store into tests             | HIGH     | docs/testing.md                         |
| 3   | Asserting an asynchronous store right after construction | HIGH     | docs/testing.md#read-what-was-persisted |
| 4   | Sleeping until a write lands                             | HIGH     | docs/hydration-and-flush.md             |
| 5   | Mocking Silo or the framework hooks                      | MEDIUM   | docs/testing.md#choose-the-right-layer  |
| 6   | Expecting `memory()` to prove text encoding              | MEDIUM   | docs/testing.md#choose-the-right-layer  |
| 7   | A mock-adapter store under a typed `SiloProvider`        | MEDIUM   | src/mock/createMockAdapter.ts           |

### react-values (8 failure modes)

| #   | Mistake                                            | Priority | Source                                           |
| --- | -------------------------------------------------- | -------- | ------------------------------------------------ |
| 1   | Copying a value into component state               | HIGH     | docs/react.md#usevalue                           |
| 2   | Constructing or disposing the store in a component | HIGH     | docs/react.md#siloprovider                       |
| 3   | Mutating the previous value in an updater          | HIGH     | docs/react.md#usevalue                           |
| 4   | Gating server-rendered markup on `useValue` alone  | HIGH     | docs/server-rendering.md                         |
| 5   | Missing the `Register` augmentation                | HIGH     | src/types/Register.ts                            |
| 6   | Storing a function through the setter              | MEDIUM   | docs/react.md#usevalue                           |
| 7   | Key-based hooks outside a provider                 | MEDIUM   | src/hooks/useValue.ts                            |
| 8   | Passing the store from a Server Component          | MEDIUM   | docs/server-rendering.md#react-server-components |

### vue-values (6 failure modes)

| #   | Mistake                                            | Priority | Source                                         |
| --- | -------------------------------------------------- | -------- | ---------------------------------------------- |
| 1   | Copying a value into a `ref`                       | HIGH     | docs/vue.md#read-and-write                     |
| 2   | Calling composables outside `setup`                | HIGH     | src/composables/internal/useObservableValue.ts |
| 3   | Storage-dependent markup in server-rendered HTML   | HIGH     | docs/vue.md#server-rendering                   |
| 4   | Treating `useSilo()` or `useScope()` as the store  | MEDIUM   | src/composables/useSilo.ts                     |
| 5   | Constructing or disposing the store in a component | MEDIUM   | docs/vue.md#shared-api                         |
| 6   | Augmenting the wrong module                        | MEDIUM   | src/types/Register.ts                          |

### solid-values (7 failure modes)

| #   | Mistake                                            | Priority | Source                                        |
| --- | -------------------------------------------------- | -------- | --------------------------------------------- |
| 1   | Reading an accessor once in the component body     | HIGH     | src/primitives/internal/useObservableValue.ts |
| 2   | Copying a value into a signal                      | HIGH     | docs/solid.md#read-and-write                  |
| 3   | Primitives outside a reactive owner                | HIGH     | src/primitives/useValue.ts                    |
| 4   | Storage-dependent markup in server-rendered HTML   | HIGH     | docs/solid.md#server-rendering                |
| 5   | Treating `useSilo()` or `useScope()` as the store  | MEDIUM   | src/primitives/useSilo.ts                     |
| 6   | Storing a function through the setter              | MEDIUM   | docs/solid.md#read-and-write                  |
| 7   | Constructing or disposing the store in a component | MEDIUM   | docs/solid.md#shared-api                      |

### svelte-values (7 failure modes)

| #   | Mistake                                            | Priority | Source                           |
| --- | -------------------------------------------------- | -------- | -------------------------------- |
| 1   | Destructuring `current`                            | HIGH     | docs/svelte.md#read-and-write    |
| 2   | Copying a value into `$state`                      | HIGH     | docs/svelte.md#read-and-write    |
| 3   | Utilities outside component initialization         | HIGH     | src/utilities/useValue.svelte.ts |
| 4   | Storage-dependent markup in server-rendered HTML   | HIGH     | docs/svelte.md#server-rendering  |
| 5   | A key captured from a prop at initialization       | MEDIUM   | docs/svelte.md#read-and-write    |
| 6   | Treating `useSilo()` or `useScope()` as the store  | MEDIUM   | src/utilities/useSilo.ts         |
| 7   | Constructing or disposing the store in a component | MEDIUM   | docs/svelte.md#shared-api        |

### indexeddb-adapter (6 failure modes)

| #   | Mistake                                                        | Priority | Source                                         |
| --- | -------------------------------------------------------------- | -------- | ---------------------------------------------- |
| 1   | Expecting `memory()` to catch an open failure                  | HIGH     | docs/recipes.md#check-indexeddb-before-startup |
| 2   | Pointing Silo at an existing database without its object store | HIGH     | docs/adapters.md#indexeddb                     |
| 3   | Pinning `version`                                              | HIGH     | docs/adapters.md#indexeddb                     |
| 4   | Read-modify-write before hydration                             | HIGH     | docs/hydration-and-flush.md#hydrated           |
| 5   | Expecting observation to see every writer                      | MEDIUM   | src/indexedDb.ts                               |
| 6   | IndexedDB in a first-frame storage                             | MEDIUM   | docs/sync-vs-async.md                          |

### search-params-adapter (6 failure modes)

| #   | Mistake                                       | Priority | Source                         |
| --- | --------------------------------------------- | -------- | ------------------------------ |
| 1   | URL parameters without a schema and fallback  | HIGH     | docs/adapters.md#search-params |
| 2   | The URL as the default storage                | HIGH     | docs/adapters.md#search-params |
| 3   | Expecting router navigations to update values | HIGH     | src/searchParams.ts            |
| 4   | Quoted strings in hand-read links             | MEDIUM   | docs/adapters.md#text-formats  |
| 5   | A router that rewrites the whole query string | MEDIUM   | docs/adapters.md#search-params |
| 6   | Expecting server-rendered URL values          | MEDIUM   | src/searchParams.ts            |

### http-adapter (6 failure modes)

| #   | Mistake                                       | Priority | Source                          |
| --- | --------------------------------------------- | -------- | ------------------------------- |
| 1   | Rows that are not scoped to the user          | CRITICAL | docs/adapters.md#http           |
| 2   | Answering absent keys with anything but `404` | HIGH     | src/http.ts                     |
| 3   | Headers captured once                         | HIGH     | src/types/HttpAdapterOptions.ts |
| 4   | Parsing keys as paths or logical names        | HIGH     | src/http.ts                     |
| 5   | Expecting other devices' writes to appear     | MEDIUM   | docs/adapters.md#http           |
| 6   | A custom `format` the server does not speak   | MEDIUM   | docs/adapters.md#http           |

### simulcast-adapter (5 failure modes)

| #   | Mistake                                                 | Priority | Source                            |
| --- | ------------------------------------------------------- | -------- | --------------------------------- |
| 1   | Publishing logical keys or decoded values               | HIGH     | docs/adapters.md#simulcast-bridge |
| 2   | Assuming reconnects replay what was missed              | HIGH     | docs/adapters.md#simulcast-bridge |
| 3   | Two announcers for one write                            | MEDIUM   | docs/adapters.md#simulcast-bridge |
| 4   | Expecting `dispose()` to disconnect the realtime client | MEDIUM   | docs/adapters.md#simulcast-bridge |
| 5   | Relying on `publish` for durability                     | MEDIUM   | src/simulcast.ts                  |

### silo-devtools (4 failure modes)

| #   | Mistake                                  | Priority | Source                                        |
| --- | ---------------------------------------- | -------- | --------------------------------------------- |
| 1   | Shipping the inspector to production     | HIGH     | docs/devtools.md#mount-it                     |
| 2   | The React component outside a provider   | MEDIUM   | src/react.ts                                  |
| 3   | Trusting redaction with real data        | MEDIUM   | docs/devtools.md#record-events                |
| 4   | Reading a missing record as missing data | MEDIUM   | docs/devtools.md#inspect-storages-and-records |

## Tensions

| Tension                             | Skills                                                         | Agent implication                                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Optimistic writes versus durability | silo-store ↔ http-adapter ↔ indexeddb-adapter                  | An agent that shows "saved" right after `set()`, or wraps it in try/catch, reports success for writes the server or the browser refused.       |
| First frame versus capacity         | configure-storages ↔ indexeddb-adapter ↔ search-params-adapter | Adding IndexedDB to a theme storage brings back the fallback flash, and putting large data in localStorage hits the quota as write errors.     |
| Server rendering across bindings    | react-values ↔ vue-values ↔ solid-values ↔ svelte-values       | Carrying the React gating habit to the other bindings still produces hydration mismatches unless storage-dependent markup renders after mount. |
| Who announces a write               | http-adapter ↔ simulcast-adapter                               | Announcing from both doubles every change on other devices, and subscribers that are not safe to repeat run twice.                             |

## Cross-References

| From               | To                | Reason                                                                                        |
| ------------------ | ----------------- | --------------------------------------------------------------------------------------------- |
| silo-store         | silo-devtools     | The status, records and events a handle produces are what the inspector shows.                |
| declare-values     | write-migrations  | Changing the shape of a key that already holds data needs a migration step.                   |
| configure-storages | write-migrations  | Changing a format, namespace or key mapping over existing data needs a migration.             |
| migrate-to-silo    | write-migrations  | Legacy keys move into Silo through migration steps.                                           |
| write-adapter      | test-silo         | A new adapter is verified with the conformance suite, and code over it with the mock adapter. |
| http-adapter       | simulcast-adapter | The HTTP adapter cannot observe other devices; the bridge adds live updates.                  |
| scope-values       | silo-store        | Scoped handles follow the same subscription, hydration and flush rules.                       |

## Subsystems & Reference Candidates

| Skill              | Subsystems                                      | Reference candidates                                                                                                                          |
| ------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| silo-store         | value handles, store status, diagnostics        | errors (references/errors.md), reload and migrations (references/reload-and-migrations.md), server rendering (references/server-rendering.md) |
| react-values       | hooks, provider, scopes, component tests        | scopes and handles (references/scopes.md), testing components (references/testing.md)                                                         |
| configure-storages | every shipped adapter (one table row each)      | one reference per adapter once the planned adapter skills exist                                                                               |
| test-silo          | memory adapter, mock adapter, conformance suite | none                                                                                                                                          |
| write-adapter      | text and structured generators, conformance     | structured backends (references/structured-backend.md)                                                                                        |

## Remaining Gaps

| Skill                              | Question                                                   | Status |
| ---------------------------------- | ---------------------------------------------------------- | ------ |
| cookie-adapter                     | Write the cookie adapter skill.                            | open   |
| chrome-storage-adapter             | Write the chrome-storage adapter skill.                    | open   |
| async-storage-adapter              | Write the async-storage adapter skill.                     | open   |
| mmkv-adapter                       | Write the mmkv adapter skill.                              | open   |
| expo-secure-store-adapter          | Write the expo-secure-store adapter skill.                 | open   |
| react-native-keychain-adapter      | Write the react-native-keychain adapter skill.             | open   |
| capacitor-preferences-adapter      | Write the capacitor-preferences adapter skill.             | open   |
| icloud-adapter                     | Write the icloud adapter skill.                            | open   |
| electron-store-adapter             | Write the electron-store adapter skill.                    | open   |
| tauri-store-adapter                | Write the tauri-store adapter skill.                       | open   |
| json-file-adapter                  | Write the json-file adapter skill.                         | open   |
| sqlite-adapter                     | Write the sqlite adapter skill.                            | open   |
| redis-adapter                      | Write the redis adapter skill.                             | open   |
| unstorage-adapter                  | Write the unstorage adapter skill.                         | open   |
| cloudflare-kv-adapter              | Write the cloudflare-kv adapter skill.                     | open   |
| cloudflare-durable-objects-adapter | Write the cloudflare-durable-objects adapter skill.        | open   |
| vue-values                         | Check Vue and Svelte single-file component examples in CI. | open   |
| silo-devtools                      | Exercise the inspector's interface claims in a browser.    | open   |

## Recommended Skill File Structure

- **Core skills:** declare-values, configure-storages, silo-store, scope-values, write-migrations, migrate-to-silo, write-adapter, test-silo, indexeddb-adapter, search-params-adapter, http-adapter, simulcast-adapter, silo-devtools
- **Framework skills:** react-values, vue-values, solid-values, svelte-values
- **Planned adapter skills:** the sixteen adapters listed under Remaining Gaps
- **Reference files:** silo-store (errors, server rendering)

## Composition Opportunities

| Library                                                   | Integration points                                                            | Composition skill needed?        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------- |
| Simulcast                                                 | Live updates through @priemskiyyy/silo-simulcast and a RealtimeClient channel | no, covered by simulcast-adapter |
| TanStack Devtools                                         | siloDevtoolsPlugin in a TanStack pane                                         | no, covered by silo-devtools     |
| Zod, Valibot, ArkType and other Standard Schema libraries | `value({ schema })` declarations                                              | no, covered by declare-values    |

## Coverage and batch history

### Batch 1: 2026-12-13, @priemskiyyy/silo 0.1.1 and the other packages 0.1.0, source revision 91b16c4

- **Scope:** 17 skills across core (8), the four bindings, the IndexedDB, search params, HTTP and simulcast adapters, and devtools. The local-storage, session-storage and memory adapters are taught inside configure-storages, migrate-to-silo and test-silo rather than in skills of their own, because their behavior is the default the core skills already describe. The other sixteen adapters are planned entries.
- **Sources:** every claim was read against the package sources and docs. The riskiest behaviors were also run against the built packages before they were written down: a pending write superseding a pending read, `hydrated()` resolving after a failed read, `flush()` rejecting until a newer write lands, `clear()` and `release()` scope semantics, the `AggregateError` when no candidate initializes, the closed migration gate, moving plain-text legacy keys, IndexedDB `NotFoundError`, `VersionError` and `DataCloneError`, search params quoting and `pushState`, the HTTP contract (404, 204, 401) and simulcast publication handling.
- **Decisions:**
  - Prerequisites in another package use the consumer form `@priemskiyyy/silo#<skill>` (or `@priemskiyyy/silo-http#http-adapter`), because `requires` resolves bare names within the owning package only.
  - Solid examples carry `/** @jsxImportSource solid-js */`, and the skill says once that a Solid project sets this in tsconfig instead.
  - Svelte single-file examples import with relative paths (`./silo`) because SvelteKit's `$lib` alias is not a given; ts examples keep the repository's `src/` style.
  - Wrong-pattern examples that need a platform or SDK the reader may lack are marked `no-check` (4 fences); every correct pattern is checked.
  - Intent's built-in example check resolves workspace packages to their `src/` entries, whose internal `src/` alias imports do not resolve under its compiler options, so most library types degrade to `any` there (a misspelled key passed it). The strict harness below, against the built declarations, is the check these skills rely on. One Svelte example was rewritten so that it also passes Intent's degraded check without weakening it.
- **Checks:**
  - `intent maintainer validate`: 17 skill files pass.
  - Every ts and tsx fence (116) compiled under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax` against the built workspace declarations, with each binding's `Register` augmentation; 0 diagnostics. Mutations (a misspelled key, import, option and property) were each reported.
  - The 2 Vue and 4 Svelte single-file fences passed vue-tsc and svelte-check (0 errors, 0 warnings); a misspelled import and key were reported for both.
  - The executable examples ran under vitest: test-silo (6 tests), write-adapter's conformance run (30 passed, 1 skipped observation block without `externalWrite`), write-migrations (1) and react-values' component test in jsdom (1). Separate probes (32 tests in 9 files) confirmed the behaviors listed under Sources.
  - An independent review of every claim against the sources reported 18 findings. All 18 held up against the sources (five were also reproduced under vitest) and were fixed: a synchronous `set()` writes inside the call; `dispose()` may still land the write in flight; an undecodable outside change keeps the value and reports `read`; after a failed migration a value set anyway stays on screen; checkpoints are saved per step; native writes reach the store when the adapter observes them; `icloud()` hears only other devices; the mock's `hold` and `onCall` cover `get`, `set` and `remove` only; `memory()` keeps clones; the expiry example passed without testing expiry because it read through a disposed adapter (rewritten and mutation-checked); a synchronous text `read` that returns a promise reads every key as absent; scope release does not match physical keys; any `2xx` answers an HTTP `GET`; amber in the devtools means memory won, not why; two storages with one namespace compose the same keys; `outside dropped` also covers undecodable changes; released records leave the record list; the search params channel keeps the path it opened with. None were rejected. Checking the run-twice migration advice while fixing these showed the same disposed-adapter trap, so it now says to construct the second store before disposing the first. The docs commit corrects the same claims in docs/ (adapters, devtools, errors-and-recovery, migrations, testing, troubleshooting), the http and search-params READMEs and three JSDoc comments, plus the claim found while authoring that the last candidate is taken regardless: when no candidate initializes, the constructor throws an `AggregateError`.
- **Remaining work:** the planned adapter skills; Vue and Svelte single-file checks in CI; a browser pass over the devtools interface claims.
