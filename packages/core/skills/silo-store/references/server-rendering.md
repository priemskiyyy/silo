# Server rendering

A server cannot read the browser's localStorage or IndexedDB, so what it renders for a stored value is the fallback (or whatever it seeded), and the browser may hold something else. Two rules follow: one store per request on the server, and markup that does not depend on browser storage until the client has hydrated.

## A store per request

```ts
// src/store.ts
import { Silo, value } from "@priemskiyyy/silo";
import { localStorage } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

export const createSilo = () =>
  new Silo({
    storages: {
      default: {
        adapters: [localStorage(), memory()],
        schema: {
          theme: value({
            schema: z.enum(["light", "dark"]),
            fallback: "light",
          }),
        },
      },
    },
  });
```

```ts
import { createSilo } from "src/store";

export const renderPage = async (
  render: (silo: ReturnType<typeof createSilo>) => Promise<string>,
) => {
  const silo = createSilo();

  try {
    const html = await render(silo);
    await silo.flush();
    return html;
  } finally {
    silo.dispose();
  }
};
```

- The same factory runs in the browser entry, once.
- Browser adapters can be imported and constructed on a server. Their default probes answer `false` when the platform API is absent, so `[localStorage(), memory()]` selects memory there.
- A lone browser adapter with nothing after it makes `new Silo()` throw an `AggregateError`, because every candidate failed.
- For streaming, keep the store until the stream finishes or is cancelled. Await `flush()` before disposing if the request wrote anything.

## Matching markup during hydration

- React: `useValueStatus` returns `{ state: "hydrating" }` on the server and on the hydrating render, so gating on it renders the same placeholder on both sides; `useValue` alone does not. See the react-values skill.
- Vue, Solid and Svelte render the current snapshot without subscribing on the server. A synchronous browser adapter can already hold a different value during hydration, so render storage-dependent markup after mount where the difference would change the HTML.
- When the fallback is an acceptable first frame, render `handle.fallback` while hydrating: it is exactly what an empty server store rendered.

## A theme before first paint

A placeholder still flashes a page background. Avoid it in one of two ways:

- Read the preference from the request's cookie header and render it into the HTML. The `cookie()` adapter writes `document.cookie` but never reads request headers for you. The server sees the URI-encoded text of the format, such as `%22dark%22`.
- Run an inline script before rendering that reads the same localStorage key and sets the document's theme. With the default namespace the key is `silo:theme`, and its text is JSON.

Keep the key, the format and the validation the same as the store's.

## React Server Components

`@priemskiyyy/silo-react` is marked `"use client"`. A store cannot be passed from a server component to a client component as a prop; create it inside the client integration.
