import { Silo, value } from "@priemskiyyy/silo";
import type { StorageChange } from "@priemskiyyy/silo";
import { mmkv } from "src/mmkv";
import { createFakeMmkv, createFakeMmkv4 } from "src/mmkv.fixture";
import { expect, test, vi } from "vitest";

const KEY = "silo:theme";

const observe = (adapter: ReturnType<typeof mmkv>) => {
  const changes: StorageChange[] = [];

  if (typeof adapter.observe !== "function") {
    throw new Error("the adapter must observe the MMKV listener");
  }

  return { changes, stop: adapter.observe((change) => changes.push(change)) };
};

test("the factory wraps the instance it is given and reads nothing at construction", () => {
  const fake = createFakeMmkv();
  const adapter = mmkv({ storage: fake.storage });

  expect(adapter.name).toBe("mmkv");
  expect(adapter.mode).toBe("sync");
  expect(adapter.native).toBe(fake.storage);
  expect(adapter.available()).toBe(true);
  expect(fake.listeners.size).toBe(0);
  adapter.dispose();
});

test("available and format come from the options", () => {
  const fake = createFakeMmkv();
  const adapter = mmkv({
    storage: fake.storage,
    available: () => false,
    format: {
      stringify: (value) => `text:${String(value)}`,
      parse: (text) => text,
    },
  });

  adapter.set(KEY, "dark");

  expect(adapter.available()).toBe(false);
  expect(fake.store.get(KEY)).toBe("text:dark");
  expect(adapter.get(KEY)).toBe("text:dark");
  adapter.dispose();
});

test("keys lists the instance's keys exactly as written", () => {
  const fake = createFakeMmkv();
  const adapter = mmkv({ storage: fake.storage });

  adapter.set("silo:a", 1);
  adapter.set("other:b", 2);

  expect(adapter.keys?.()).toEqual(["silo:a", "other:b"]);
  adapter.dispose();
});

test("a change made through the same instance elsewhere reaches an observer decoded", () => {
  const fake = createFakeMmkv();
  const adapter = mmkv({ storage: fake.storage });
  const { changes, stop } = observe(adapter);

  fake.storage.set(KEY, JSON.stringify("dark"));
  fake.storage.delete(KEY);

  expect(changes).toEqual([
    { key: KEY, value: "dark" },
    { key: KEY, value: undefined },
  ]);

  stop();
  fake.storage.set(KEY, JSON.stringify("light"));

  expect(changes).toHaveLength(2);
  expect(fake.listeners.size).toBe(0);
  adapter.dispose();
});

test("a malformed change reports its error without throwing", () => {
  const fake = createFakeMmkv();
  const adapter = mmkv({ storage: fake.storage });
  const { changes, stop } = observe(adapter);

  expect(() => fake.storage.set(KEY, "not json")).not.toThrow();
  expect(changes).toEqual([
    { key: KEY, error: { cause: expect.any(SyntaxError) } },
  ]);

  stop();
  adapter.dispose();
});

test("dispose silences an observer the consumer never stopped and keeps the data", () => {
  const fake = createFakeMmkv();
  const adapter = mmkv({ storage: fake.storage });
  const { changes } = observe(adapter);

  adapter.set(KEY, "kept");
  adapter.dispose();
  fake.storage.set("silo:other", JSON.stringify("late"));

  // The echo of the adapter's own write, then nothing after dispose.
  expect(changes).toEqual([{ key: KEY, value: "kept" }]);
  expect(fake.listeners.size).toBe(0);
  expect(fake.store.get(KEY)).toBe('"kept"');
  expect(() => adapter.get(KEY)).toThrow("disposed mmkv storage adapter");
});

test("a failed read in a native notification reports its cause", () => {
  const fake = createFakeMmkv();
  const adapter = mmkv({ storage: fake.storage });
  const { changes } = observe(adapter);
  const failure = new Error("storage unavailable");
  vi.spyOn(fake.storage, "getString").mockImplementation(() => {
    throw failure;
  });
  expect(() => fake.storage.set(KEY, "1")).not.toThrow();
  expect(changes).toEqual([{ key: KEY, error: { cause: failure } }]);
  adapter.dispose();
});

test("a report of MMKV 4 comes later, and one on its way at the end reaches nobody", async () => {
  const fake = createFakeMmkv4();
  const adapter = mmkv({ storage: fake.storage });
  const { changes } = observe(adapter);

  fake.storage.set(KEY, JSON.stringify("dark"));
  fake.storage.set(KEY, JSON.stringify("light"));
  await Promise.resolve();

  // Both read the value back, so the first one tells no old value.
  expect(changes).toEqual([
    { key: KEY, value: "light" },
    { key: KEY, value: "light" },
  ]);

  fake.storage.remove(KEY);
  adapter.dispose();
  await Promise.resolve();

  expect(changes).toHaveLength(2);
});

test("one write is told once, although MMKV 4 reports it when the write is over", async () => {
  const fake = createFakeMmkv4();
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mmkv({ storage: fake.storage })],
        schema: { user: value<{ name: string }>() },
      },
    },
  });
  const user = silo.value("user");
  const ada = { name: "Ada" };
  const told: unknown[] = [];

  user.subscribe(() => told.push(user.get()));
  user.set(ada);
  await Promise.resolve();

  expect(told).toEqual([ada]);
  // The very object, and no copy that went through JSON.
  expect(user.get()).toBe(ada);

  const [key = ""] = fake.store.keys();

  fake.storage.set(key, JSON.stringify({ name: "Bob" }));
  await Promise.resolve();
  fake.storage.set(key, JSON.stringify(ada));
  await Promise.resolve();

  // Somebody else wrote these, the second one with the text of the first write.
  expect(told).toEqual([ada, { name: "Bob" }, ada]);

  user.remove();
  await Promise.resolve();

  expect(told).toHaveLength(4);
  silo.dispose();
});
