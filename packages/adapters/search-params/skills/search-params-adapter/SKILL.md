---
name: search-params-adapter
description:
  "Use when keeping Silo values in the URL (@priemskiyyy/silo-search-params):
  searchParams({ hash, sharing, namespace, format }) for filters, sort
  orders, pages and search queries in a shareable link, a named url storage,
  validating parameters as untrusted input, readable links with a plain-text
  format and z.coerce, replaceState writes, back and forward, client-side
  router navigations, cross-tab sharing, and server rendering. Not for
  choosing between adapters in general (configure-storages)."
metadata:
  purpose: "Teach how to keep shareable UI state in the query string through Silo: a named storage with a schema and fallback for every parameter, a plain-text format for readable links, and an explicit reload after client-side navigations the adapter cannot observe."
  type: core
  library: "@priemskiyyy/silo-search-params"
  library_version: "0.1.0"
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

This skill builds on `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo#declare-values`.

`searchParams()` stores one query parameter per key, so a value is part of the link and survives a reload. It is synchronous, writes with `history.replaceState` (no navigation, no history entry), leaves parameters it did not write untouched, and hides the store's namespace by default, so the link reads `?filter=...`, not `?silo%3Afilter=...`.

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

Anyone can edit or share a link, and links outlive releases. Give every URL key a `schema` and a `fallback`. A parameter that fails validation on the first read gives the fallback with a `hydrate` error on its status; one that fails after back or forward keeps the current value with a `read` error. Neither throws.

### Make links readable with a plain-text format

Under the default `JSON` format strings are quoted: `set("open")` writes `?filter=%22open%22`. The `plainText` format above writes `?filter=open`. Text parameters then reach the schema as strings, so numbers need coercion (`z.coerce.number()`), and a `z.boolean()` needs a codec or `z.enum(["true", "false"])`. Use `JSON` only for values that are objects or arrays, and keep those small: URL length limits vary across browsers, servers and proxies.

### Keep the URL in a named storage

The migration version record lives in the default storage, and a fresh or shared link carries no version, so a `searchParams()` default storage would run every migration on every visit. Keep URL values in a storage like `url` above, next to a default storage on `localStorage()` or `memory()`.

### Re-read after client-side navigation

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

The adapter observes `popstate` (or `hashchange` with `hash: true`) and re-reads every URL value after back and forward. A router's own navigation (`history.pushState` from a link component or `router.push`) fires neither, so values keep the previous URL's snapshot. Call `reload()` on the URL handles from the router's navigation hook. Read a parameter through one owner, Silo or the router: the store does not observe the router's navigations, and not every router observes `history.replaceState`.

### Share a filter across tabs

`searchParams({ sharing: "cross-tab" })` announces each write over a `BroadcastChannel` named by the path when the channel first opens; other tabs on that path write it into their own URL and update their values. The channel does not follow client-side navigation: after the router moves to another path, the tab still talks to the first path's channel. The default `single-tab` keeps each tab's URL its own.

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

`default: { adapters: [searchParams()] }` stores the migration version in the URL, which a shared link does not carry, so every visit runs every migration step against the URL. Keep it a named storage. Source: docs/adapters.md#search-params.

### HIGH: Expecting router navigations to update values

After `router.push("/list?filter=done")`, `silo.value("url.filter").get()` still returns the previous value: `pushState` fires no event the adapter hears. Reload the URL handles after each navigation, as above. Source: src/searchParams.ts.

### MEDIUM: Quoted strings in hand-read links

Under `JSON`, `?filter=%22open%22` is what a person sees and has to type. Pass a plain-text `format` and coerce non-string schemas. Source: docs/adapters.md#text-formats.

### MEDIUM: A router that rewrites the whole query string

A router that replaces `location.search` with only the parameters it manages drops Silo's parameters, and nothing reports it. Let one side own each parameter, merge rather than replace, and reload the URL handles afterwards. Source: docs/adapters.md#search-params.

### MEDIUM: Expecting server-rendered URL values

On a server there is no `location`, so the probe fails and `[searchParams(), memory()]` selects memory: every URL value renders its fallback, and the browser then shows the link's values. Parse the request URL yourself for server-rendered markup, or render URL-dependent markup after hydration. A lone `searchParams()` on the server makes `new Silo()` throw. Source: src/searchParams.ts.

## Completion

- Every key in the URL storage has a `schema` and a `fallback`; a hand-edited link with garbage values renders fallbacks without exceptions.
- Links read as intended (`?filter=open&page=2`), and reloading the page restores the same state.
- Back and forward update the UI; so do the router's own navigations, through `reload()`.
- The default storage is not `searchParams()`.
