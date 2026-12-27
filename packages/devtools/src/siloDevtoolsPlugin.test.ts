import { TanStackDevtoolsCore } from "@tanstack/devtools";
import type { TanStackDevtoolsPlugin } from "@tanstack/devtools";
import { fireEvent, getByTestId, within } from "@testing-library/dom";
import {
  createStore,
  getInspector,
  getPanelHost,
  macrotask,
  stubResizeObserver,
  waitForPluginPane,
} from "src/devtools.fixture";
import { siloDevtoolsPlugin } from "src/siloDevtoolsPlugin";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(stubResizeObserver);

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  localStorage.clear();
});

test("renders the inspector in a TanStack Devtools pane, follows the shell's theme and unmounts with the pane", async () => {
  const { silo, mock } = createStore();
  const plugin: TanStackDevtoolsPlugin = siloDevtoolsPlugin({ silo });
  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true, theme: "dark" },
    plugins: [{ ...plugin, defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { pane, host, shadow } = await waitForPluginPane("silo");

  expect(plugin).toMatchObject({ id: "silo", name: "Silo" });
  expect(host.parentElement).toBe(pane);
  expect(host.dataset.theme).toBe("dark");
  expect(shadow.querySelector(".launcher, .panel, .resize")).toBeNull();
  expect(mock.calls).toEqual([]);

  silo.value("theme").set("dark");
  await macrotask();
  expect(
    within(getInspector(shadow)).getByRole("button", { name: /theme/ }),
  ).toBeTruthy();

  fireEvent.click(getByTestId(document.body, "tsd-tab-settings"));
  // The settings tab loads lazily.
  const themeSelect = await vi.waitFor(() => {
    const found = [...document.querySelectorAll("select")].find((select) =>
      [...select.options].some((option) => option.value === "light"),
    );

    if (found === undefined) {
      throw new Error("Expected the theme select in the shell's settings.");
    }

    return found;
  });

  fireEvent.change(themeSelect, { target: { value: "light" } });
  await vi.waitFor(() => expect(host.dataset.theme).toBe("light"));
  expect(pane.contains(host)).toBe(true);
  expect(pane.childElementCount).toBe(1);

  shell.unmount();
  expect(host.isConnected).toBe(false);
  expect(pane.contains(host)).toBe(false);
  silo.dispose();
});

test("a plugin for another store replaces the inspector in the pane", async () => {
  const { silo } = createStore();
  const { silo: nextSilo } = createStore();
  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [{ ...siloDevtoolsPlugin({ silo }), defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { host, shadow } = await waitForPluginPane("silo");
  const next = siloDevtoolsPlugin({ silo: nextSilo });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("silo");

  expect(getPanelHost(pane).host).not.toBe(host);
  expect(host.isConnected).toBe(false);
  expect(shadow.childElementCount).toBe(0);

  shell.unmount();
  silo.dispose();
  nextSilo.dispose();
});

test("a plugin created again for the same store keeps one inspector in the pane", async () => {
  const { silo } = createStore();
  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [{ ...siloDevtoolsPlugin({ silo }), defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { host } = await waitForPluginPane("silo");
  const next = siloDevtoolsPlugin({ silo });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("silo");

  expect(getPanelHost(pane).host).toBe(host);

  shell.unmount();
  silo.dispose();
});

test("a plugin created again changes how many events are kept, and keeps the number when it names none", async () => {
  const { silo } = createStore();
  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [
      { ...siloDevtoolsPlugin({ silo, maxEvents: 4 }), defaultOpen: true },
    ],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { shadow } = await waitForPluginPane("silo");
  const countEvents = async () => {
    await macrotask();

    return within(getInspector(shadow))
      .getByLabelText("Event timeline")
      .querySelectorAll("details").length;
  };

  Array.from({ length: 9 }, (_, index) => silo.value("theme").set(`${index}`));
  expect(await countEvents()).toBe(4);
  siloDevtoolsPlugin({ silo, maxEvents: 2 });
  expect(await countEvents()).toBe(2);
  siloDevtoolsPlugin({ silo });
  silo.value("theme").set("last");
  expect(await countEvents()).toBe(2);

  shell.unmount();
  silo.dispose();
});
