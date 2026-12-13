---
name: declare-values
description: "Use when declaring what a Silo store holds (@priemskiyyy/silo):
  value({ schema, codec, fallback, expires }) schema entries, validating stored
  data with Zod, Valibot or ArkType, codecs for a Date, Set or Map, fallbacks
  versus stored defaults, null versus absent, expiring tokens and dismissed
  banners, schema constants checked with satisfies SiloSchema, and deriving
  types with KeyOf, InferSchema and InferValue. Not for choosing adapters or
  namespaces (configure-storages), reading and writing handles (silo-store)
  or changing data that is already stored (write-migrations)."
metadata:
  purpose: "Teach how to declare each stored key once, with a validator or codec, a fallback and an optional expiry, so read types, validation of data written by older releases or other clients, and expiry come from the declaration instead of casts, startup writes and hand-written checks."
  type: core
  library: "@priemskiyyy/silo"
  library_version: "0.1.1"
sources:
  - src/utils/value.ts
  - src/types/ValueDefinition.ts
  - src/types/Expiration.ts
  - src/utils/internal/values/ValueCodec.ts
  - priemskiyyy/silo:docs/schema-and-codecs.md
  - priemskiyyy/silo:docs/defaults-and-removal.md
  - priemskiyyy/silo:docs/ttl.md
---

# Declaring Silo values

Each key is declared once with `value()`. The declaration says how raw data from storage is checked or converted, what the key reads while nothing is stored, and when a stored value stops being trusted. The read type is inferred from it, so no other file restates it.

## Setup

```ts
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import type { SiloSchema } from "@priemskiyyy/silo";
import { localStorage } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

export const ThemeSchema = z.enum(["light", "dark"]);
export const UserSchema = z.object({ id: z.string(), name: z.string() });

export const AppSchema = {
  theme: value({ schema: ThemeSchema, fallback: "light" }),
  visits: value({ schema: z.number().int().nonnegative(), fallback: 0 }),
  user: value({ schema: UserSchema }),
  token: value({ schema: z.string(), expires: { in: 3_600_000 } }),
} satisfies SiloSchema;

export const storages = {
  default: { adapters: [localStorage(), memory()], schema: AppSchema },
};

export const silo = new Silo({ storages });
```

```ts
import { silo } from "src/silo";

silo.value("theme").get(); // "light" | "dark"
silo.value("visits").get(); // number
silo.value("user").get(); // { id: string; name: string } | undefined
```

| Option     | Effect                                                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`   | A synchronous [Standard Schema](https://standardschema.dev) (Zod, Valibot, ArkType) run on every raw value that arrives. Not with codec. |
| `codec`    | `{ encode, decode }`: `encode` runs inside `set()`, `decode` on every raw value that arrives. Not with schema.                           |
| `fallback` | What the key reads while nothing is stored. Never written. Removes `undefined` from the read type.                                       |
| `expires`  | `{ in: milliseconds }` or `{ at: unixMilliseconds }`, exactly one.                                                                       |

Schema keys are literals: non-empty, without `:` or `.`. A bad key, storage name or namespace throws from `new Silo()`. Name schema constants in PascalCase (`AppSchema`) and check them with `satisfies SiloSchema`, which keeps each entry's type instead of widening it to `unknown`. Where the values live is the configure-storages skill.

## Core Patterns

### Validate everything that comes back from storage

```ts
import { value } from "@priemskiyyy/silo";
import { z } from "zod";

export const PreferencesSchema = {
  sidebar: value({
    schema: z.object({ open: z.boolean(), width: z.number().min(160) }),
    fallback: { open: true, width: 240 },
  }),
};
```

The schema runs once per inbound raw value: at hydration and on a change observed from another tab or device, never on `get()`. Stored data outlives releases, so anything an older release, another client or a person editing devtools could have written needs a schema. With `schema` and `fallback` together, the fallback is type-checked against the schema's output. A stored value that fails the schema at hydration leaves the stored data untouched, reads the fallback (or `undefined`) and puts `{ state: "error", error: { phase: "hydrate" } }` on the value's status. An invalid change from another tab keeps the current value and reports `phase: "read"`. The silo-store skill covers recovery.

### Choose between a fallback and `undefined`

```ts
import { value } from "@priemskiyyy/silo";

export const SessionSchema = {
  step: value({ fallback: 0 }),
  layout: value<"list" | "grid">({ fallback: "list" }),
  lastSearch: value<string | null>({ fallback: null }),
  invitationCode: value<string>(),
};
```

A fallback is a read-time substitute: reading it writes nothing, `remove()` returns to it, and changing it in a later release changes what every user without a stored value sees. Without one, the key reads `TValue | undefined` and `set(undefined)` is `remove()`. On a key with a fallback, `set(undefined)` does not compile. `undefined` always means absent and is never stored; `null` is an ordinary stored value. These forms trust storage: `value({ fallback: 0 })` infers `number` and `value<T>()` performs no check, so add a `schema` when the data could be wrong.

### Convert what the medium cannot carry with a codec

```ts
import { Silo, value } from "@priemskiyyy/silo";
import type { Codec } from "@priemskiyyy/silo";
import { localStorage } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";

const isoDate = {
  encode: (date: Date) => date.toISOString(),
  decode: (raw: unknown) => {
    if (typeof raw !== "string" || Number.isNaN(Date.parse(raw))) {
      throw new Error("Expected an ISO date string");
    }
    return new Date(raw);
  },
} satisfies Codec<Date>;

const tags = {
  encode: (set: Set<string>) => [...set],
  decode: (raw: unknown) => {
    if (!Array.isArray(raw)) {
      throw new Error("Expected an array of tags");
    }
    return new Set(raw.filter((tag) => typeof tag === "string"));
  },
} satisfies Codec<Set<string>>;

export const events = new Silo({
  storages: {
    default: {
      adapters: [localStorage(), memory()],
      schema: {
        seenAt: value({ codec: isoDate }),
        tags: value({ codec: tags, fallback: new Set<string>() }),
      },
    },
  },
});
```

Text adapters (web storage, cookies, the URL, MMKV, AsyncStorage, secure stores, Capacitor Preferences, iCloud, Cloudflare KV, Redis, SQLite, HTTP) turn values into text with `JSON` unless the adapter gets a `format`, so a `Date` reads back as a string and a `Map` as `{}`. Structured adapters (`memory()`, `indexedDb()`, Durable Objects) keep them. A codec is the portable answer; it is the only check on the data, so make `decode` throw on a shape it does not accept. `encode` errors throw out of `set()` and nothing is written.

### Coerce text into numbers with the schema

```ts
import { value } from "@priemskiyyy/silo";
import { z } from "zod";

export const UrlSchema = {
  page: value({ schema: z.coerce.number().int().positive(), fallback: 1 }),
};
```

A transforming schema is fine when it also accepts its own output: `z.coerce.number()` reads `"2"` from a plain-text URL and `2` from a structured backend. Writes store the output as given.

### Expire tokens and dismissals

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";

const DAY = 86_400_000;

export const createStore = (now: () => number) =>
  new Silo({
    storages: {
      default: {
        adapters: [memory()],
        schema: {
          token: value<string>({ expires: { in: 3_600_000 } }),
          bannerDismissed: value({ fallback: false, expires: { in: 7 * DAY } }),
          offer: value<string>({ expires: { at: Date.UTC(2027, 0, 1) } }),
        },
      },
    },
    now,
  });
```

`in` sets a new deadline of `now() + in` on every write; `at` is fixed. Only expiring keys are stored as `{ value, expires: { at } }`. Expiry is lazy: it is checked when a raw value arrives, at hydration or from another tab, not on a timer, so a value already on screen does not expire while the page stays open. An expired value reads absent and its deletion goes through the normal write queue. Compare timestamps yourself, or `remove()` from a timer you own, when a value must stop working at an exact moment. Pass `now` instead of using fake timers in tests.

### Derive types instead of restating them

```ts
import type { InferSchema, KeyOf } from "@priemskiyyy/silo";
import type { z } from "zod";
import type { storages, ThemeSchema } from "src/silo";

export type Theme = z.infer<typeof ThemeSchema>;
export type Address = KeyOf<typeof storages>;
export type Values = InferSchema<typeof storages>;
export type StoredUser = Values["user"];
```

`KeyOf` lists every address (default keys bare, others `storage.key`), `InferSchema` maps each to its read type and `InferValue<typeof AppSchema.theme>` reads one definition. Handles and framework hooks infer the same types, so values need no annotation or cast.

## Common Mistakes

### CRITICAL: Seeding defaults with `set()` at startup

Wrong:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { z } from "zod";

const silo = new Silo({
  storages: {
    default: {
      adapters: [indexedDb()],
      schema: { theme: value({ schema: z.enum(["light", "dark"]) }) },
    },
  },
});

const theme = silo.value("theme");

if (theme.get() === undefined) {
  theme.set("light");
}
```

Correct:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { z } from "zod";

export const silo = new Silo({
  storages: {
    default: {
      adapters: [indexedDb()],
      schema: {
        theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
      },
    },
  },
});
```

On an asynchronous storage, `get()` reads the fallback (here `undefined`) until hydration lands, and a `set()` or `remove()` issued before the read completes supersedes it: the stored preference is overwritten by the default and the read result is discarded. Declare the fallback instead. If a value must be persisted, await `hydrated()`, check `status`, then write. Source: docs/hydration-and-flush.md#hydrated, docs/defaults-and-removal.md.

### HIGH: Type-only declarations for data others write

Wrong:

```ts
import { value } from "@priemskiyyy/silo";

type User = { id: string; name: string };

export const UserEntry = value<User>();
```

Correct:

```ts
import { value } from "@priemskiyyy/silo";
import { z } from "zod";

export const UserEntry = value({
  schema: z.object({ id: z.string(), name: z.string() }),
});
```

`value<User>()` hands back whatever is stored, typed as `User`: data from an older release or another client crashes later, far from the cause. With a schema it reads `undefined` and reports a `hydrate` error with the issues. Source: docs/schema-and-codecs.md#validating-with-a-standard-schema.

### HIGH: A `Date`, `Map` or `Set` on a text adapter without a codec

Wrong:

```ts
import { value } from "@priemskiyyy/silo";
import { z } from "zod";

export const SeenAtEntry = value({ schema: z.date() });
```

Correct: the `isoDate` codec above, a number timestamp (`value({ schema: z.number() })`), or `localStorage({ format: superjson })`. Under JSON the date is written as a string, so every reload fails `z.date()`, reads `undefined` and reports a `hydrate` error. A schema that works against `memory()` in tests can still break on `localStorage()`. Source: docs/schema-and-codecs.md#what-survives-a-round-trip.

### HIGH: A transform whose output fails the schema

Wrong:

```ts no-check
value({ schema: z.string().transform(Number), fallback: 0 });
```

The first write stores the number `5`; the next hydration validates `5` against `z.string()`, fails, and the key falls back with a `hydrate` error. Use `z.coerce.number()`, which accepts both, or a codec when writing and reading need different conversions. Source: docs/schema-and-codecs.md#validating-with-a-standard-schema.

### MEDIUM: Asynchronous validators

An async refinement or a library that validates asynchronously makes `decode` throw `Silo cannot decode with an asynchronous schema`, so every read reports a `hydrate` error. Validators must be synchronous. Source: src/utils/value.ts.

### MEDIUM: Removing `expires` from a key that has data

Adding `expires` is safe: bare values written before it read normally and never expire. Removing it is breaking, because the stored `{ value, expires: { at } }` envelope then reaches `decode` whole and fails the schema. Rewrite or remove the key in a migration (write-migrations). Source: docs/ttl.md#adding-expiry-is-not-a-breaking-change.

### MEDIUM: A `null` fallback on a nullable key

`value<string | null>({ fallback: null })` reads `null` both after `set(null)` and after `remove()`, though the backend holds a key in one case and nothing in the other. Leave the fallback out when the difference matters. Source: docs/defaults-and-removal.md#null-is-an-ordinary-value.

## Completion

- `tsc --noEmit` passes, and hovering `silo.value("key").get()` shows the schema's output type, with `| undefined` only on keys without a fallback.
- Every key whose data could come from another release, client or device has a `schema` or a validating codec.
- Values that are not JSON shapes have a codec, a `format`, or live on a structured adapter.
- No startup code writes defaults; a fresh profile reads fallbacks and stores nothing until the user changes something.
