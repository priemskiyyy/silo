---
name: simulcast-adapter
description: "Use when Silo values must update live after another device or tab writes them, with @priemskiyyy/silo-simulcast: wrapping an adapter that cannot observe changes, such as http() or cookie(), connecting a realtime channel, announcing writes from the server or from the client, the publication shape, echoes of a device's own writes, reconnects and missed publications, and shutting down the realtime client. Not for the storage adapter underneath (http-adapter, configure-storages)."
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

Read `@priemskiyyy/silo#configure-storages` and `@priemskiyyy/silo-http#http-adapter` first: the bridge wraps a storage adapter such as `http()`.

## Rules

- Announce each write exactly once, from the server that stored it or from `publish`, never both (see Announce each write exactly once).
- Publish physical keys and adapter-level values (see Common Mistakes: Publishing logical keys or decoded values).
- Keep subscribers safe to run twice, because a device can hear its own announcement (see Announce each write exactly once).
- Reload the values that matter when the connection comes back (see Recover publications missed while disconnected).
- Dispose the store first, then call the cleanup that `connect()` returned (see Own the realtime client outside the store).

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

- Swap `broadcastChannel()` for the provider the application runs: Ably, Pusher, Centrifugo, Supabase, Phoenix, MQTT or a WebSocket.
- `channel` is anything with `subscribe(onPublication)` returning a stop. `realtime.channel(name)` fits as it is.

| Option      | Default               | Meaning                                                                                      |
| ----------- | --------------------- | -------------------------------------------------------------------------------------------- |
| `adapter`   | required              | The adapter that holds the data. Its mode, `native`, `keys` and `keyspace` are the bridge's. |
| `channel`   | required              | Delivers publications from other writers.                                                    |
| `publish`   | none                  | Called after each of this device's writes succeeds, for setups where no server announces.    |
| `available` | the wrapped adapter's | Replaces the probe.                                                                          |

## Core Patterns

### Announce each write exactly once

Use this when you decide who tells other devices about a write.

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

- The natural announcer is the server that stored the value. After a successful `PUT` or `DELETE`, it publishes the change on the channel every client subscribes to.
- Without a server in the loop, pass `publish`, as above. The bridge then announces this device's own writes after each write resolves.
- Failed writes are not announced. A `publish` that throws or rejects is ignored, because the data is already durable and the write still succeeds.
- The writing device can hear its own announcement, which is dropped while the write is in flight. After that a primitive is deduplicated, but an object decodes into a new reference and notifies subscribers once more with the same content.
- A message from `publish` also carries `by` and `number`. Pass them on as they are: with them, a late message of an older write is ignored on every device. A server that announces writes neither, so it has to keep the order itself. A backend that validates the message and refuses unknown fields has to allow both.

### Publish the shape the store applies

Use this when a server or a client builds the messages it publishes on the channel.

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

- `key` is the physical key exactly as the adapter saw it, such as `silo:settings` or `silo:users:7:settings`. For `http()` it is the decoded path segment.
- `value` is the adapter-level value, what the wrapped adapter's `get` would return. That is the parsed JSON body for `http()`, and the `{ value, expires: { at } }` envelope for an expiring key.
- A missing `value` is a removal, and `{ key: null }` makes every cached value re-read. Anything else on the channel is ignored, so the channel can carry other traffic.
- The codec's `decode` and the schema still run on the published value. A bad publication reports a `read` error instead of corrupting the snapshot.

### Recover publications missed while disconnected

Use this when the realtime connection can drop, as it does on mobile networks and on sleeping laptops.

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

- `realtime.connection` notifies only when the state changes, so `connected` inside the listener means the connection just came back.
- The rejection of `reload()` is dropped, because a failed read is already reported as a `read` error on the value's status.
- The bridge never re-reads on reconnect, so a change published while the connection was down is missed for good.
- Instead of reloading, configure replay in the transport where it has one, or release the affected scopes and acquire fresh handles once their consumers stopped.

### Own the realtime client outside the store

Use this when the application shuts down, or a test tears the store down.

```ts
import { disconnect, silo } from "src/silo";

export const shutDown = async () => {
  await silo.flush();
  silo.dispose();
  disconnect();
};
```

- `silo.dispose()` stops the bridge's observers and disposes the wrapped adapter.
- It does not close the channel or disconnect the `RealtimeClient`. Call the cleanup that `connect()` returned after disposing the store.

## Common Mistakes

### HIGH: Publishing logical keys or decoded values

Wrong:

```ts
declare const channel: { publish: (data: unknown) => void };

export const announceSettings = (locale: string) => {
  channel.publish({ key: "settings", value: { locale } });
};
```

Correct:

```ts
declare const channel: { publish: (data: unknown) => void };

export const announceSettings = (storedBody: string) => {
  channel.publish({ key: "silo:settings", value: JSON.parse(storedBody) });
};
```

The store matches publications by physical key, so `settings` updates nothing. A decoded value, such as a `Date` for a key whose codec stores ISO strings, reaches the codec's `decode` in the wrong shape and reports a `read` error. Publish the key the adapter used and the value as stored. Source: docs/adapters.md#simulcast-bridge.

### HIGH: Assuming reconnects replay what was missed

Wrong: relying on publications alone.

```ts
import { silo } from "src/silo";

const settings = silo.value("remote.settings");
const applyLocale = () => {
  document.documentElement.lang = settings.get().locale;
};

applyLocale();
export const stopLocale = settings.subscribe(applyLocale);
```

Correct: also reload when the connection comes back.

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

Values stay stale after a dropped connection until the next publication for the same key. Reload on reconnect, or use replay in the transport. A failed reload already shows as a `read` error on the value's status, so the empty `catch` only keeps the rejection from going unhandled. Source: docs/adapters.md#simulcast-bridge.

### MEDIUM: Two announcers for one write

A server that publishes after each `PUT`, plus a client `publish`, puts every change on the channel twice. Other devices apply both, and an object value decodes into a new reference each time, so their subscribers run twice. Choose one announcer. Source: docs/adapters.md#simulcast-bridge.

### MEDIUM: Expecting `dispose()` to disconnect the realtime client

The channel and the `RealtimeClient` belong to the application. Disposing the store leaves the connection open, so disconnect it where it was connected. Source: docs/adapters.md#simulcast-bridge.

### MEDIUM: Relying on `publish` for durability

`publish` runs after the wrapped adapter resolved the write, and its failures are swallowed. Do not persist anything through it, or expect its errors on the value's status. Source: src/simulcast.ts.

## Completion

- Write a value in one tab or device and watch another. If subscribers there do not run without a reload, check that the devtools show the adapter as `<name>+simulcast` and that the publication carries the physical key.
- Watch the channel during one write. If the change arrives twice, remove either the server's announcement or the client's `publish`.
- Drop the realtime connection, write elsewhere, then reconnect. If the value stays stale, reload it from a `realtime.connection` subscription.
- Shut the application down and check the realtime connection. If it stays open, call the cleanup that `connect()` returned after `silo.dispose()`.
