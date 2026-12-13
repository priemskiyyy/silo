---
name: silo-devtools
description: "Use when inspecting a Silo store while developing or debugging
  (@priemskiyyy/silo-devtools): the SiloDevtools floating panel and
  SiloDevtoolsPanel embedded inspector, the React components from
  @priemskiyyy/silo-devtools/react, siloDevtoolsPlugin for TanStack Devtools,
  keeping them out of production builds, which adapter each storage chose,
  cached records and physical keys, the event timeline, hidden and redacted
  values, diagnosing a value that reads its fallback, and reading
  silo.diagnostics for custom logging. Not for changing stored data from code
  (silo-store)."
metadata:
  purpose: "Teach how to mount the Silo inspector only in development, read what it shows (chosen adapters, reached records, physical keys, hydrate outcomes, write and migration events) to diagnose fallbacks and lost writes, and build monitoring on silo.diagnostics without creating demand."
  type: core
  library: "@priemskiyyy/silo-devtools"
  library_version: "0.1.0"
sources:
  - src/SiloDevtools.ts
  - src/SiloDevtoolsPanel.ts
  - src/siloDevtoolsPlugin.ts
  - src/react.ts
  - priemskiyyy/silo:docs/devtools.md
requires:
  - "@priemskiyyy/silo#silo-store"
---

# Silo devtools

This skill builds on `@priemskiyyy/silo#silo-store`: the inspector shows that store's storages, records and events.

The inspector renders in a shadow root and reads `silo.diagnostics`, which creates no demand: listing records reads nothing from an adapter. Its Set and Remove buttons write through the store's own API, so listeners, codecs and adapters see them like any other write.

## Setup

```sh
pnpm add -D @priemskiyyy/silo-devtools
```

```tsx
/// <reference types="vite/client" />
import { SiloDevtools } from "@priemskiyyy/silo-devtools/react";
import { SiloProvider } from "@priemskiyyy/silo-react";
import type { PropsWithChildren } from "react";
import { silo } from "src/silo";

export const Providers = ({ children }: PropsWithChildren) => (
  <SiloProvider silo={silo}>
    {children}
    {import.meta.env.DEV ? <SiloDevtools /> : null}
  </SiloProvider>
);
```

The React component reads the store from the nearest `SiloProvider` and follows it when the provider's `silo` changes. Gate it on the bundler's development flag (`import.meta.env.DEV` in Vite) so production builds drop it.

| Option          | Default | Meaning                                                                  |
| --------------- | ------- | ------------------------------------------------------------------------ |
| `initialIsOpen` | `false` | Opens the panel on the first visit; later visits restore the last state. |
| `maxEvents`     | `200`   | Timeline events kept, clamped to 1 to 1000.                              |

## Core Patterns

### Mount without React

```ts
import { SiloDevtools } from "@priemskiyyy/silo-devtools";
import { silo } from "src/silo";

export const mountDevtools = () => {
  const devtools = new SiloDevtools({ silo });

  devtools.mount(document.body.appendChild(document.createElement("div")));

  return () => devtools.unmount();
};
```

Vue, Solid and Svelte have no wrapper: construct the class in the component's mounted hook, mount it into the element the component rendered, and call `unmount()` on teardown. Mounting the same instance twice throws. `setSilo(next)` points it at a rebuilt store. `unmount()` stops recording; recorded events reappear on the next mount.

### Embed the inspector or add it to TanStack Devtools

```ts
import { SiloDevtoolsPanel } from "@priemskiyyy/silo-devtools";
import { silo } from "src/silo";

export const mountInspector = (container: HTMLElement) => {
  const panel = new SiloDevtoolsPanel({ silo });

  panel.mount(container, { theme: "dark" });

  return () => panel.unmount();
};
```

`SiloDevtoolsPanel` fills its container, with no launcher, close button or docking; without `theme` it follows the system scheme. React has a `SiloDevtoolsPanel` component with `theme` and `maxEvents` props. In an application that already renders TanStack Devtools, pass `siloDevtoolsPlugin({ silo })` in its `plugins` (`@priemskiyyy/silo-devtools/react` for `@tanstack/react-devtools`, the package root for `TanStackDevtoolsCore`). The plugin takes the store explicitly because the shell usually renders outside `SiloProvider`.

### Diagnose a value that reads its fallback

1. Find the storage in the sidebar. Amber marks a storage running on `memory()`. Unless memory is the intended backend, every earlier candidate's probe failed or it threw while starting, and the data sits untouched in the real backend.
2. Read the header. A store stuck in `migrating` or in `error` never opened the gate, so no record hydrated.
3. Select the record and read its `hydrate landed` row: `absent` (nothing at that physical key), `expired`, or `invalid` with the decode cause.
4. Compare the record's physical key with the backend's keys: a different namespace or scope composes a different key, and two storages with the same namespace compose the same one.
5. `outside dropped` with a `reason` means another tab wrote while this tab had a write in flight, and the local write won; with a `cause`, the change would not decode.

Records appear only for keys this store reached through `silo.value(key)`, a framework hook or `clear()`. A key missing from the list was never reached in this store, or its scope was released; it was not lost.

### Report failures from `silo.diagnostics`

```ts
import type { SiloDiagnosticEvent } from "@priemskiyyy/silo";
import { silo } from "src/silo";

const reported = new Set([
  "write refused",
  "migration failed",
  "observation failed",
]);

export const stopReporting = silo.diagnostics.events.subscribe(
  (event: SiloDiagnosticEvent) => {
    if (reported.has(event.type)) {
      console.error(event.type, event.storage, event.key, event.context);
    }
  },
);
```

`silo.diagnostics.get()` returns `{ status, version, storages, records }`; `events.subscribe` receives each event with `source`, `type`, `storage`, `key`, `timestamp` and `context`. Events are assembled only while someone listens. Event types are plain strings: treat an unknown one as informational. Contexts can carry error causes with application or SDK data, so scrub them before sending them anywhere.

## Common Mistakes

### HIGH: Shipping the inspector to production

Rendering `<SiloDevtools />` unconditionally ships the panel to every user, and its Set and Remove buttons write real values through the store. Gate it on the bundler's development flag, as in Setup. Source: docs/devtools.md#mount-it.

### MEDIUM: The React component outside a provider

`<SiloDevtools />` and the React `SiloDevtoolsPanel` read the store from `SiloProvider` and throw `Silo hooks must be used within a SiloProvider.` without one. Render them inside the provider, or use `siloDevtoolsPlugin({ silo })` or the class with an explicit store. Source: src/react.ts.

### MEDIUM: Trusting redaction with real data

Values are hidden until "Show values" is ticked, and properties named like `token`, `authorization`, `password`, `secret` or `cookie` read `[Redacted]`, but redaction matches property names only. A token stored under another name, or inside an error cause, is shown and copied in full. Inspect copied context before sharing it. Source: docs/devtools.md#record-events.

### MEDIUM: Reading a missing record as missing data

Diagnostics create no demand, so the list holds only keys the running code reached. A stored key that no screen has acquired yet does not appear; acquire it (or open the screen) before concluding the data is gone. Source: docs/devtools.md#inspect-storages-and-records.

## Completion

- The inspector appears in development and is absent from the production bundle.
- Each storage in the sidebar names the intended adapter; amber storages are explained.
- Fallback reports were traced to a probe, a migration, a hydrate outcome or a physical-key mismatch with the steps above.
- Any monitoring built on `silo.diagnostics` scrubs contexts before sending them.
