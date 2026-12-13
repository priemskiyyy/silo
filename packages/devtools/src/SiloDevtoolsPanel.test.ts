import { fireEvent, within } from "@testing-library/dom";
import { afterEach, expect, test } from "vitest";
import { SiloDevtoolsPanel } from "src/SiloDevtoolsPanel";
import {
  createStore,
  getInspector,
  getPanelHost,
  macrotask,
} from "src/devtools.fixture";

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

const createContainer = () =>
  document.body.appendChild(document.createElement("div"));

// jsdom neither computes shadow styles nor builds a sheet inside a shadow
// root, so the rules are parsed in the document and checked directly.
const fillsHeight = (shadow: ShadowRoot, selector: string) => {
  const style = document.head.appendChild(document.createElement("style"));
  style.textContent = shadow.querySelector("style")?.textContent ?? "";
  const rules = [...(style.sheet?.cssRules ?? [])];
  style.remove();

  return rules.some(
    (rule) =>
      rule instanceof CSSStyleRule &&
      rule.selectorText === selector &&
      rule.style.height === "100%",
  );
};

test("fills its container with the inspector and none of the overlay controls", async () => {
  const { silo, mock } = createStore();
  const container = createContainer();
  const panel = new SiloDevtoolsPanel({ silo });

  panel.mount(container);

  const { shadow } = getPanelHost(container);
  const inspector = getInspector(shadow);
  const view = within(inspector);

  expect(container.childElementCount).toBe(1);
  expect(inspector.getAttribute("aria-label")).toBe("Silo devtools");
  expect(fillsHeight(shadow, ":host")).toBe(true);
  expect(fillsHeight(shadow, ".inspector")).toBe(true);
  expect(shadow.querySelector(".launcher, .panel, .resize")).toBeNull();
  expect(view.queryByRole("button", { name: /Open Silo devtools/ })).toBeNull();
  expect(view.queryByRole("button", { name: "Close devtools" })).toBeNull();
  expect(view.queryByRole("button", { name: /^Dock to/ })).toBeNull();
  expect(view.queryByRole("separator")).toBeNull();
  expect(view.getByText("nothing reached")).toBeTruthy();
  expect(mock.calls).toEqual([]);

  silo.value("theme").set("dark");
  await macrotask();

  expect(view.getByRole("button", { name: /theme/ })).toBeTruthy();
  expect(view.getByLabelText("Event timeline").textContent).toContain(
    "write durable",
  );
  panel.unmount();
  silo.dispose();
});

test("applies a new theme in place, keeping the host and its state, and follows the system without one", () => {
  const { silo } = createStore();
  const container = createContainer();
  const panel = new SiloDevtoolsPanel({ silo });

  panel.mount(container, { theme: "dark" });

  const { host, shadow } = getPanelHost(container);
  const showValues = () =>
    within(getInspector(shadow)).getByRole("checkbox", {
      name: "Show values",
    });

  expect(host.dataset.theme).toBe("dark");
  fireEvent.click(showValues());
  panel.mount(container, { theme: "light" });
  expect(container.childElementCount).toBe(1);
  expect(getPanelHost(container).host).toBe(host);
  expect(host.dataset.theme).toBe("light");
  expect(showValues()).toHaveProperty("checked", true);
  panel.mount(container);
  expect(host.hasAttribute("data-theme")).toBe(false);
  panel.unmount();
  silo.dispose();
});

test("moves to a new container with the events it recorded and stops rendering into the old one", async () => {
  const { silo } = createStore();
  const first = createContainer();
  const second = createContainer();
  const panel = new SiloDevtoolsPanel({ silo });

  panel.mount(first);

  const { shadow: stale } = getPanelHost(first);

  silo.value("theme").set("dark");
  await macrotask();
  panel.mount(second, { theme: "dark" });

  const { host, shadow } = getPanelHost(second);
  const rows = () =>
    within(getInspector(shadow)).getByLabelText("Event timeline");

  expect(first.childElementCount).toBe(0);
  expect(stale.childElementCount).toBe(0);
  expect(host.dataset.theme).toBe("dark");
  expect(rows().textContent).toContain("write durable");

  silo.value("theme").set("dim");
  await macrotask();
  // Four from the first write, two from the second.
  expect(rows().querySelectorAll("details")).toHaveLength(6);
  panel.unmount();
  silo.dispose();
});

test("unmount removes the host and stops recording until the next mount", async () => {
  const { silo } = createStore();
  const container = createContainer();
  const panel = new SiloDevtoolsPanel({ silo, maxEvents: 50 });
  const theme = silo.value("theme");

  panel.mount(container);
  theme.set("dark");
  await macrotask();
  panel.unmount();
  panel.unmount();

  expect(container.childElementCount).toBe(0);

  theme.set("while unmounted");
  await macrotask();
  panel.mount(container);

  const { shadow } = getPanelHost(container);

  // The record was created before the first mount: only its write was recorded.
  expect(
    within(getInspector(shadow))
      .getByLabelText("Event timeline")
      .querySelectorAll("details"),
  ).toHaveLength(2);
  panel.unmount();
  silo.dispose();
});
