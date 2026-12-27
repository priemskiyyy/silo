import { Silo, value } from "@priemskiyyy/silo";
import type { StorageChange } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { searchParams } from "src/searchParams";
import { beforeEach, expect, test, vi } from "vitest";

const KEY = "silo:theme";

const observe = (adapter: ReturnType<typeof searchParams>) => {
  const changes: StorageChange[] = [];

  if (typeof adapter.observe !== "function") {
    throw new Error("the adapter must observe navigation");
  }

  return { changes, stop: adapter.observe((change) => changes.push(change)) };
};

beforeEach(() => {
  history.replaceState(null, "", "/");
});

test("the factory describes the page and resolves it on first use", () => {
  const adapter = searchParams();

  expect(adapter.name).toBe("search-params");
  expect(adapter.mode).toBe("sync");
  expect(adapter.native).toBe(location);
  expect(adapter.available()).toBe(true);
  adapter.dispose();
});

test("a value is one JSON parameter, and every other parameter and the fragment stay", () => {
  history.replaceState(null, "", "/page?foreign=1#keep");
  const adapter = searchParams();

  adapter.set(KEY, "dark");

  expect(location.search).toBe("?foreign=1&silo%3Atheme=%22dark%22");
  expect(location.hash).toBe("#keep");
  expect(location.pathname).toBe("/page");
  expect(adapter.get(KEY)).toBe("dark");
  expect(adapter.keys?.()).toEqual(["foreign", KEY]);

  adapter.set(KEY, undefined);

  expect(location.search).toBe("?foreign=1");
  expect(adapter.get(KEY)).toBeUndefined();
  adapter.dispose();
});

test.each([
  ["?q=a%20b&debug&ids=1,2", "a space, a name without a value and a comma"],
  ["?city=Orl%E9ans", "a parameter that is not UTF-8"],
  ["?a=1&&b=2&?c=3", "an empty part and a question mark in a name"],
  ["?&?", "a parameter that is only a question mark"],
])("a write and a removal leave %s as it is: %s", (foreign) => {
  history.replaceState(null, "", `/${foreign}`);
  const adapter = searchParams();

  adapter.set("filter", "open");
  expect(location.search).toBe(`${foreign}&filter=%22open%22`);
  expect(adapter.get("filter")).toBe("open");

  adapter.remove("filter");
  expect(location.search).toBe(foreign);
  adapter.dispose();
});

test("a fragment that is no parameter stays beside the ones that are", () => {
  history.replaceState(null, "", "/#section");
  const adapter = searchParams({ hash: true });

  adapter.set(KEY, "dark");
  expect(location.hash).toBe("#section&silo%3Atheme=%22dark%22");

  adapter.remove(KEY);
  expect(location.hash).toBe("#section");
  adapter.dispose();
});

test("a write replaces its parameter in place, wherever and however often it stands", () => {
  history.replaceState(null, "", "/?silo:theme=1&a=1&silo%3Atheme=2&b=2");
  const adapter = searchParams();

  adapter.set(KEY, "dark");
  expect(location.search).toBe("?silo%3Atheme=%22dark%22&a=1&b=2");

  adapter.remove(KEY);
  expect(location.search).toBe("?a=1&b=2");
  adapter.dispose();
});

test("with hash the parameters live in the fragment and the query stays", () => {
  history.replaceState(null, "", "/?foreign=1");
  const adapter = searchParams({ hash: true });

  adapter.set(KEY, { open: true });

  expect(location.hash).toBe("#silo%3Atheme=%7B%22open%22%3Atrue%7D");
  expect(location.search).toBe("?foreign=1");
  expect(adapter.get(KEY)).toEqual({ open: true });

  adapter.remove(KEY);

  expect(location.hash).toBe("");
  expect(location.href.endsWith("#")).toBe(false);
  adapter.dispose();
});

test("a write replaces the entry, keeping its state and adding none", () => {
  history.pushState({ marker: 1 }, "", "/");
  const entries = history.length;
  const adapter = searchParams();

  adapter.set(KEY, "dark");
  adapter.remove(KEY);

  expect(history.length).toBe(entries);
  expect(history.state).toEqual({ marker: 1 });
  adapter.dispose();
});

test("available and format are the application's when given", () => {
  const adapter = searchParams({
    available: () => false,
    format: {
      stringify: (stored: unknown) => `!${JSON.stringify(stored)}`,
      parse: (text: string) => JSON.parse(text.slice(1)),
    },
  });

  adapter.set(KEY, "dark");

  expect(adapter.available()).toBe(false);
  expect(new URLSearchParams(location.search).get(KEY)).toBe('!"dark"');
  expect(adapter.get(KEY)).toBe("dark");
  adapter.dispose();
});

test("navigation reports { key: null }, a stopped observer is silent, and dispose releases the rest", () => {
  const adapter = searchParams();
  const first = observe(adapter);
  const second = observe(adapter);

  globalThis.dispatchEvent(new PopStateEvent("popstate"));

  expect(first.changes).toEqual([{ key: null }]);
  expect(second.changes).toEqual([{ key: null }]);

  first.stop();
  adapter.dispose();
  globalThis.dispatchEvent(new PopStateEvent("popstate"));

  expect(first.changes).toHaveLength(1);
  expect(second.changes).toHaveLength(1);
});

const channelFor = (pathname: string, part = "search") =>
  new BroadcastChannel(`silo:search-params:${part}:${pathname}`);

test("cross-tab sharing announces every write and removal to the other tabs on this path", async () => {
  const adapter = searchParams({ sharing: "cross-tab" });
  const otherTab = channelFor(location.pathname);
  const received: unknown[] = [];
  otherTab.addEventListener("message", ({ data }) => received.push(data));

  adapter.set(KEY, "dark");
  adapter.remove(KEY);

  // Nothing says on which turn a channel delivers, so the tests wait for the message itself.
  await vi.waitFor(() =>
    expect(received).toEqual([
      {
        key: KEY,
        text: '"dark"',
        at: expect.any(Number),
        by: expect.any(String),
      },
      { key: KEY, text: null, at: expect.any(Number), by: expect.any(String) },
    ]),
  );
  otherTab.close();
  adapter.dispose();
});

test("cross-tab sharing writes another tab's change into this URL before reporting it", async () => {
  const adapter = searchParams({ sharing: "cross-tab" });
  const { changes, stop } = observe(adapter);
  const otherTab = channelFor(location.pathname);

  // A channel delivers in order, so the first real change proves that this one was ignored.
  otherTab.postMessage({ unrelated: true });
  otherTab.postMessage({ key: KEY, text: '"dark"' });
  await vi.waitFor(() =>
    expect(changes).toEqual([{ key: KEY, value: "dark" }]),
  );

  expect(location.search).toBe(`?${encodeURIComponent(KEY)}=%22dark%22`);
  expect(adapter.get(KEY)).toBe("dark");

  otherTab.postMessage({ key: KEY, text: null });
  await vi.waitFor(() =>
    expect(changes).toEqual([
      { key: KEY, value: "dark" },
      { key: KEY, value: undefined },
    ]),
  );

  expect(location.search).toBe("");

  stop();
  // The adapter still holds its channel, so a second observer hears what the stopped one must not.
  const witness = observe(adapter);
  otherTab.postMessage({ key: KEY, text: '"light"' });
  await vi.waitFor(() =>
    expect(witness.changes).toEqual([{ key: KEY, value: "light" }]),
  );

  expect(changes).toHaveLength(2);
  witness.stop();
  otherTab.close();
  adapter.dispose();
});

/** Another tab on this path, which answers what it hears and says what it is told to. */
const openOtherTab = () => {
  const channel = channelFor(location.pathname);
  const heard: { at: number; by: string }[] = [];
  channel.addEventListener("message", ({ data }) => heard.push(data));

  return {
    say: (message: unknown) => channel.postMessage(message),
    close: () => channel.close(),
    hear: async (count: number) => {
      await vi.waitFor(() => expect(heard).toHaveLength(count));

      return heard[count - 1] ?? { at: 0, by: "" };
    },
  };
};

test("of two writes at one moment, both tabs keep the same one", async () => {
  const adapter = searchParams({ sharing: "cross-tab" });
  const { changes, stop } = observe(adapter);
  const otherTab = openOtherTab();
  adapter.set(KEY, "mine");
  const { at, by } = await otherTab.hear(1);

  // Written before mine was heard there. An id sorts before or after every other one.
  otherTab.say({ key: KEY, text: '"earlier"', at: at - 1, by: "~" });
  otherTab.say({ key: KEY, text: '"together, and before"', at, by: "" });
  otherTab.say({ key: "other", text: "1", at: at - 1, by: "~" });
  await vi.waitFor(() => expect(changes).toEqual([{ key: "other", value: 1 }]));
  expect(adapter.get(KEY)).toBe("mine");

  otherTab.say({ key: KEY, text: '"together, and after"', at, by: `${by}~` });
  await vi.waitFor(() => expect(changes).toHaveLength(2));
  expect(adapter.get(KEY)).toBe("together, and after");

  // The one that was applied counts from now on.
  otherTab.say({ key: KEY, text: '"late"', at, by });
  otherTab.say({ key: KEY, text: '"later"', at: at + 1, by: "" });
  await vi.waitFor(() => expect(changes).toHaveLength(3));
  expect(changes.at(-1)).toEqual({ key: KEY, value: "later" });

  stop();
  otherTab.close();
  adapter.dispose();
});

test("a write is newer than all that was heard, also when the clock goes back", async () => {
  const adapter = searchParams({ sharing: "cross-tab" });
  const { changes, stop } = observe(adapter);
  const otherTab = openOtherTab();
  const future = Date.now() + 60_000;

  otherTab.say({ key: KEY, text: '"theirs"', at: future, by: "other" });
  await vi.waitFor(() => expect(changes).toHaveLength(1));
  adapter.set(KEY, "mine");
  expect((await otherTab.hear(1)).at).toBe(future + 1);
  adapter.remove(KEY);
  expect((await otherTab.hear(2)).at).toBe(future + 2);

  stop();
  otherTab.close();
  adapter.dispose();
});

test("a tab with an older version is heard as before", async () => {
  const adapter = searchParams({ sharing: "cross-tab" });
  const { changes, stop } = observe(adapter);
  const otherTab = openOtherTab();
  adapter.set(KEY, "mine");
  const { at } = await otherTab.hear(1);

  otherTab.say({ key: KEY, text: '"old"' });
  otherTab.say({ key: KEY, text: '"odd"', at: "today", by: 7 });
  otherTab.say({ key: KEY, text: '"late"', at: at - 1, by: "~" });
  otherTab.say({ key: "other", text: "1" });
  await vi.waitFor(() => expect(changes).toHaveLength(3));

  expect(changes).toEqual([
    { key: KEY, value: "old" },
    { key: KEY, value: "odd" },
    { key: "other", value: 1 },
  ]);
  stop();
  otherTab.close();
  adapter.dispose();
});

test("cross-tab sharing keeps the fragment and the query on separate channels, and single-tab is the default", async () => {
  const fragment = searchParams({ hash: true, sharing: "cross-tab" });
  const query = searchParams({ sharing: "cross-tab" });
  const quiet = searchParams();
  const fragmentTab = channelFor(location.pathname, "hash");
  const queryTab = channelFor(location.pathname);
  const heard: string[] = [];
  fragmentTab.addEventListener("message", ({ data }) =>
    heard.push(`fragment ${data.key}`),
  );
  queryTab.addEventListener("message", ({ data }) =>
    heard.push(`query ${data.key}`),
  );

  fragment.set(KEY, 1);
  quiet.set("other", 2);
  query.set(KEY, 3);
  await vi.waitFor(() => expect(heard).toHaveLength(2));

  // The quiet adapter's "other" would have been heard before the last message.
  expect([...heard].sort()).toEqual([`fragment ${KEY}`, `query ${KEY}`]);
  expect(query.observe).toBeTypeOf("function");
  fragmentTab.close();
  queryTab.close();
  fragment.dispose();
  query.dispose();
  quiet.dispose();
});

test("a silo keeps a named storage in the URL and rereads it from a link", () => {
  const storages = () => ({
    default: { adapters: [createMockAdapter().adapter], schema: {} },
    url: {
      adapters: [searchParams()],
      schema: { filter: value({ fallback: "all" }) },
    },
  });
  const silo = new Silo({ storages: storages() });

  silo.value("url.filter").set("open");

  // The adapter hides the namespace by default: a link belongs to the page.
  expect(location.search).toBe("?filter=%22open%22");
  silo.dispose();

  const shared = new Silo({ storages: storages() });

  expect(shared.value("url.filter").get()).toBe("open");
  shared.dispose();
});

test("namespace visible keeps the store's prefix in the parameter names", () => {
  const silo = new Silo({
    storages: {
      default: { adapters: [createMockAdapter().adapter], schema: {} },
      url: {
        adapters: [searchParams({ namespace: "visible" })],
        schema: { filter: value({ fallback: "all" }) },
      },
    },
  });

  silo.value("url.filter").set("open");

  expect(location.search).toBe("?silo%3Afilter=%22open%22");
  expect(searchParams().keyspace).toEqual({ namespace: "hidden" });
  silo.dispose();
});
