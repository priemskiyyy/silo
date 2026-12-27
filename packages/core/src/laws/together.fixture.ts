import { createStorageAdapter } from "src/generators/createStorageAdapter";
import type { SiloValue } from "src/types/SiloValue";
import type { StorageChange } from "src/types/StorageChange";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";

const KEY = "silo:word";
const FALLBACK = "none";

type Raw = string | undefined;

/**
 * What an adapter does when it hears of a change. It asks the storage again, or it trusts what the
 * message says. The storage itself can also tell everybody what it took, the one who wrote included.
 */
export type Hearing =
  "asks the storage" | "trusts the message" | "is told by the storage";

type Request = { reach: () => void; answer: () => void; isReached: boolean };

type Message = { raw: Raw };

/**
 * One tab of an origin. Its storage answers in the order it was asked, as a database does, but a
 * message from the other tab can come at any moment before or after an answer.
 */
type Tab = {
  requests: Request[];
  messages: Message[];
  listeners: Set<(change: StorageChange) => void>;
  words: string[];
};

const createTab = (words: string[]): Tab => ({
  requests: [],
  messages: [],
  listeners: new Set(),
  words: [...words],
});

const settled = () => new Promise((resolve) => setImmediate(resolve));

const createAdapter = (
  mode: "sync" | "async",
  tab: Tab,
  shared: { raw: Raw },
  tellOthers: (message: Message) => void,
) => {
  const write = (raw: Raw) => {
    shared.raw = raw;
    tellOthers({ raw });
  };

  const observe = (listener: (change: StorageChange) => void) => {
    tab.listeners.add(listener);

    return () => {
      tab.listeners.delete(listener);
    };
  };

  const parts = {
    name: "shared",
    native: null,
    available: () => true,
    dispose: () => {},
    observe,
  };

  if (mode === "sync") {
    return createStorageAdapter({
      ...parts,
      mode: "sync",
      get: () => shared.raw,
      set: (_key, raw) => write(String(raw)),
      remove: () => write(undefined),
    });
  }

  const ask = <TAnswer>(reach: () => TAnswer) =>
    new Promise<TAnswer>((resolve) => {
      const request: Request = {
        isReached: false,
        reach: () => {
          const answer = reach();

          request.isReached = true;
          request.answer = () => resolve(answer);
        },
        answer: () => {},
      };

      tab.requests.push(request);
    });

  return createStorageAdapter({
    ...parts,
    mode: "async",
    get: () => ask(() => shared.raw),
    set: (_key, raw) => ask(() => write(String(raw))),
    remove: () => ask(() => write(undefined)),
  });
};

/** Lets the first request of a tab reach the storage, or lets its answer come back. */
const move = (tab: Tab) => {
  const [request] = tab.requests;

  if (request === undefined) {
    return;
  }

  if (!request.isReached) {
    request.reach();
    return;
  }

  tab.requests.shift();
  request.answer();
};

/**
 * Plays every order in which two tabs can write, reach their storage, get an answer and hear of
 * each other, and answers the stories that end with a tab that shows something else than is stored.
 */
export const listWrongEnds = async (
  mode: "sync" | "async",
  hearing: Hearing,
  words: { left: string[]; right: string[] },
) => {
  const wrong: string[] = [];
  let count = 0;

  // Which choice was taken at each step, and how many there were. The last one that has more moves on.
  let path: { taken: number; of: number }[] = [];

  const playNext = async () => {
    const shared: { raw: Raw } = { raw: undefined };
    const left = createTab(words.left);
    const right = createTab(words.right);

    const open = (tab: Tab, other: Tab) =>
      new Silo({
        storages: {
          default: {
            adapters: [
              createAdapter(mode, tab, shared, (message) => {
                other.messages.push(message);

                if (hearing === "is told by the storage") {
                  tab.messages.push(message);
                }
              }),
            ],
            schema: { word: value({ fallback: FALLBACK }) },
          },
        },
      });

    const seats: { name: string; tab: Tab; word: SiloValue<string> }[] = [
      { name: "left", tab: left, word: open(left, right).value("word") },
      { name: "right", tab: right, word: open(right, left).value("word") },
    ];

    for (const { tab } of seats) {
      move(tab);
      move(tab);
    }

    await settled();

    const listChoices = () =>
      seats.flatMap(({ name, tab, word }) => {
        const choices: { says: string; act: () => void }[] = [];
        const [next] = tab.words;
        const [request] = tab.requests;
        const [message] = tab.messages;

        if (next !== undefined) {
          choices.push({
            says: `${name} writes ${next}`,
            act: () => {
              tab.words.shift();
              word.set(next);
            },
          });
        }

        if (request !== undefined) {
          choices.push({
            says: `${name} ${request.isReached ? "gets an answer" : "reaches the storage"}`,
            act: () => move(tab),
          });
        }

        if (message !== undefined) {
          choices.push({
            says: `${name} hears a message`,
            act: () => {
              tab.messages.shift();
              hear(tab, message);
            },
          });
        }

        return choices;
      });

    const report = (tab: Tab, raw: Raw) => {
      for (const listener of [...tab.listeners]) {
        listener({ key: KEY, value: raw });
      }
    };

    const hear = (tab: Tab, message: Message) => {
      if (hearing !== "asks the storage") {
        report(tab, message.raw);
        return;
      }

      if (mode === "sync") {
        report(tab, shared.raw);
        return;
      }

      const request: Request = {
        isReached: false,
        reach: () => {
          const { raw } = shared;

          request.isReached = true;
          request.answer = () => report(tab, raw);
        },
        answer: () => {},
      };

      tab.requests.push(request);
    };

    const story: string[] = [];

    for (
      let choices = listChoices(), at = 0;
      choices.length > 0;
      choices = listChoices(), at += 1
    ) {
      const step = path[at] ?? { taken: 0, of: choices.length };

      path[at] = step;

      const choice = choices[step.taken];

      story.push(choice?.says ?? "nothing");
      choice?.act();
      await settled();
    }

    count += 1;

    for (const { name, word } of seats) {
      if (word.get() !== (shared.raw ?? FALLBACK)) {
        wrong.push(
          `${name} shows ${word.get()}, and ${shared.raw} is stored: ${story.join(", ")}`,
        );
      }
    }
  };

  const goOn = () => {
    while (path.length > 0) {
      const last = path.at(-1);

      if (last !== undefined && last.taken + 1 < last.of) {
        path = [...path.slice(0, -1), { taken: last.taken + 1, of: last.of }];
        return true;
      }

      path = path.slice(0, -1);
    }

    return false;
  };

  do {
    await playNext();
  } while (goOn());

  return { count, wrong };
};
