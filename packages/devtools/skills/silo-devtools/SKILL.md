---
name: silo-devtools
description: "Use when inspecting a Silo store while developing or debugging with @priemskiyyy/silo-devtools: adding the floating inspector to a React app or to any other page, embedding it in a container or in TanStack Devtools, keeping it out of production builds, finding out why a value shows its fallback or a write was lost, and logging store failures. Not for changing stored data from code (silo-store)."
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

## Rules

- Render the inspector only behind the bundler's development flag (see Common Mistakes: Shipping the inspector to production).
- Render the React components inside `SiloProvider`, or give the store to the class or the plugin yourself (see Common Mistakes: The React component outside a provider).
- Outside React, construct `SiloDevtools` with the store and call `unmount()` on teardown (see Mount the inspector without React).
- When a value shows its fallback, check the storage, the store status, the record and its physical key, in that order (see Find out why a value shows its fallback).
- Scrub event contexts before sending them anywhere (see Report store failures from diagnostics).
- Treat a key missing from the record list as unreached, not lost (see Common Mistakes: Reading a missing record as missing data).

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

The React component reads the store from the nearest `SiloProvider` and follows it when the provider's `silo` changes. Gate it on the bundler's development flag, `import.meta.env.DEV` in Vite, so production builds drop it.

| Option          | Default | Meaning                                                                  |
| --------------- | ------- | ------------------------------------------------------------------------ |
| `initialIsOpen` | `false` | Opens the panel on the first visit; later visits restore the last state. |
| `maxEvents`     | `200`   | How many timeline events are kept, clamped to 1 to 1000.                 |

## Core Patterns

### Mount the inspector without React

Use this when the application renders with Vue, Solid, Svelte or plain DOM code.

```ts
import { SiloDevtools } from "@priemskiyyy/silo-devtools";
import { silo } from "src/silo";

export const mountDevtools = () => {
  const devtools = new SiloDevtools({ silo });

  devtools.mount(document.body.appendChild(document.createElement("div")));

  return () => devtools.unmount();
};
```

- Vue, Solid and Svelte have no wrapper. Construct the class in the component's mounted hook, mount it into the element the component rendered, and call `unmount()` on teardown.
- Mounting the same instance twice throws.
- `setSilo(next)` points the inspector at a rebuilt store.
- `unmount()` stops recording. The recorded events reappear on the next mount.

### Embed the inspector in a page or a devtools shell

Use this when the inspector should fill a container of your own, or sit in TanStack Devtools next to other panels.

```ts
import {
  SiloDevtoolsPanel,
  siloDevtoolsPlugin,
} from "@priemskiyyy/silo-devtools";
import { silo } from "src/silo";

export const mountInspector = (container: HTMLElement) => {
  const panel = new SiloDevtoolsPanel({ silo });

  panel.mount(container, { theme: "dark" });

  return () => panel.unmount();
};

export const devtoolsPlugins = [siloDevtoolsPlugin({ silo })];
```

- `SiloDevtoolsPanel` fills its container and has no launcher, close button or docking. Without `theme` it follows the system color scheme.
- React has a `SiloDevtoolsPanel` component with `theme` and `maxEvents` props.
- Pass the plugin in the shell's `plugins`. Import it from `@priemskiyyy/silo-devtools/react` for `@tanstack/react-devtools`, and from the package root for `TanStackDevtoolsCore`.
- The plugin takes the store explicitly, because the shell usually renders outside `SiloProvider`.

### Find out why a value shows its fallback

Use this when a value reads its fallback on a device that had data, or a write seems lost.

```ts
import { silo } from "src/silo";

export const describeStore = () => {
  const snapshot = silo.diagnostics.get();

  return {
    store: snapshot.status.state,
    adapters: snapshot.storages.map(
      (storage) => `${storage.name}: ${storage.adapter}`,
    ),
    records: snapshot.records.map(
      (record) => `${record.physicalKey}: ${record.status.state}`,
    ),
  };
};
```

Work down this table in order. The inspector shows the same data as the snapshot above, plus the event timeline.

| Where to look                     | What you see                   | What it means                                                                                                                                                                  |
| --------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The storage in the sidebar        | Amber                          | The storage runs on `memory()`. Unless memory is intended, every earlier candidate's probe failed or it threw while starting, and the data sits untouched in the real backend. |
| The header                        | Stuck in migrating, or error   | The store never opened its gate, so no record hydrated.                                                                                                                        |
| The record's "hydrate landed" row | Absent                         | Nothing is stored at that physical key.                                                                                                                                        |
| The record's "hydrate landed" row | Expired                        | The stored value passed its expiry.                                                                                                                                            |
| The record's "hydrate landed" row | Invalid, with a decode cause   | The stored data failed the codec or schema.                                                                                                                                    |
| The record's physical key         | Differs from the backend's key | A different namespace or scope composed a different key. Two storages with the same namespace compose the same key.                                                            |
| An "outside dropped" event        | With a reason                  | Another tab wrote while this tab had a write in flight, and the local write won.                                                                                               |
| An "outside dropped" event        | With a cause                   | The change from outside would not decode.                                                                                                                                      |

- Records appear only for keys this store reached through `silo.value(key)`, a framework hook or `clear()`.
- A key missing from the list was never reached in this store, or its scope was released. It was not lost.

### Report store failures from diagnostics

Use this when failures the store reports should reach your logging or monitoring.

```ts
import { silo } from "src/silo";

const reported = new Set([
  "write refused",
  "migration failed",
  "observation failed",
]);

export const stopReporting = silo.diagnostics.events.subscribe((event) => {
  if (!reported.has(event.type)) {
    return;
  }

  console.error(event.type, event.storage, event.key, event.context);
});
```

- `silo.diagnostics.get()` returns the store's status, its migration version, its storages and its cached records.
- Each event carries its source, type, storage, key, timestamp and context. Events are assembled only while someone listens.
- Event types are plain strings, so treat an unknown one as informational.
- Contexts can carry error causes with application or SDK data, so scrub them before sending them anywhere.

## Common Mistakes

### HIGH: Shipping the inspector to production

Wrong:

```tsx
import { SiloDevtools } from "@priemskiyyy/silo-devtools/react";
import { SiloProvider } from "@priemskiyyy/silo-react";
import type { PropsWithChildren } from "react";
import { silo } from "src/silo";

export const Providers = ({ children }: PropsWithChildren) => (
  <SiloProvider silo={silo}>
    {children}
    <SiloDevtools />
  </SiloProvider>
);
```

Correct:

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

The unconditional panel ships to every user, and its Set and Remove buttons write real values through the store. Source: docs/devtools.md#mount-it.

### MEDIUM: The React component outside a provider

`<SiloDevtools />` and the React `SiloDevtoolsPanel` read the store from `SiloProvider`. Without a provider they throw `Silo hooks must be used within a SiloProvider.` Render them inside the provider, or use `siloDevtoolsPlugin({ silo })` or the class with an explicit store. Source: src/react.ts.

### MEDIUM: Trusting redaction with real data

Values stay hidden until "Show values" is ticked. A property whose name contains one of these words, in any letter case, always reads `[Redacted]`:

- token
- authorization
- password
- secret
- cookie

Redaction matches property names only. A token stored under another name, or inside an error cause, is shown and copied in full. Inspect copied context before sharing it. Source: docs/devtools.md#record-events.

### MEDIUM: Reading a missing record as missing data

Diagnostics create no demand, so the list holds only keys the running code reached. A stored key that no screen has acquired yet does not appear. Acquire it, or open the screen, before concluding the data is gone. Source: docs/devtools.md#inspect-storages-and-records.

## Completion

- The inspector appears in development, and its code is absent from the production bundle. If the bundle contains it, gate the render on the bundler's development flag.
- Each storage in the sidebar names the intended adapter. If one is amber without an explanation, find which candidate's probe failed or threw while starting.
- Every fallback report is traced to a probe, a migration, a hydrate outcome or a physical-key mismatch. If it is not, work down the table in Find out why a value shows its fallback again.
- Monitoring built on `silo.diagnostics` scrubs contexts before sending them. If it forwards raw contexts, remove application and SDK data first.
