# The app has to remember things on the badge of the courier

Couriers share the terminals of a depot. Each one puts a badge into the terminal, and the badge has a little storage. The shell gives it to the app as `Badge` in `src/badge.ts`. Use `@priemskiyyy/silo` and `@priemskiyyy/silo-memory`, which are installed.

The tests of the reviewer call the functions exactly as they are written here. Done means that `npm run check` is green, that each part has a test of its own, and that there is no `any`, no type assertion (`as`), no `!` and no silenced error in `src`.

## 1. The adapter

`src/fromBadge.ts` exports `fromBadge(badge)`, an adapter for Silo.

- Other programs write to the badge too. The app shows what they wrote as soon as the badge tells about it.
- The app never shows something older than what the badge holds.
- When the badge cannot be read while it tells about a change, the app goes on showing what it had, and the status of the value says that there was an error.
- When the badge refuses a write, the status of the value says so.
- The badge belongs to the shell. When the store is disposed, nothing listens to the badge any more, and the badge still works.

## 2. The store

`src/openStore.ts` exports `openStore(badge, now)`, a `Silo`. `now` answers the time in milliseconds.

- `store.value("theme")` is `"light"` or `"dark"`. It is `"light"` when nothing is stored, or something else.
- `store.scope("people:<name>")` has what belongs to one person: `value("parcels")`, a list of strings that is empty at first, and `value("pin")`, a string that a store does not load any more eight hours after it was set.
- Without a badge in the terminal the app starts and works. It only does not remember.

### Badges that are in use

The app of last year wrote its own slots, as plain text: `theme` holds `night` or `day`, and `parcels/<name>` holds the parcels of a person with a comma between them, like `17,204`. Who comes with such a badge finds the theme and the parcels in the new app. The old slots are gone then, and an old slot never replaces what the new app wrote.

Slots that belong to other programs stay as they are. Their text can be anything.

## 3. The end of a shift

`src/signOut.ts` exports `signOut(store, name)`, which answers a promise. When it is done, the badge holds nothing of that person, and who signs in with that name again starts from the beginning. The theme and other people stay as they are. When the badge refuses, the promise rejects.
