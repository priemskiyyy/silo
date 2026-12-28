---
name: scope-values
description: "Use when keeping separate values per user, workspace or document with @priemskiyyy/silo: building a scope from an ID that came from a URL or a server, showing global, workspace and user preferences side by side, deleting a user's data on sign-out, freeing memory when the user leaves a workspace or closes a document, and scoping a component tree. Not for the value handle itself (silo-store) or renaming keys for every user (write-migrations)."
metadata:
  purpose: "Teach how to address the same schema under per-user, per-workspace or per-document prefixes, encode untrusted segments, delete a scope's data and free its cached records at the right moment, and avoid writing scoped data to the root before an ID exists."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.2"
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

## Rules

- Encode every segment that comes from data with `encodeURIComponent` (see Encode segments that come from data).
- On sign-out, clear the account scope, then release it (see Delete a user's data on sign-out).
- Start sign-out cleanup from the sign-out handler or the auth client's sign-out event, never from an effect (see Common Mistakes: Clearing or releasing a scope from an effect).
- Release a scope only after its consumers have unmounted (see Free memory when a workspace or document closes).
- Mount scoped consumers only once the ID is known (see Common Mistakes: Writing scoped values before the ID exists).
- A scoped value never inherits from its parent; compute precedence from separate handles (see Show global, workspace and user values side by side).

A scope reuses the store's schema and adapters and adds path segments to every physical key. `silo.scope("users:42").value("theme")` is stored at `silo:users:42:theme`. Every distinct address has its own cached record, which lives until its scope is released or the store is disposed.

## Setup

```ts
import { silo } from "src/silo";

const userId = "42";
const account = silo.scope(`users:${encodeURIComponent(userId)}`);

account.value("theme").set("dark"); // silo:users:42:theme
silo.value("theme").get(); // "light": the root is untouched
account.value("secure.token").get(); // keys of every storage, same addressing
```

A scope has four members:

| Call              | Does                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------- |
| `scope(segment)`  | A child scope. Colons separate segments: `scope("a:b")` is `scope("a").scope("b")`.     |
| `value(key)`      | The memoized handle at this scope. Starts hydration like `silo.value(key)`.             |
| `await clear()`   | Removes every key the current schema declares, at exactly this scope, in every storage. |
| `await release()` | Waits for writes in this scope and its descendants, then frees their cached records.    |

The store is itself the root scope. These members stay on the store only:

- `status` and `ready()`
- `flush()`
- `native` and `diagnostics`
- `dispose()`

`SiloScope<TStorages>` is the scope's type.

## Core Patterns

### Show global, workspace and user values side by side

Use this when one screen shows preferences that live at different levels.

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

- These are four independent values.
- A scoped value with nothing stored reads the schema's fallback. It never reads the parent scope's value.
- For "member preference, else workspace, else global", compute the precedence from the handles yourself.
- Calling `scope()` again is cheap: scope objects are new on each call, but the handles behind them are the same records.

### Encode segments that come from data

Use this whenever a segment is built from an ID.

```ts
import { silo } from "src/silo";

export const documentScope = (documentId: string) =>
  silo.scope(`docs:${encodeURIComponent(documentId)}`);
```

- Scope names are validated only for being non-empty.
- An ID containing `:` adds segments, so `"7:users:9"` from a URL addresses another scope's keys.
- Encode anything a user, a URL or a server response controls.

### Delete a user's data on sign-out

Use this when a user signs out and their data must not stay on the device.

```ts
// src/signOut.ts
import { silo } from "src/silo";

export const signOut = async (userId: string) => {
  const account = silo.scope(`users:${encodeURIComponent(userId)}`);

  await account.clear();
  await account.release();
};
```

- Run it after the signed-out user's screens have unmounted. Call it from the sign-out handler. When a session can also end elsewhere, such as on expiry or in another tab, call it from the auth client's own sign-out event, subscribed once at the app entry (see Common Mistakes: Clearing or releasing a scope from an effect).
- `clear()` removes what the current schema declares at exactly that scope, across every storage. It does not read values first, and it resolves when the deletions reached every backend. What a listener writes while it runs is newer and stays.
- `clear()` does not touch child scopes such as `users:42:docs:7`, or keys an older schema wrote there. Remove those with their own `clear()` or in a migration.
- `release()` then frees the records of the scope and all its descendants.

### Free memory when a workspace or document closes

Use this when the user closes a document or switches away from a workspace.

```ts
import { silo } from "src/silo";

export const closeDocument = async (documentId: string) => {
  await silo.scope(`docs:${encodeURIComponent(documentId)}`).release();
};
```

- Records stay cached until released, and unsubscribing does not release them. An application that visits many workspaces or documents grows until it releases.
- `release()` waits for pending writes, including ones accepted while it waits. It then frees the records without deleting stored data or touching adapters. A failed write rejects it and keeps the records for recovery.
- Afterwards the old handles keep their last snapshot, stop notifying and ignore writes, and a pending `hydrated()` rejects. The scope object stays usable: `value(key)` creates a fresh record and hydrates it from storage.
- `await silo.release()` frees every cached record while keeping the store alive.

### Scope a component tree with the provider

Use this when every key-based hook in a subtree should read under one scope.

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

- Key-based hooks below the provider read under its scope. Changing the `scope` prop re-points them without remounting.
- `useScope()` returns that scope for `clear()` and `release()`. The Vue, Solid and Svelte providers take the same `scope` prop.
- Bindings unsubscribe on unmount. They never clear or release.
- Handles passed to hooks directly, such as `useValue(workspace.value("theme"))`, ignore the provider's scope.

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

Wrong:

```tsx
import { SiloProvider } from "@priemskiyyy/silo-react";
import type { PropsWithChildren } from "react";
import { silo } from "src/silo";

type AccountProps = PropsWithChildren<{ userId: string | undefined }>;

export const Account = ({ userId, children }: AccountProps) => (
  <SiloProvider
    silo={silo}
    scope={
      userId === undefined ? undefined : `users:${encodeURIComponent(userId)}`
    }
  >
    {children}
  </SiloProvider>
);
```

Correct:

```tsx
import { SiloProvider } from "@priemskiyyy/silo-react";
import type { PropsWithChildren } from "react";
import { silo } from "src/silo";

type AccountProps = PropsWithChildren<{ userId: string | undefined }>;

export const Account = ({ userId, children }: AccountProps) => {
  if (userId === undefined) {
    return <p>Signing in</p>;
  }

  return (
    <SiloProvider silo={silo} scope={`users:${encodeURIComponent(userId)}`}>
      {children}
    </SiloProvider>
  );
};
```

An `undefined` scope selects the root, so editable components rendered before sign-in finishes read and write the shared root values, and the signed-in user's values later appear empty. Keep edits made before the ID exists in local component state. Source: docs/scopes.md#in-react.

### HIGH: Sign-out that only releases

Wrong:

```ts
import { silo } from "src/silo";

export const signOut = async (userId: string) => {
  await silo.scope(`users:${encodeURIComponent(userId)}`).release();
};
```

Correct:

```ts
import { silo } from "src/silo";

export const signOut = async (userId: string) => {
  const account = silo.scope(`users:${encodeURIComponent(userId)}`);

  await account.clear();
  await account.release();
};
```

`release()` frees memory and leaves every stored value on the device, so the signed-out user's drafts and tokens stay readable to the next person using it. `clear()` covers only the current schema at exactly that scope: child scopes need their own `clear()`, and keys from older schemas need a migration. Source: docs/scopes.md#clear.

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

The effect acts one render and commit after the change, runs once per mounted copy, and never runs when the component unmounted together with the signed-in screens, which is exactly what a sign-out does. An effect cleanup that releases a workspace's scope has the same flaw, and in StrictMode development, or when an `<Activity>` boundary hides the tree, it releases a scope whose consumers are still mounted. Subscribe once at the app entry to the source that knows the session ended, or call `signOut` from the handler that ends it. Release a workspace's scope in the navigation handler that leaves it. Source: docs/scopes.md#release.

### HIGH: Releasing while components still use the handles

Wrong:

```ts
import { silo } from "src/silo";

declare const router: { navigate: (path: string) => Promise<void> };

export const leaveWorkspace = async (workspaceId: string) => {
  await silo.scope(`workspaces:${encodeURIComponent(workspaceId)}`).release();
  await router.navigate("/workspaces");
};
```

Correct:

```ts
import { silo } from "src/silo";

declare const router: { navigate: (path: string) => Promise<void> };

export const leaveWorkspace = async (workspaceId: string) => {
  await router.navigate("/workspaces");
  await silo.scope(`workspaces:${encodeURIComponent(workspaceId)}`).release();
};
```

A released record's handles go inactive. They keep showing the last snapshot, ignore `set()` without an error and stop notifying, so edits made in a still-mounted editor are silently lost. Release in the navigation handler after the route changed. Source: docs/scopes.md#release.

### HIGH: Never releasing per-document scopes

Wrong:

```ts
import { silo } from "src/silo";

export const openDocument = (documentId: string) =>
  silo.scope(`docs:${encodeURIComponent(documentId)}`).value("draft");
```

Correct:

```ts
import { silo } from "src/silo";

export const openDocument = (documentId: string) => {
  const document = silo.scope(`docs:${encodeURIComponent(documentId)}`);

  return { draft: document.value("draft"), close: () => document.release() };
};
```

Opening hundreds of documents in one session keeps a record, a snapshot and a write queue for every key reached in each one. Release a document's scope when its editor closes, and a workspace's scope when the user switches away. Source: docs/scopes.md#cached-handles.

### MEDIUM: Expecting a scoped value to inherit from its parent

`silo.scope("users:42").value("theme").get()` reads the schema fallback when the user stored nothing, not the global `theme`. Compute the precedence from separate handles. Source: docs/scopes.md#global-workspace-and-user-values-together.

### MEDIUM: An empty namespace with scopes

With `namespace: ""`, `scope("a").value("b")` lands on `a:b`. So does another store's root key `b` under namespace `"a"`, and nothing detects it. Keep the default namespace, or a distinct one, on any storage that uses scopes. Source: docs/scopes.md#do-not-mix-an-empty-namespace-with-scopes.

## Completion

- `grep -n "scope(" src` shows `encodeURIComponent` around every segment built from an ID. If one is missing, wrap it.
- After sign-out, the devtools or `silo.native` show no keys under the account's prefix for the current schema. If keys remain, make sure sign-out runs `clear()` before `release()`, and that it runs after the account's screens unmounted.
- After leaving a workspace or closing a document, the devtools record list shrinks. If it does not, release the scope in the handler that closes it.
- No scoped consumer renders while its ID is still unknown. If one does, guard the provider with an early return until the ID exists.
