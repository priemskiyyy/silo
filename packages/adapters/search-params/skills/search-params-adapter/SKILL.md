---
name: search-params-adapter
description: "Use when keeping Silo values in the URL with @priemskiyyy/silo-search-params: filters, sort orders, pages and search queries in a shareable link, validating parameters that anyone can edit, readable links without quoted strings, back and forward, client-side router navigations, sharing a filter across tabs, and server rendering. Not for choosing between adapters in general (configure-storages)."
metadata:
  purpose: "Teach how to keep shareable UI state in the query string through Silo: a named storage with a schema and fallback for every parameter, a plain-text format for readable links, and an explicit reload after client-side navigations the adapter cannot observe."
  type: core
  library: "@priemskiyyy/silo-search-params"
  library_version: "0.1.3"
sources:
  - src/searchParams.ts
  - src/types/SearchParamsAdapterOptions.ts
  - priemskiyyy/silo:docs/adapters.md
  - priemskiyyy/silo:docs/recipes.md
requires:
  - "@priemskiyyy/silo#configure-storages"
  - "@priemskiyyy/silo#declare-values"
---

# URL storage

Read `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo#declare-values` first: URL values are declared like any other, in a storage of their own.

## Rules

- Give every URL key a schema and a fallback (see Common Mistakes: URL parameters without a schema and fallback).
- Keep URL values in a named storage, next to a default storage on `localStorage()` or `memory()` (see Common Mistakes: The URL as the default storage).
- Use a plain-text format, and coerce schemas that are not strings (see Make links readable with a plain-text format).
- Call `reload()` on the URL handles after every router navigation (see Re-read after client-side navigation).
- Let one owner, Silo or the router, read and write each parameter (see Re-read after client-side navigation).

`searchParams()` stores one query parameter per key, so a value is part of the link and survives a reload. It is synchronous. It writes with `history.replaceState`, which neither navigates nor adds a history entry, and it leaves parameters it did not write untouched. It hides the store's namespace by default, so the link reads `?filter=open`, not `?silo%3Afilter=open`.

## Setup

```sh
pnpm add @priemskiyyy/silo-search-params @priemskiyyy/silo-memory
```

```ts
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import type { TextFormat } from "@priemskiyyy/silo";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { searchParams } from "@priemskiyyy/silo-search-params";
import { z } from "zod";

const plainText = {
  stringify: (value: unknown) =>
    value === undefined ? undefined : String(value),
  parse: (text: string) => text,
} satisfies TextFormat;

export const silo = new Silo({
  storages: {
    default: {
      adapters: [localStorageAdapter(), memory()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
    url: {
      adapters: [searchParams({ format: plainText }), memory()],
      schema: {
        filter: value({
          schema: z.enum(["all", "open", "done"]),
          fallback: "all",
        }),
        page: value({
          schema: z.coerce.number().int().positive(),
          fallback: 1,
        }),
        query: value({ schema: z.string(), fallback: "" }),
      },
    },
  },
});

silo.value("url.filter").set("open"); // ?filter=open
silo.value("url.page").set(2); // ?filter=open&page=2
```

| Option      | Default               | Meaning                                                                                       |
| ----------- | --------------------- | --------------------------------------------------------------------------------------------- |
| `hash`      | `false`               | Keep the parameters in the fragment, which never reaches a server.                            |
| `sharing`   | `"single-tab"`        | `"cross-tab"` announces writes to other tabs on the same path, which apply them to their URL. |
| `namespace` | `"hidden"`            | `"visible"` prefixes parameter names with the store's namespace.                              |
| `available` | the location resolves | Replaces the probe. No `location` or no `history.replaceState` reads as unavailable.          |
| `format`    | `JSON`                | How values become parameter text.                                                             |

## Core Patterns

### Treat every parameter as untrusted input

Use this when you declare or read any value that lives in the URL.

```ts
import { silo } from "src/silo";

const filter = silo.value("url.filter");

export const stopFilterWarnings = filter.status.subscribe(() => {
  const status = filter.status.get();

  if (status.state !== "error") {
    return;
  }

  console.warn(`Ignored an invalid filter (${status.error.phase})`);
});
```

- Anyone can edit or share a link, and links outlive releases, so every URL key gets a `schema` and a `fallback`.
- A parameter that fails validation on the first read gives the fallback, with a `hydrate` error on its status.
- One that fails after back or forward keeps the current value, with a `read` error. Neither throws.

### Make links readable with a plain-text format

Use this when people read, type or share the links.

```ts
import { value } from "@priemskiyyy/silo";
import { z } from "zod";

export const UrlSchema = {
  page: value({ schema: z.coerce.number().int().positive(), fallback: 1 }),
  compact: value({ schema: z.enum(["true", "false"]), fallback: "false" }),
};
```

- Under the default `JSON` format strings are quoted: `set("open")` writes `?filter=%22open%22`. The `plainText` format in Setup writes `?filter=open`.
- Text parameters then reach the schema as strings. Numbers need `z.coerce.number()`, and a boolean needs a codec or an enum of `"true"` and `"false"`.
- Use `JSON` only for objects or arrays, and keep them small. URL length limits vary across browsers, servers and proxies.

### Re-read after client-side navigation

Use this when a client-side router changes the URL.

```ts
import { silo } from "src/silo";

export const syncFromLocation = async () => {
  await Promise.all([
    silo.value("url.filter").reload(),
    silo.value("url.page").reload(),
    silo.value("url.query").reload(),
  ]);
};
```

- The adapter observes `popstate`, or `hashchange` with `hash: true`, and re-reads every URL value after back and forward.
- A router's own navigation fires neither, so values keep the previous URL's snapshot. That covers `history.pushState` from a link component and `router.push`.
- Call `syncFromLocation` from the router's navigation hook.
- Read each parameter through one owner, Silo or the router. The store does not observe the router's navigations, and not every router observes `history.replaceState`.

### Share a filter across tabs

Use this when several tabs on the same page should show the same URL values.

```ts
import { searchParams } from "@priemskiyyy/silo-search-params";

export const sharedUrl = searchParams({ sharing: "cross-tab" });
```

- Each write is announced over a `BroadcastChannel` named by the path when the channel first opens.
- Other tabs on that path write it into their own URL and update their values. Of two writes at one moment, every tab keeps the same one.
- The channel does not follow client-side navigation. After the router moves to another path, the tab still talks to the first path's channel.
- The default `single-tab` keeps each tab's URL its own.

## Common Mistakes

### HIGH: URL parameters without a schema and fallback

Wrong:

```ts
import { value } from "@priemskiyyy/silo";

export const UrlSchema = {
  filter: value<"all" | "open" | "done">(),
};
```

Correct:

```ts
import { value } from "@priemskiyyy/silo";
import { z } from "zod";

export const UrlSchema = {
  filter: value({ schema: z.enum(["all", "open", "done"]), fallback: "all" }),
};
```

`value<T>()` trusts the stored text, so `?filter=anything` reaches the application typed as a valid filter. Source: docs/adapters.md#search-params.

### HIGH: The URL as the default storage

Wrong:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { searchParams } from "@priemskiyyy/silo-search-params";
import { z } from "zod";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [searchParams()],
      schema: {
        filter: value({ schema: z.enum(["all", "open"]), fallback: "all" }),
      },
    },
  },
});
```

Correct:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { searchParams } from "@priemskiyyy/silo-search-params";
import { z } from "zod";

export const silo = new Silo({
  storages: {
    default: { adapters: [memory()], schema: {} },
    url: {
      adapters: [searchParams(), memory()],
      schema: {
        filter: value({ schema: z.enum(["all", "open"]), fallback: "all" }),
      },
    },
  },
});
```

The migration version record lives in the default storage, and a fresh or shared link carries no version. So a `searchParams()` default storage runs every migration step against the URL on every visit. Source: docs/adapters.md#search-params.

### HIGH: Expecting router navigations to update values

Wrong:

```ts
import { silo } from "src/silo";

declare const router: { push: (path: string) => Promise<void> };

export const showDone = async () => {
  await router.push("/list?filter=done");
  return silo.value("url.filter").get();
};
```

Correct:

```ts
import { silo } from "src/silo";

declare const router: { push: (path: string) => Promise<void> };

export const showDone = async () => {
  await router.push("/list?filter=done");
  await silo.value("url.filter").reload();
  return silo.value("url.filter").get();
};
```

After the push, `get()` still returns the previous value, because `pushState` fires no event the adapter hears. Reload the URL handles after each navigation. Source: src/searchParams.ts.

### MEDIUM: Quoted strings in hand-read links

Under `JSON`, `?filter=%22open%22` is what a person sees and has to type. Pass a plain-text `format` and coerce schemas that are not strings. Source: docs/adapters.md#text-formats.

### MEDIUM: A router that rewrites the whole query string

A router that replaces `location.search` with only the parameters it manages drops Silo's parameters, and nothing reports it. Let one side own each parameter, merge rather than replace, and reload the URL handles afterwards. Source: docs/adapters.md#search-params.

### MEDIUM: Expecting server-rendered URL values

On a server there is no `location`, so the probe fails and `[searchParams(), memory()]` selects memory. Every URL value renders its fallback, and the browser then shows the link's values. Parse the request URL yourself for server-rendered markup, or render URL-dependent markup after hydration. A lone `searchParams()` on the server makes `new Silo()` throw. Source: src/searchParams.ts.

## Completion

- Open a link with garbage values, such as `?filter=nope&page=-1`. If anything throws or shows an invalid value, give that key a `schema` and a `fallback`.
- Set a few values and read the address bar. It shows readable links such as `?filter=open&page=2`, and reloading the page restores the same state. If strings are quoted, pass a plain-text `format`.
- Press back and forward, then follow a router link. If the UI keeps the old values after the router link, call `reload()` on the URL handles from the router's navigation hook.
- The default storage's adapter list does not contain `searchParams()`. If it does, move the URL keys to a named storage.
