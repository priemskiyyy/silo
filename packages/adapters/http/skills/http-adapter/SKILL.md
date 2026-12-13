---
name: http-adapter
description: "Use when storing Silo values on your own server
  (@priemskiyyy/silo-http): http({ url, headers, fetch, keys, format }) in a
  named asynchronous storage, implementing the four key-value routes on the
  server (GET, PUT and DELETE per key, GET for the key list), 404 for absent
  keys, percent-encoded physical keys, per-user rows, auth tokens that
  rotate, offline and 5xx write errors, and changes made on other devices.
  Not for live updates across devices (simulcast-adapter) or choosing
  between adapters in general (configure-storages)."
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

This skill builds on `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo#silo-store`.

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

`{key}` is the physical key, percent encoded: `silo%3Asettings`, or `silo%3Ausers%3A7%3Atheme` under a scope. Store the body text as received and return it unchanged. `rows` stands for storage that belongs to the authenticated user: resolve the user from the request's credentials before touching it. Any status outside the table fails the operation with an error naming the method, resource and status; a network failure propagates as `fetch` threw it.

### Send credentials per request

Pass `headers` as a function, as in Setup: it is called and awaited for every request, so a refreshed token is used on the next read or write. An object is captured once at construction.

### Wait, flush and watch status

```ts
import { silo } from "src/silo";

export const enableDigest = async () => {
  const settings = silo.value("remote.settings");

  await settings.hydrated();

  if (settings.status.get().state === "error") {
    throw new Error("Settings could not be loaded");
  }

  settings.set({ ...settings.get(), digest: true });
  await settings.flush();
};
```

The first `get()` is the fallback until the `GET` answers, and a write before that supersedes the read. A refused `PUT` (offline, `401`, `5xx`) keeps the value on screen, reports `{ phase: "write" }` and makes `flush()` reject until a newer write is accepted; nothing retries on its own, so retry with `set()`.

### Pick up changes made elsewhere

```ts
import { silo } from "src/silo";

export const refreshSettings = async () => {
  const settings = silo.value("remote.settings");

  await settings.reload();

  return settings.get();
};
```

Another device's write does not reach a cached record. Call `reload()` when the screen regains focus or after the server tells you something changed, or wrap the adapter in `simulcast()` to receive the server's publications (simulcast-adapter skill).

## Common Mistakes

### CRITICAL: Rows that are not scoped to the user

A server that stores rows by key alone gives every user the same `silo:settings`: one user's write is the next user's read. Keys say nothing about who is asking. Resolve the user from the request's credentials and keep each user's rows apart on the server; a client-side `scope("users:...")` changes the key, not who may read it. Source: docs/adapters.md#http.

### HIGH: Answering absent keys with anything but `404`

Wrong: `200` with an empty body, or `204`, for a key that was never written. The adapter parses the empty text, `JSON.parse("")` throws, and the value reports a `hydrate` error instead of reading its fallback. `200` with the body `null` is a stored `null`, not absent. Answer `404`. Source: src/http.ts.

### HIGH: Headers captured once

Wrong: `http({ url, headers: { authorization: \`Bearer ${session.token}\` } })`. The token is read when the store is constructed; after it rotates every request fails with `401`and every write reports a`write` error. Pass a function. Source: src/types/HttpAdapterOptions.ts.

### HIGH: Parsing keys as paths or logical names

The adapter sends the physical key percent encoded in one path segment. A server that splits it on `:`, strips the namespace, or expects `settings` instead of `silo:settings` stores under the wrong name, and its key list no longer matches what the adapter enumerates. Decode the segment with `decodeURIComponent` and treat it as an opaque string. Source: src/http.ts.

### MEDIUM: Expecting other devices' writes to appear

There is no `observe`, so a value another device saved stays stale in this store until `reload()` or a fresh handle after its scope was released. Use the simulcast bridge for live updates. Source: docs/adapters.md#http.

### MEDIUM: A custom `format` the server does not speak

The `content-type` stays `application/json` whatever `format` is. A server that parses bodies as JSON rejects or rewrites `superjson` or `devalue` text. Store bodies as opaque text, or keep `JSON`. Source: docs/adapters.md#http.

## Completion

- The server answers `404` for absent keys, stores and returns bodies unchanged, decodes the key segment, and keeps rows per authenticated user.
- `headers` is a function wherever credentials can change.
- Code that saves remote values awaits `hydrated()` before read-modify-write and `flush()` before confirming, and shows `write` errors to the user.
- Values changed on another device appear after `reload()` or through simulcast.
