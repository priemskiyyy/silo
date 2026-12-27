import { Silo, value } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { fireEvent, within } from "@testing-library/dom";
import { createStore, macrotask } from "src/devtools.fixture";
import { SiloDevtools } from "src/SiloDevtools";
import { inspectContext } from "src/utils/inspectContext";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

const inside = (host: Element | null) => {
  const root = host?.shadowRoot?.firstElementChild;

  if (!(root instanceof HTMLElement)) {
    throw new Error("Expected the devtools root inside the shadow root");
  }

  return within(root);
};

const mountDevtools = (
  options: ConstructorParameters<typeof SiloDevtools>[0],
) => {
  const host = document.body.appendChild(document.createElement("div"));
  const devtools = new SiloDevtools(options);
  devtools.mount(host);

  return { devtools, view: () => inside(host) };
};

const launcherState = (view: ReturnType<typeof inside>) =>
  view
    .getByRole("button", { name: "Open Silo devtools" })
    .querySelector(".dot")
    ?.getAttribute("data-state");

test("the launcher stays red after newer events push the error out of the buffer", async () => {
  const mock = createMockAdapter({
    onCall: (call) => {
      if (call.value === "refused") {
        throw new Error("quota exceeded");
      }
    },
  });
  const silo = new Silo({
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { theme: value({ fallback: "light" }) },
      },
    },
  });
  const { view } = mountDevtools({ silo });
  const theme = silo.value("theme");

  theme.set("refused");
  await macrotask();
  expect(launcherState(view())).toBe("error");

  // Two events per write and the default limit of 200.
  Array.from({ length: 101 }, (_, index) => theme.set(`theme ${index}`));
  await macrotask();

  expect(launcherState(view())).toBe("error");
});

test("a record keeps the focus when it changes and when others come", async () => {
  const { silo } = createStore();
  const theme = silo.value("theme");
  const { devtools, view } = mountDevtools({ silo, initialIsOpen: true });
  const record = () => view().getByRole("button", { name: /theme.*root/ });
  const focused = record();
  const root = focused.getRootNode();

  if (!(root instanceof ShadowRoot)) {
    throw new Error("Expected the record inside the shadow root");
  }

  focused.focus();
  expect(root.activeElement).toBe(focused);

  theme.set("dark");
  await macrotask();
  silo.scope("account").value("theme").set("dim");
  await macrotask();
  expect(view().getAllByRole("button", { name: /theme/ })).toHaveLength(2);
  expect(record()).toBe(focused);
  expect(root.activeElement).toBe(focused);
  expect(focused.textContent).toContain("1 accepted");

  devtools.unmount();
  silo.dispose();
});

test("a value the codec refuses is reported beside the Set button", async () => {
  const silo = new Silo({
    storages: {
      default: {
        adapters: [createMockAdapter().adapter],
        schema: {
          seenAt: value({
            fallback: new Date(0),
            codec: {
              encode: (date: Date) => date.toISOString(),
              decode: (raw) => new Date(String(raw)),
            },
          }),
        },
      },
    },
  });
  silo.value("seenAt");
  const { view } = mountDevtools({ silo, initialIsOpen: true });
  // jsdom reports a throwing handler here, and so does a browser's console.
  const uncaught = vi.fn((event: ErrorEvent) => event.preventDefault());
  window.addEventListener("error", uncaught);

  fireEvent.click(view().getByRole("button", { name: /seenAt/ }));
  fireEvent.input(view().getByLabelText("New value as JSON"), {
    target: { value: '"2024-01-01"' },
  });
  fireEvent.click(view().getByRole("button", { name: "Set" }));
  window.removeEventListener("error", uncaught);

  expect(view().queryByRole("alert")?.textContent).toMatch(/toISOString/);
  expect(uncaught).not.toHaveBeenCalled();
});

test.each([
  { name: "a Date", stored: new Date("2024-01-02T03:04:05Z"), shows: "2024" },
  { name: "a Map", stored: new Map([["locale", "en"]]), shows: "locale" },
  { name: "a Set", stored: new Set(["starred"]), shows: "starred" },
])("the snapshot of $name shows what it holds", ({ stored, shows }) => {
  const silo = new Silo({
    storages: {
      default: {
        adapters: [createMockAdapter().adapter],
        schema: { entry: value<unknown>() },
      },
    },
  });
  silo.value("entry").set(stored);
  const { view } = mountDevtools({ silo, initialIsOpen: true });

  fireEvent.click(view().getByRole("button", { name: /entry/ }));
  fireEvent.click(view().getByRole("checkbox", { name: "Show values" }));

  expect(view().getByLabelText("Snapshot").textContent).toContain(shows);
});

test("a Map hides what an object with the same keys hides", () => {
  const secrets = new Map([
    ["token", "abc"],
    ["theme", "dark"],
  ]);

  expect(inspectContext(secrets, true)).toEqual([
    ["token", "[Redacted]"],
    ["theme", "dark"],
  ]);
  expect(inspectContext(new Map([["value", 1]]), false)).toEqual([
    ["value", "[Values are hidden]"],
  ]);
  expect(inspectContext(new Date(Number.NaN), true)).toBe("[Invalid Date]");
  expect(inspectContext(new Set(Array(60).keys()), true)).toHaveLength(51);
});

test("a value that refuses to be looked at leaves the panel standing", () => {
  const silo = new Silo({
    storages: {
      default: {
        adapters: [createMockAdapter().adapter],
        schema: { entry: value<unknown>() },
      },
    },
  });
  const { proxy, revoke } = Proxy.revocable({}, {});
  silo.value("entry").set(proxy);
  revoke();
  const { view } = mountDevtools({ silo, initialIsOpen: true });

  fireEvent.click(view().getByRole("button", { name: /entry/ }));
  fireEvent.click(view().getByRole("checkbox", { name: "Show values" }));

  expect(view().getByLabelText("Snapshot").textContent).toContain(
    "[Unable to inspect this value]",
  );
});

test("a panel dragged to a fractional size comes back at that size", () => {
  const { silo } = createStore();
  const first = mountDevtools({ silo, initialIsOpen: true });
  const handle = first
    .view()
    .getByRole("separator", { name: "Resize devtools" });
  const pointer = (type: string, clientY: number) =>
    Object.assign(new Event(type, { bubbles: true, composed: true }), {
      clientX: 0,
      clientY,
      pointerId: 1,
    });
  Object.assign(handle, { setPointerCapture: () => {} });

  handle.dispatchEvent(pointer("pointerdown", 300));
  handle.dispatchEvent(pointer("pointermove", 249.5));
  handle.dispatchEvent(pointer("pointerup", 249.5));
  const height = () =>
    first.view().getByRole("complementary", { name: "Silo devtools" }).style
      .height;
  const dragged = height();
  expect(dragged).not.toBe("420px");
  first.devtools.unmount();

  const second = mountDevtools({ silo });

  expect(
    second.view().getByRole("complementary", { name: "Silo devtools" }).style
      .height,
  ).toBe(dragged);
});

test("an error raised for one record does not show under the next one", () => {
  const silo = new Silo({
    storages: {
      default: {
        adapters: [createMockAdapter().adapter],
        schema: {
          theme: value({ fallback: "light" }),
          locale: value({ fallback: "en" }),
        },
      },
    },
  });
  silo.value("theme");
  silo.value("locale");
  const { view } = mountDevtools({ silo, initialIsOpen: true });

  fireEvent.click(view().getByRole("button", { name: /theme/ }));
  fireEvent.input(view().getByLabelText("New value as JSON"), {
    target: { value: "{ not json" },
  });
  fireEvent.click(view().getByRole("button", { name: "Set" }));
  expect(view().queryByRole("alert")).not.toBeNull();
  fireEvent.click(view().getByRole("button", { name: /locale/ }));

  expect(view().queryByRole("alert")).toBeNull();
  expect(view().getByLabelText("New value as JSON")).toHaveProperty(
    "value",
    "",
  );
});

test("a draft stays while its own record changes", async () => {
  const { silo } = createStore();
  const theme = silo.value("theme");
  const { view } = mountDevtools({ silo, initialIsOpen: true });

  fireEvent.click(view().getByRole("button", { name: /theme/ }));
  fireEvent.input(view().getByLabelText("New value as JSON"), {
    target: { value: '"dark"' },
  });
  theme.set("dark");
  await macrotask();

  expect(view().getByLabelText("New value as JSON")).toHaveProperty(
    "value",
    '"dark"',
  );
});
