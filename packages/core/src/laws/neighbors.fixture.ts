import type { Moment } from "src/laws/orders.fixture";
import { createMockAdapter } from "src/mock/createMockAdapter";
import { assertUnreachable } from "src/utils/common/assertUnreachable";
import { Silo } from "src/utils/Silo";
import { value } from "src/utils/value";

type Key = "session" | "guest";

export type Act =
  | "set session"
  | "set guest"
  | "remove session"
  | "remove guest"
  | "clear"
  | "release";

export type Reaction = { moment: Moment; at: number; act: Act };

export const EVERY_ACT: Act[] = [
  "set session",
  "set guest",
  "remove session",
  "remove guest",
  "clear",
  "release",
];

const KEYS: Key[] = ["session", "guest"];

const settled = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Plays one order against two values of one store. The storage is healthy and nobody else writes,
 * so the last thing that the application did to a value is what it has to find at the end. An act
 * from inside a callback comes after the one that it interrupts.
 */
export const playNeighbors = async (
  mode: "sync" | "async",
  acts: Act[],
  reaction?: Reaction,
) => {
  const broken = new Set<string>();
  const mock =
    mode === "sync"
      ? createMockAdapter()
      : createMockAdapter({ mode: "async" });

  const expected = new Map<Key, string>();

  for (const key of KEYS) {
    mock.store.set(`silo:${key}`, "stored");
    expected.set(key, "stored");
  }

  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { session: value<string>(), guest: value<string>() },
      },
    },
  });

  const count: Record<Moment, number> = { value: 0, status: 0, event: 0 };
  const known = new Set<object>();
  const waiting = new Set<string>();
  let written = 0;
  let isPlaying = true;

  const react = (moment: Moment) => {
    if (!isPlaying) {
      return;
    }

    const at = count[moment];

    count[moment] += 1;

    if (reaction?.moment === moment && reaction.at === at) {
      perform(reaction.act);
    }
  };

  const reach = (key: Key) => {
    const handle = silo.value(key);

    if (!known.has(handle)) {
      known.add(handle);
      handle.subscribe(() => react("value"));
      handle.status.subscribe(() => react("status"));
    }

    return handle;
  };

  const watch = (name: string, promise: Promise<void>) => {
    waiting.add(name);
    promise.then(
      () => waiting.delete(name),
      () => broken.add(`a ${name} rejects`),
    );
  };

  const set = (key: Key) => {
    const handle = reach(key);

    written += 1;

    const next = `mine ${written}`;

    expected.set(key, next);
    handle.set(next);
  };

  const remove = (key: Key) => {
    const handle = reach(key);

    expected.delete(key);
    handle.remove();
  };

  const perform = (act: Act) => {
    if (act === "set session") {
      set("session");
    } else if (act === "set guest") {
      set("guest");
    } else if (act === "remove session") {
      remove("session");
    } else if (act === "remove guest") {
      remove("guest");
    } else if (act === "clear") {
      expected.clear();
      watch("clear", silo.clear());
    } else if (act === "release") {
      watch("release", silo.release());
    } else {
      assertUnreachable(act);
    }
  };

  silo.diagnostics.events.subscribe(() => react("event"));

  for (const act of acts) {
    perform(act);
    await settled();
  }

  isPlaying = false;

  for (const key of KEYS) {
    const handle = reach(key);

    await handle.hydrated();
    await settled();

    if (silo.value(key).get() !== expected.get(key)) {
      broken.add(`${key} does not show what was done last`);
    }

    if (mock.store.get(`silo:${key}`) !== expected.get(key)) {
      broken.add(`${key} is not stored as it was done last`);
    }
  }

  for (const name of waiting) {
    broken.add(`a ${name} is never answered`);
  }

  silo.dispose();

  return [...broken];
};
