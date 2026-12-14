---
name: scope-values
description:
  "Use when keeping separate Silo values (@priemskiyyy/silo) per user,
  workspace, account or document: silo.scope(segment) and nested scopes,
  encoding IDs from URLs or other untrusted input, global versus workspace
  versus user preferences, deleting a user's data on sign-out with clear(),
  freeing cached records with release() when leaving a workspace or closing a
  document, the scope prop on a framework provider, and the empty-namespace
  collision. Not for the value handle API itself (silo-store) or for renaming
  keys across every user (write-migrations)."
metadata:
  purpose: "Teach how to address the same schema under per-user, per-workspace or per-document prefixes, encode untrusted segments, delete a scope's data and free its cached records at the right moment, and avoid writing scoped data to the root before an ID exists."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
sources:
  - src/utils/Silo.ts
  - src/types/SiloScope.ts
  - src/utils/internal/Keyspace.ts
  - src/utils/internal/values/SiloValues.ts
  - priemskiyyy/silo:docs/scopes.md
  - priemskiyyy/silo:docs/recipes.md
requires:
  - silo-store
---

# Per-user and per-document values with scopes

Read silo-store first: a scope hands out the same value handles under a key prefix.

A scope reuses the store's schema and adapters and adds path segments to every physical key: `silo.scope("users:42").value("theme")` is stored at `silo:users:42:theme`. Every distinct address has its own cached record, which lives until its scope is released or the store is disposed.

## Setup

```ts
import { silo } from "src/silo";

const userId = "42";
const account = silo.scope(`users:${encodeURIComponent(userId)}`);

account.value("theme").set("dark"); // silo:users:42:theme
silo.value("theme").get(); // "light": the root is untouched
account.value("secure.token").get(); // keys of every storage, same addressing
```

A scope carries `value`, `scope`, `clear` and `release`. `status`, `ready`, `flush`, `native`, `diagnostics` and `dispose` stay on the store, which is itself the root scope. `SiloScope<TStorages>` is the scope's type.

| Call              | Does                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------- |
| `scope(segment)`  | A child scope. Colons separate segments: `scope("a:b")` is `scope("a").scope("b")`.     |
| `value(key)`      | The memoized handle at this scope. Starts hydration like `silo.value(key)`.             |
| `await clear()`   | Removes every key the current schema declares, at exactly this scope, in every storage. |
| `await release()` | Waits for writes in this scope and its descendants, then frees their cached records.    |

## Core Patterns

### Keep global, workspace and user values side by side

```ts
import { silo } from "src/silo";

export const preferences = (workspaceId: string, userId: string) => {
  const workspace = silo
    .scope("workspaces")
    .scope(encodeURIComponent(workspaceId));
  const user = silo.scope("users").scope(encodeURIComponent(userId));
  const member = workspace.scope("users").scope(encodeURIComponent(userId));

  return {
    global: silo.value("theme"),
    workspace: workspace.value("theme"),
    user: user.value("theme"),
    member: member.value("theme"),
  };
};
```

These are four independent values. A scoped value with nothing stored reads the schema's fallback; it never reads the parent scope's value. If the UI needs "member preference, else workspace, else global", compute that from the handles yourself. Calling `scope()` again is cheap: scope objects are new each call, but the handles behind them are the same records.

### Encode segments that come from data

```ts
import { silo } from "src/silo";

export const documentScope = (documentId: string) =>
  silo.scope(`docs:${encodeURIComponent(documentId)}`);
```

Scope names are validated only for being non-empty. An ID containing `:` adds segments, so `"7:users:9"` from a URL addresses another scope's keys. Encode anything a user, a URL or a server response controls.

### Sign out: delete the data, then free the records

```ts
// src/signOut.ts
import { silo } from "src/silo";

export const signOut = async (userId: string) => {
  const account = silo.scope(`users:${encodeURIComponent(userId)}`);

  await account.clear();
  await account.release();
};
```

Run it after the signed-out user's screens have unmounted: call it from the sign-out handler, or, when a session can also end elsewhere (expiry, another tab), from the auth client's own sign-out event, subscribed once at the app entry (see Common Mistakes). `clear()` removes what the current schema declares at exactly that scope across every storage and resolves when the deletions reached every backend; it does not read values first. It does not touch child scopes (`users:42:docs:7`) or keys an older schema wrote there: remove those with their own `clear()` or in a migration. `release()` then frees the records of the scope and all its descendants.

### Release a scope when its consumers are gone

```ts
import { silo } from "src/silo";

export const closeDocument = async (documentId: string) => {
  await silo.scope(`docs:${encodeURIComponent(documentId)}`).release();
};
```

Records are cached until released, and unsubscribing does not release them, so an application that visits many workspaces or documents grows until it releases. `release()` waits for pending writes (including ones accepted while it waits), then frees the records without deleting stored data or touching adapters. A failed write rejects it and keeps the records for recovery. Afterwards the old handles keep their last snapshot, stop notifying and ignore writes, and a pending `hydrated()` rejects. The scope object stays usable: `value(key)` creates a fresh record and hydrates it from storage. `await silo.release()` frees every cached record while keeping the store alive.

### Scope a component tree with the provider

```tsx
import { SiloProvider } from "@priemskiyyy/silo-react";
import type { PropsWithChildren } from "react";
import { silo } from "src/silo";

type WorkspaceProps = PropsWithChildren<{ userId: string }>;

export const Workspace = ({ userId, children }: WorkspaceProps) => (
  <SiloProvider silo={silo} scope={`users:${encodeURIComponent(userId)}`}>
    {children}
  </SiloProvider>
);
```

Key-based hooks below the provider read under its scope, and changing the `scope` prop re-points them without remounting. `useScope()` returns that scope for `clear()` and `release()`. The Vue, Solid and Svelte providers take the same `scope` prop. Bindings unsubscribe on unmount; they never clear or release. Handles passed to hooks directly (`useValue(workspace.value("theme"))`) ignore the provider's scope.

## Common Mistakes

### CRITICAL: Untrusted IDs as raw segments

Wrong:

```ts
import { silo } from "src/silo";

export const workspaceTheme = (workspaceIdFromUrl: string) =>
  silo.scope(`workspaces:${workspaceIdFromUrl}`).value("theme");
```

Correct:

```ts
import { silo } from "src/silo";

export const workspaceTheme = (workspaceIdFromUrl: string) =>
  silo
    .scope(`workspaces:${encodeURIComponent(workspaceIdFromUrl)}`)
    .value("theme");
```

`:` is the segment separator, so an ID like `7:users:9` reads and writes another scope's values. Source: docs/scopes.md#a-segment-may-contain-the-separator.

### HIGH: Writing scoped values before the ID exists

Wrong: `<SiloProvider silo={silo} scope={user === undefined ? undefined : \`users:${user.id}\`}>`with editable components rendered before sign-in finishes. An`undefined` scope selects the root, so those components read and write the shared root values, and the signed-in user's values later appear empty. Mount scoped consumers only once the ID is known, and keep pre-ID edits in local component state. Source: docs/scopes.md#in-react.

### HIGH: Sign-out that only releases

`release()` frees memory and leaves every stored value on the device: the signed-out user's drafts and tokens stay readable to the next person using it. Call `clear()` for the data, then `release()` for the records. `clear()` covers only the current schema at exactly that scope; child scopes need their own `clear()`, and keys from older schemas need a migration. Source: docs/scopes.md#clear.

### HIGH: Clearing or releasing a scope from an effect

Wrong:

```tsx
import { useValue } from "@priemskiyyy/silo-react";
import { useEffect } from "react";
import { signOut } from "src/signOut";

type SignOutCleanupProps = { userId: string };

export const SignOutCleanup = ({ userId }: SignOutCleanupProps) => {
  const [user] = useValue("user");

  useEffect(() => {
    if (user === undefined) {
      signOut(userId).catch(console.error);
    }
  }, [user, userId]);

  return null;
};
```

Correct:

```ts
import { signOut } from "src/signOut";

declare const auth: {
  onSignOut: (listener: (userId: string) => void) => () => void;
};

export const stopSignOutCleanup = auth.onSignOut((userId) => {
  signOut(userId).catch((cause: unknown) => {
    console.error("The signed-out account could not be cleared", cause);
  });
});
```

The effect acts one render and commit after the change, runs once per mounted copy, and never runs when the component unmounted together with the signed-in screens, which is exactly what a sign-out does. An effect cleanup that releases a workspace's scope has the same flaw, and in StrictMode development, or when an `<Activity>` boundary hides the tree, it releases a scope whose consumers are still mounted. Subscribe once at the app entry to the source that knows the session ended, or call `signOut` from the handler that ends it; release a workspace's scope in the navigation handler that leaves it. Source: docs/scopes.md#release.

### HIGH: Releasing while components still use the handles

A released record's handles go inactive: they keep showing the last snapshot, ignore `set()` without an error and stop notifying, so edits made in a still-mounted editor are silently lost. Release after the scope's consumers have unmounted, for example in the navigation handler after the route changed. Source: docs/scopes.md#release.

### HIGH: Never releasing per-document scopes

Opening hundreds of documents in one session keeps a record, a snapshot and a write queue for every key reached in each one. Release a document's scope when its editor closes and a workspace's scope when the user switches away. Source: docs/scopes.md#cached-handles.

### MEDIUM: Expecting a scoped value to inherit from its parent

`silo.scope("users:42").value("theme").get()` reads the schema fallback when the user stored nothing, not the global `theme`. Compute the precedence from separate handles. Source: docs/scopes.md#global-workspace-and-user-values-together.

### MEDIUM: An empty namespace with scopes

With `namespace: ""`, `scope("a").value("b")` and another store's root key `b` under namespace `"a"` both land on `a:b`, and nothing detects it. Keep the default namespace, or a distinct one, on any storage that uses scopes. Source: docs/scopes.md#do-not-mix-an-empty-namespace-with-scopes.

## Completion

- Every segment built from an ID passes through `encodeURIComponent`.
- Sign-out runs `clear()` then `release()` on the account scope after its screens unmount, and devtools (or `silo.native`) shows no keys left under that prefix for the current schema.
- Leaving a workspace or closing a document releases its scope; the devtools record list shrinks accordingly.
- No scoped consumer renders while its ID is still unknown.
