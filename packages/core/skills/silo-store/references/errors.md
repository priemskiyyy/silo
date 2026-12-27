# Errors and recovery

Every failure the store reports is `{ phase, cause }`. A value's status carries `hydrate`, `read` or `write`; `silo.status` carries only `migrate`, so narrowing on `error.phase` is exhaustive on each.

| Phase     | Where          | Cause                                                           | The snapshot then holds                | Recovery                                                               |
| --------- | -------------- | --------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------- |
| `hydrate` | `value.status` | `adapter.get` threw or rejected                                 | the fallback                           | `reload()` once the backend works, or `set()` or `remove()`            |
| `hydrate` | `value.status` | the codec or schema rejected the stored raw value               | the fallback                           | `set()` or `remove()`, or a migration that rewrites the old shape      |
| `read`    | `value.status` | a `reload()` or an observed change could not be read or decoded | the current value                      | fix the cause, then `reload()`                                         |
| `write`   | `value.status` | `adapter.set` or `adapter.remove` threw or rejected             | the value you set                      | `set()` again, with a delay and a limit, or reconcile against `get()`  |
| `write`   | `value.status` | a migration failed, so the write was refused                    | the value you set                      | fix the migration and construct the store again                        |
| `migrate` | `silo.status`  | a migration step threw or rejected                              | values not written since: the fallback | fix the step and construct the store again; the checkpoint picks steps |

A newer accepted write clears a value's error, and so does a later successful read. The raw data behind a `hydrate` error is never deleted or rewritten by Silo.

## What throws synchronously

- `encode` from a codec, inside `set()`. Nothing is written and the snapshot is unchanged.
- An updater passed to a framework setter that throws.
- Construction, for any of these:
  - a namespace that contains `:`;
  - an empty schema key, or one that contains `:` or `.`;
  - a storage name that contains `.`;
  - no `default` storage;
  - an empty adapter list;
  - a candidate list where no candidate initializes, as an `AggregateError` carrying each candidate's failure;
  - migrations keyed by anything but positive integers.
- `scope("")`.
- A key that no storage declares.
- `silo.value(key)` after `dispose()`.

## What rejects a barrier

| Call               | Rejects with                                                                       |
| ------------------ | ---------------------------------------------------------------------------------- |
| `value.reload()`   | A read or decode failure, an outstanding write failure, disposal, or scope release |
| `value.flush()`    | The write error, and again on every later call until a newer write is accepted     |
| `silo.flush()`     | The first write error among the values it covers                                   |
| `scope.clear()`    | The same, for the removals it issued                                               |
| `scope.release()`  | A write that failed while it waited; the records stay for recovery                 |
| `value.hydrated()` | Only disposal or scope release. A failed first read still resolves                 |
| `silo.ready()`     | The migration that failed                                                          |

A `reload()` waits for pending writes; if one failed it rejects with that error and leaves the unsaved snapshot alone, so retry the write with `set()` before reloading. A change from another tab leaves it alone too: the value and its `write` error stay until `set()` or `remove()`.

## Retry a read

```ts
import { silo } from "src/silo";

export const retryDraft = async () => {
  const draft = silo.value("draft");

  try {
    await draft.reload();
    return draft.get();
  } catch (cause) {
    console.error("Could not reload the draft", cause);
    return draft.get();
  }
};
```

## Tell the user when the screen and the disk disagree

```ts
import { silo } from "src/silo";

const draft = silo.value("draft");

export const isUnsaved = () => {
  const status = draft.status.get();

  return status.state === "error" && status.error.phase === "write";
};
```

`localStorage` throws `QuotaExceededError` when the origin is full (about 5 MiB), and the value reports a `write` error while the screen keeps the edit. Old Safari private windows threw on every write the same way. When a browser blocks site data, the `window.localStorage` getter itself throws; the adapter's probe answers `false`, so a list ending in `memory()` selects memory and nothing persists, without any error status. Check `silo.diagnostics.get().storages` for the chosen adapter.

## Symptoms

| Symptom                                              | Phase     | What happened                                        | What to do                                                                        |
| ---------------------------------------------------- | --------- | ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| Value reads its fallback on a device that had data   | `hydrate` | the raw value would not decode, or the adapter threw | read `error.cause`; ship a migration or a lenient codec                           |
| Screen shows the new value, reload shows the old one | `write`   | the adapter refused the write                        | watch status, tell the user, retry with `set()`                                   |
| Values read their fallbacks, nothing persists        | `migrate` | a migration step failed and closed the store         | read `silo.status`, fix the step                                                  |
| `flush()` keeps rejecting                            | `write`   | nothing newer was accepted since the failure         | this is intended; call `set()` again                                              |
| Nothing persists and no error anywhere               | none      | the store selected `memory()`                        | an earlier candidate's probe failed or it threw while starting; check diagnostics |
