---
name: http-adapter
description: "Use when storing Silo values on your own server with @priemskiyyy/silo-http: adding the adapter to a named storage, implementing the key-value routes on the server, answering keys that were never written, keeping rows per user, sending tokens that rotate, handling offline and server write errors, and picking up changes made on other devices. Not for live updates across devices (simulcast-adapter) or choosing between adapters in general (configure-storages)."
metadata:
  purpose: "Teach how to keep Silo values on an application server through the http adapter: implement the server side of its key-value contract exactly, scope rows to the signed-in user, send fresh credentials per request, and handle the asynchronous, unobserved nature of the storage with hydration, flush, status and reload."
  type: core
  library: "@priemskiyyy/silo-http"
  library_version: "0.1.0"
sources:
  - src/http.ts
  - src/types/HttpAdapterOptions.ts
  - src/types/HttpHandle.ts
  - priemskiyyy/silo:docs/adapters.md
requires:
  - "@priemskiyyy/silo#configure-storages"
  - "@priemskiyyy/silo#silo-store"
---

# HTTP storage

Read `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo#silo-store` first: this adapter is one candidate in a storage, and its values are ordinary handles.

## Rules

- Implement the four routes exactly, and answer `404` for a key that was never written (see Implement the server contract exactly).
- Resolve the user from the request's credentials before touching any row (see Common Mistakes: Rows that are not scoped to the user).
- Decode the key segment and treat it as an opaque physical key (see Common Mistakes: Parsing keys as paths or logical names).
- Pass `headers` as a function wherever credentials can change (see Send credentials per request).
- Await `hydrated()` before a read-modify-write, and `flush()` before confirming a save (see Wait for the first read and confirm saves).
- Call `reload()`, or wrap the adapter in `simulcast()`, to see changes made on other devices (see Pick up changes made elsewhere).

`http()` maps each physical key to one resource under a base URL on a server you run. It speaks its own small contract, not an arbitrary REST API. It is asynchronous and has no `observe`: a value changed on another device reaches this store only through `reload()`, a freshly acquired handle, or the simulcast bridge.

## Setup

```sh
pnpm add @priemskiyyy/silo-http @priemskiyyy/silo-memory
```

```ts
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import { http } from "@priemskiyyy/silo-http";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

declare const session: { token: string };

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
    remote: {
      adapters: [
        http({
          url: "https://api.example.com/kv",
          headers: () => ({ authorization: `Bearer ${session.token}` }),
        }),
        memory(),
      ],
      schema: {
        settings: value({
          schema: z.object({ locale: z.string(), digest: z.boolean() }),
          fallback: { locale: "en", digest: false },
        }),
      },
    },
  },
});
```

| Option      | Default                | Meaning                                                                  |
| ----------- | ---------------------- | ------------------------------------------------------------------------ |
| `url`       | required               | Base URL of the key-value resource. A trailing slash is tolerated.       |
| `headers`   | none                   | Headers for every request, or a function called and awaited per request. |
| `fetch`     | `globalThis.fetch`     | Read when each request is made.                                          |
| `keys`      | `true`                 | `false` drops `keys`, for a server without a key list.                   |
| `available` | a `fetch` is reachable | Replaces the probe.                                                      |
| `format`    | `JSON`                 | Body text format. The server must store and return the same text.        |

## Core Patterns

### Implement the server contract exactly

Use this when you write the server routes that the adapter calls.

| Request                                             | Answer                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| `GET {url}/{key}`                                   | `200` (any `2xx`) with the stored body, or `404` when the key is absent |
| `PUT {url}/{key}`, `content-type: application/json` | any `2xx` once the body is stored                                       |
| `DELETE {url}/{key}`                                | any `2xx`, or `404` for a key that was not there                        |
| `GET {url}`                                         | `200` (any `2xx`) with a JSON array of the physical keys held           |

```ts
// src/server.ts
export const handleKv = async (
  request: Request,
  rows: Map<string, string>,
  base = "/kv",
) => {
  const { pathname } = new URL(request.url);

  if (pathname === base) {
    return request.method === "GET"
      ? Response.json([...rows.keys()])
      : new Response(null, { status: 405 });
  }

  const key = decodeURIComponent(pathname.slice(base.length + 1));

  if (request.method === "GET") {
    const body = rows.get(key);

    return body === undefined
      ? new Response(null, { status: 404 })
      : new Response(body, { headers: { "content-type": "application/json" } });
  }

  if (request.method === "PUT") {
    rows.set(key, await request.text());
    return new Response(null, { status: 204 });
  }

  if (request.method === "DELETE") {
    rows.delete(key);
    return new Response(null, { status: 204 });
  }

  return new Response(null, { status: 405 });
};
```

- `{key}` is the physical key, percent encoded: `silo%3Asettings`, or `silo%3Ausers%3A7%3Atheme` under a scope.
- Store the body text as received and return it unchanged.
- `rows` stands for storage that belongs to the authenticated user. Resolve the user from the request's credentials before touching it.
- Any status outside the table fails the operation with an error naming the method, the resource and the status. A network failure propagates as `fetch` threw it.

### Send credentials per request

Use this when a request needs a token that can be refreshed while the app runs.

```ts
import { http } from "@priemskiyyy/silo-http";

declare const auth: { getToken: () => Promise<string> };

export const remote = http({
  url: "https://api.example.com/kv",
  headers: async () => ({ authorization: `Bearer ${await auth.getToken()}` }),
});
```

- A `headers` function is called and awaited for every request, so a refreshed token is used on the next read or write.
- A `headers` object is captured once, when the adapter is constructed.

### Wait for the first read and confirm saves

Use this when code updates a remote value based on its current content, or tells the user it was saved.

```ts
import { silo } from "src/silo";

export const enableDigest = async () => {
  const settings = silo.value("remote.settings");

  await settings.hydrated();

  const status = settings.status.get();

  if (status.state === "error" && status.error.phase === "hydrate") {
    throw new Error("Settings could not be loaded");
  }

  settings.set({ ...settings.get(), digest: true });
  await settings.flush();
};
```

- The first `get()` is the fallback until the `GET` answers. A write issued before that supersedes the read.
- Only a `hydrate` error leaves the fallback in place of the stored settings. After a `read` or `write` error the snapshot is a real value, and writing again is how a refused write is retried.
- A refused `PUT` keeps the value on screen and reports `{ phase: "write" }`. Being offline, a `401` or a `5xx` all refuse it.
- `flush()` then rejects until a newer write is accepted. Nothing retries on its own, so retry with `set()`.

### Pick up changes made elsewhere

Use this when another device or the server itself can change a value this store already holds.

```ts
import { silo } from "src/silo";

export const refreshSettings = async () => {
  const settings = silo.value("remote.settings");

  await settings.reload();

  return settings.get();
};
```

- Another device's write does not reach a cached record.
- Call `reload()` when the screen regains focus, or after the server tells you something changed.
- For live updates, wrap the adapter in `simulcast()` to receive the server's publications (simulcast-adapter skill).

## Common Mistakes

### CRITICAL: Rows that are not scoped to the user

Wrong:

```ts
const rows = new Map<string, string>();

export const saveValue = async (request: Request, key: string) => {
  rows.set(key, await request.text());
  return new Response(null, { status: 204 });
};
```

Correct:

```ts
declare const userIdFrom: (request: Request) => Promise<string>;

const rowsByUser = new Map<string, Map<string, string>>();

export const saveValue = async (request: Request, key: string) => {
  const userId = await userIdFrom(request);
  const rows = rowsByUser.get(userId) ?? new Map<string, string>();

  rows.set(key, await request.text());
  rowsByUser.set(userId, rows);
  return new Response(null, { status: 204 });
};
```

A server that stores rows by key alone gives every user the same `silo:settings`, so one user's write is the next user's read. Keys say nothing about who is asking, so resolve the user from the request's credentials and keep each user's rows apart. A client-side `scope("users:...")` changes the key, not who may read it. Source: docs/adapters.md#http.

### HIGH: Answering absent keys with anything but `404`

Wrong:

```ts
export const readValue = (rows: Map<string, string>, key: string) =>
  new Response(rows.get(key) ?? "", { status: 200 });
```

Correct:

```ts
export const readValue = (rows: Map<string, string>, key: string) => {
  const body = rows.get(key);

  if (body === undefined) {
    return new Response(null, { status: 404 });
  }

  return new Response(body, {
    headers: { "content-type": "application/json" },
  });
};
```

The adapter parses the empty text of a `200` or a `204`, and `JSON.parse("")` throws. The value then reports a `hydrate` error instead of reading its fallback. A `200` with the body `null` is a stored `null`, not an absent key. Source: src/http.ts.

### HIGH: Headers captured once

Wrong:

```ts
import { http } from "@priemskiyyy/silo-http";

declare const session: { token: string };

export const remote = http({
  url: "https://api.example.com/kv",
  headers: { authorization: `Bearer ${session.token}` },
});
```

Correct:

```ts
import { http } from "@priemskiyyy/silo-http";

declare const session: { token: string };

export const remote = http({
  url: "https://api.example.com/kv",
  headers: () => ({ authorization: `Bearer ${session.token}` }),
});
```

The object reads the token once, when the store is constructed. After the token rotates, every request fails with `401` and every write reports a `write` error. Source: src/types/HttpAdapterOptions.ts.

### HIGH: Parsing keys as paths or logical names

Wrong:

```ts
export const keyOf = (request: Request) => {
  const segment = new URL(request.url).pathname.slice("/kv/".length);

  return decodeURIComponent(segment).replace(/^silo:/, "");
};
```

Correct:

```ts
export const keyOf = (request: Request) =>
  decodeURIComponent(new URL(request.url).pathname.slice("/kv/".length));
```

The adapter sends the physical key percent encoded in one path segment. A server that splits it on `:`, strips the namespace, or expects `settings` instead of `silo:settings` stores under the wrong name. Its key list then no longer matches what the adapter enumerates. Decode the segment with `decodeURIComponent` and treat it as an opaque string. Source: src/http.ts.

### MEDIUM: Expecting other devices' writes to appear

There is no `observe`, so a value another device saved stays stale in this store until `reload()`, or until a fresh handle is acquired after its scope was released. Use the simulcast bridge for live updates. Source: docs/adapters.md#http.

### MEDIUM: A custom `format` the server does not speak

The `content-type` stays `application/json` whatever `format` is. A server that parses bodies as JSON rejects or rewrites `superjson` or `devalue` text. Store bodies as opaque text, or keep `JSON`. Source: docs/adapters.md#http.

## Completion

- Request a key that was never written and check that the server answers `404`, that a stored body comes back unchanged, and that a scoped key like `silo%3Ausers%3A7%3Atheme` is decoded. If one fails, fix the route against the contract table.
- Save the same value as two different users. If one user reads the other's value, resolve the user from the credentials before touching rows.
- `grep -rn "headers:" src` shows a function wherever credentials can change. If one is an object, wrap it in a function.
- Code that saves remote values awaits `hydrated()` before a read-modify-write and `flush()` before confirming, and shows `write` errors to the user. If a step is missing, add it as in Wait for the first read and confirm saves.
- Change a value on another device, then return to this one. If it stays stale, call `reload()` at that moment or wrap the adapter in `simulcast()`.
