# Reloading and waiting for migrations

## Reload when the backend changed behind the store

Use this when the adapter does not report writes made elsewhere.

```ts
import { silo } from "src/silo";

export const refreshUser = async () => {
  const user = silo.value("user");

  await user.reload();

  return user.get();
};
```

- Adapters without `observe` never tell the store about writes made elsewhere. Memory, cookie, HTTP, AsyncStorage and Redis are among them; configure-storages lists them all.
- `reload()` reads again after pending writes. If the read fails, it keeps the current value with a `read` error and rejects with the failure.
- A newer local write or an observed change supersedes it.

## Wait for migrations with `silo.status`

Use this when startup code must not read before migrations finish, or must report a failed migration.

```ts
import { silo } from "src/silo";

export const start = async () => {
  await silo.ready();

  return silo.value("theme").get();
};

export const stopStoreStatus = silo.status.subscribe(() => {
  const status = silo.status.get();

  if (status.state === "error") {
    console.error("Stored data needs repair", status.error.cause);
  }
});
```

- `silo.status` is migrating, ready, or error with the phase `migrate`. While it is migrating, every read and write waits.
- After a failure every write is refused. A value set anyway keeps the edit with a `write` error, and the values not written read their fallback with a `hydrate` error.
- When every storage is synchronous, migrations finish inside the constructor and `ready()` is already settled.
- The write-migrations skill covers the steps.
