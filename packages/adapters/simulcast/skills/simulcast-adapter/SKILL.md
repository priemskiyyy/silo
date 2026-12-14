---
name: simulcast-adapter
description:
  "Use when Silo values (@priemskiyyy/silo-simulcast) must update live
  when another device or tab writes them: simulcast({ adapter, channel,
  publish, available }) wrapping http(), cookie(), asyncStorage() or any
  adapter without observe, a channel from @priemskiyyy/simulcast's
  RealtimeClient (Ably, Pusher, Centrifugo, Supabase, WebSocket,
  BroadcastChannel), the publication shape with physical keys and
  adapter-level values, server-side announcements versus publish, echoes,
  reconnects and missed publications, and who disposes the realtime client.
  Not for the storage adapter underneath (http-adapter, configure-storages)."
metadata:
  purpose: "Teach how to add live change notifications to a storage adapter with the simulcast bridge: one announcer per write, publications carrying physical keys and adapter-level values, recovery after missed publications, and a realtime client the application owns."
  type: core
  library: "@priemskiyyy/silo-simulcast"
  library_version: "0.1.0"
sources:
  - src/simulcast.ts
  - src/readChange.ts
  - src/types/SimulcastAdapterOptions.ts
  - src/types/SimulcastChannel.ts
  - priemskiyyy/silo:docs/adapters.md
  - priemskiyyy/silo:docs/recipes.md
requires:
  - "@priemskiyyy/silo#configure-storages"
  - "@priemskiyyy/silo-http#http-adapter"
---

# Live updates with the simulcast bridge

This skill builds on `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo-http#http-adapter`.

`simulcast()` wraps an adapter and adds an `observe` fed by a realtime channel. Reads and writes still go to the wrapped adapter, which also decides the mode, `native`, `keys` and keyspace. When a publication arrives, the store applies it as an outside change: the snapshot updates and subscribers run, without a re-read.

## Setup

```sh
pnpm add @priemskiyyy/silo-simulcast @priemskiyyy/simulcast @priemskiyyy/simulcast-broadcast-channel
```

```ts
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import { http } from "@priemskiyyy/silo-http";
import { memory } from "@priemskiyyy/silo-memory";
import { simulcast } from "@priemskiyyy/silo-simulcast";
import { RealtimeClient } from "@priemskiyyy/simulcast";
import { broadcastChannel } from "@priemskiyyy/simulcast-broadcast-channel";
import { z } from "zod";

export const realtime = new RealtimeClient({ adapter: broadcastChannel() });
export const disconnect = realtime.connect();

export const silo = new Silo({
  storages: {
    default: { adapters: [memory()], schema: {} },
    remote: {
      adapters: [
        simulcast({
          adapter: http({ url: "https://api.example.com/kv" }),
          channel: realtime.channel("silo"),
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

Swap `broadcastChannel()` for the provider the application runs (Ably, Pusher, Centrifugo, Supabase, Phoenix, MQTT, a WebSocket). `channel` is anything with `subscribe(onPublication)` returning a stop; `realtime.channel(name)` fits as it is.

| Option      | Default               | Meaning                                                                                      |
| ----------- | --------------------- | -------------------------------------------------------------------------------------------- |
| `adapter`   | required              | The adapter that holds the data. Its mode, `native`, `keys` and `keyspace` are the bridge's. |
| `channel`   | required              | Delivers publications from other writers.                                                    |
| `publish`   | none                  | Called after each of this device's writes succeeds, for setups where no server announces.    |
| `available` | the wrapped adapter's | Replaces the probe.                                                                          |

## Core Patterns

### Announce each write exactly once

The natural announcer is the server that stored the value: after a successful `PUT` or `DELETE`, it publishes the change on the channel every client subscribes to. Without a server in the loop, pass `publish` and the bridge announces this device's own writes after each write resolves:

```ts
import { Silo, value } from "@priemskiyyy/silo";
import { cookie } from "@priemskiyyy/silo-cookie";
import { memory } from "@priemskiyyy/silo-memory";
import { simulcast } from "@priemskiyyy/silo-simulcast";
import { RealtimeClient } from "@priemskiyyy/simulcast";
import { broadcastChannel } from "@priemskiyyy/simulcast-broadcast-channel";

const realtime = new RealtimeClient({ adapter: broadcastChannel() });
export const disconnect = realtime.connect();

const announcements = new BroadcastChannel("silo:preferences");

export const silo = new Silo({
  storages: {
    default: {
      adapters: [
        simulcast({
          adapter: cookie(),
          channel: realtime.channel("silo:preferences"),
          publish: (change) => announcements.postMessage(change),
        }),
        memory(),
      ],
      schema: { units: value<"metric" | "imperial">({ fallback: "metric" }) },
    },
  },
});
```

Failed writes are not announced, and a `publish` that throws or rejects is ignored: the data is already durable, so the write still succeeds. Use either the server or `publish`, not both, or every write arrives twice.

The writing device can hear its own announcement. It is dropped while the write is still in flight; after that, a primitive is deduplicated, but an object decodes into a new reference and notifies subscribers once more with the same content. Keep subscribers safe to run twice.

### Publish the shape the store applies

```ts
type Publication =
  { key: string; value: unknown } | { key: string } | { key: null };

export const announceSaved = (key: string, body: string): Publication => ({
  key,
  value: JSON.parse(body),
});

export const announceRemoved = (key: string): Publication => ({ key });

export const announceEverything = (): Publication => ({ key: null });
```

`key` is the physical key exactly as the adapter saw it (`silo:settings`, `silo:users:7:settings`; for `http()` the decoded path segment). `value` is the adapter-level value, what the wrapped adapter's `get` would return: the parsed JSON body for `http()`, the `{ value, expires: { at } }` envelope for an expiring key. A missing `value` is a removal, and `{ key: null }` makes every cached value re-read. Anything else on the channel is ignored, so it can carry other traffic. The codec's `decode` (and the schema) still runs on the published value, so a bad publication reports a `read` error instead of corrupting the snapshot.

### Recover publications missed while disconnected

```ts
import { realtime, silo } from "src/silo";

export const stopRecovery = realtime.connection.subscribe(() => {
  if (realtime.connection.get() !== "connected") {
    return;
  }

  silo
    .value("remote.settings")
    .reload()
    .catch(() => {});
});
```

`realtime.connection` notifies only when the state changes, so `connected` inside the listener means the connection just came back. The handler drops the rejection of `reload()` because a failed read is already reported as a `read` error on the value's status. The bridge never re-reads on reconnect, so a change published while the connection was down is missed for good. Reload the values that matter when the connection comes back, configure replay in the transport where it has one, or release the affected scopes and acquire fresh handles once their consumers stopped.

### Own the realtime client outside the store

`silo.dispose()` stops the bridge's observers and disposes the wrapped adapter. It does not close the channel or disconnect the `RealtimeClient`: call the cleanup `connect()` returned when the application shuts down, after disposing the store.

## Common Mistakes

### HIGH: Publishing logical keys or decoded values

Wrong: a server that publishes `{ key: "settings", value: { locale: "de" } }` with the schema key, or a `Date` object for a key whose codec stores ISO strings. The store matches publications by physical key, so `settings` updates nothing, and the codec's `decode` receives a value of the wrong shape and reports a `read` error. Publish the key the adapter used and the value as stored. Source: docs/adapters.md#simulcast-bridge.

### HIGH: Assuming reconnects replay what was missed

Values stay stale after a dropped connection until the next publication for the same key. Reload on reconnect or use transport replay, as above. Source: docs/adapters.md#simulcast-bridge.

### MEDIUM: Two announcers for one write

A server that publishes after each `PUT` plus a client `publish` puts every change on the channel twice. Other devices apply both, and an object value decodes into a new reference each time, so their subscribers run twice. Choose one announcer. Source: docs/adapters.md#simulcast-bridge.

### MEDIUM: Expecting `dispose()` to disconnect the realtime client

The channel and the `RealtimeClient` belong to the application. Disposing the store leaves the connection open; disconnect it where it was connected. Source: docs/adapters.md#simulcast-bridge.

### MEDIUM: Relying on `publish` for durability

`publish` runs after the wrapped adapter resolved the write, and its failures are swallowed. Do not persist anything through it or expect its errors on the value's status. Source: src/simulcast.ts.

## Completion

- A write on one device or tab updates subscribers on another without a reload, and the devtools show the adapter as `<name>+simulcast`.
- Each write is announced by exactly one party, with physical keys and adapter-level values.
- After the realtime connection drops and returns, the important values are reloaded.
- Shutdown disposes the store and then disconnects the realtime client.
