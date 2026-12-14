# Structured backends

## Wrap a structured backend with `createStorageAdapter`

Use this when the backend stores structured values, such as IndexedDB, a `Map` or a table.

```ts
import { createStorageAdapter } from "@priemskiyyy/silo";

type Table = {
  read(key: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
  drop(key: string): Promise<void>;
  list(): Promise<string[]>;
};

export type RemoteTableAdapterOptions = {
  table: Table;
  available?: () => boolean;
};

export const remoteTable = ({
  table,
  available = () => true,
}: RemoteTableAdapterOptions) =>
  createStorageAdapter({
    mode: "async",
    name: "remote-table",
    native: table,
    get: (key) => table.read(key),
    set: (key, value) => table.write(key, value),
    remove: (key) => table.drop(key),
    keys: () => table.list(),
    available,
    dispose: () => {},
  });
```

- `set` receives the adapter-level value: the codec's output, wrapped in `{ value, expires: { at } }` for an expiring key.
- `get` returns that same shape, and `undefined` for an absent key. `null` is a stored value.
- Resolve `set` when the write is durable, because `flush()` resolving is what the application relies on.
- `dispose` is synchronous on both modes. Here the table belongs to the application, so disposing releases nothing.
