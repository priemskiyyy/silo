---
description: "Where Silo adapters are tested: contract suites, real browser tests, filesystem and SQLite tests, SDK fakes, and gaps in platform coverage."
---

# Test coverage by backend

Every shipped adapter runs the shared storage contract suite and has tests for
its own behavior. The environment matters: a fake client can check our adapter's
calls without exercising a device, service, or its permissions.

This page describes the tests in the repository. It is not a claim that every
supported SDK version or device has been tested.

## Verification matrix

| Adapter                    | Contract and unit environment                                                                                                           | Additional integration coverage in this repository                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| memory                     | Real JavaScript `Map`                                                                                                                   | Used throughout core and framework tests                                                                             |
| localStorage               | jsdom; synthetic storage events                                                                                                         | Chromium, Firefox, WebKit: reload persistence and cross-tab delivery                                                 |
| sessionStorage             | jsdom; synthetic storage events                                                                                                         | Chromium, Firefox, WebKit: reload persistence and tab isolation                                                      |
| IndexedDB                  | `fake-indexeddb`                                                                                                                        | Chromium, Firefox, WebKit: structured values, reloads, transaction timing, and adapter-to-adapter notifications      |
| cookie                     | jsdom                                                                                                                                   | Fieldbook browser tests exercise storing and reloading values                                                        |
| searchParams               | jsdom                                                                                                                                   | Fieldbook browser tests exercise URL filters and cross-tab URL sharing; two tabs write at one moment                 |
| chrome-storage             | Fake storage area and events                                                                                                            | No browser-extension installation tests                                                                              |
| MMKV                       | Fake native store; the types of MMKV 3.3.3 and 4.3.2; MMKV 4.3.2 in an app on an iPhone 12 Pro (iOS 18.3) and a Galaxy A14 (Android 15) | MMKV 3 ran nowhere                                                                                                   |
| AsyncStorage               | Fake SDK                                                                                                                                | No device tests                                                                                                      |
| Expo SecureStore           | Fake SDK                                                                                                                                | No device or biometric-prompt tests                                                                                  |
| react-native-keychain      | Fake SDK                                                                                                                                | No device or keychain-permission tests                                                                               |
| Capacitor Preferences      | Fake plugin                                                                                                                             | No installed application tests                                                                                       |
| iCloud                     | Fake native module and notifications                                                                                                    | No device, account, or iCloud synchronization tests                                                                  |
| JSON file                  | Real temporary files through Node                                                                                                       | Filesystem behavior is exercised locally                                                                             |
| SQLite                     | Real `node:sqlite` in-memory database                                                                                                   | Once by hand on `bun:sqlite`; better-sqlite3 not run                                                                 |
| electron-store             | Fake store and change events                                                                                                            | No Electron process tests                                                                                            |
| Tauri store                | Fake plugin and events                                                                                                                  | No Tauri application tests                                                                                           |
| Redis                      | Fake client                                                                                                                             | A real Redis 8.8 with ioredis 6, node-redis 6 and `@upstash/redis` behind a local REST proxy; no Redis at a provider |
| Cloudflare KV              | Fake namespace                                                                                                                          | `workerd`, the runtime of Cloudflare, on one machine: every write is seen at once there. No deployed Worker          |
| Cloudflare Durable Objects | Fake storage                                                                                                                            | `workerd`, with SQLite and with the old storage. No deployed Durable Object                                          |
| unstorage                  | Real library with its memory driver                                                                                                     | Other drivers are not exercised                                                                                      |
| HTTP                       | Simulated server supplied as `fetch`                                                                                                    | Fieldbook uses an in-page server; no external HTTP service tests                                                     |
| Simulcast                  | Fake channel and sync/async mock adapters                                                                                               | Fieldbook exercises browser messaging; no hosted realtime-provider tests                                             |

The IndexedDB Blob case runs on Chromium and Firefox and is skipped on WebKit
in the checked-in browser suite. Other structured-value tests still run there.
The browser suite does not currently fill an origin to force a real quota error;
quota failures are simulated in unit tests and the demo.

## What the checks cover

`pnpm check` builds the packages and examples, checks the types with TypeScript 6
and 7, ESLint, and formatting, and runs unit and garbage-collection tests.
`pnpm test:any` fails on a type that TypeScript inferred as `any`, and
`pnpm test:lint` proves that each lint rule still rejects what it is there for. Core tests cover write
ordering, interrupted migrations, scope release, expiry, and observation using
a controlled mock adapter.

`pnpm test:servers` runs the contract suite against a real Redis in Docker and
against Cloudflare's `workerd`, with keys and values that a server could take for
something else.

`pnpm test:browser` runs the dedicated storage fixture in Chromium, Firefox, and
WebKit. `pnpm test:examples` runs the Fieldbook application at phone and desktop
sizes. Browser binaries must be installed first:

```sh
pnpm exec playwright install chromium firefox webkit
pnpm test:browser
pnpm test:examples
```

`pnpm test:package` installs all packed packages into a separate consumer and
checks their declarations and imports. This catches packaging and public-type
problems, not backend behavior. `pnpm check:release` includes the storage browser
suite, package checks, and documentation checks; run `test:examples` separately
for the Fieldbook interaction suite.

`pnpm attack` plays random stories and every short order against
[the laws](internals/architecture.md#the-laws), and plants mistakes that a test
has to notice. It runs every night. It uses controlled adapters, so it says
nothing about a device or a service.

## What never ran

- A phone, a tablet or a simulator, with any adapter but MMKV. The other native
  adapters met only fakes with the shape of their SDK.
- iCloud with an account, and a prompt for biometrics or a passcode.
- A Redis at a provider, a deployed Worker, an Electron or Tauri application, and
  a browser extension.
- An application that dies while a write is open. What is on its way then can be
  lost, and Silo cannot know it. Wait for `flush()` before you say that something
  is saved.
- Two tabs that write at the same moment in Firefox and WebKit. In Chromium that
  was played by hand, and a model of it runs in `pnpm check`.

## Ten minutes with a real phone

The [Expo example](https://github.com/priemskiyyy/silo/tree/main/examples/expo)
uses AsyncStorage and SecureStore. Install and start it as its README says, open
it in Expo Go, and try this. Write down the phone, its version and what differed.

1. In **Notebook** write a draft, press **Save now**, and close the application
   from the list of open ones. Open it again: the draft is there.
2. Write something, do not press **Save now**, and close it at once. Note whether
   the last words are there. Either answer is allowed.
3. Write something, go to the home screen, wait a minute, and come back. The text
   is there, and no error is shown.
4. In **Storage** save the demo token and close the application. Open it again:
   the token is there.
5. Restart the phone, unlock it, and open the application. Draft and token are
   there.
6. Release the workspace cache in **Storage** and go back to **Notebook**. The
   draft comes back.
7. Remove the application, install it again, and look at the token. iOS can keep
   it and Android does not. The draft is gone on both, unless a backup restored
   it.

Step 7 needs a build of your own, because Expo Go keeps its data for all
projects. Steps 1 to 6 do not.

## Test an application on its actual backend

Before depending on a device or service adapter, test the operations your
application uses in that environment. Useful cases include:

- Read a value after a process restart or page reload.
- Reject an open, read, or write through the platform's actual permission model.
- Run an old-data migration, including retry after a saved-data/failed-checkpoint
  interruption.
- Observe a change from a second tab, process, or device if your application
  requires live updates.

The [adapter conformance guide](testing-adapters.md) shows how to run the shared
suite against a real SDK instance. [Application testing](testing.md) covers fast,
deterministic tests with the mock adapter.
