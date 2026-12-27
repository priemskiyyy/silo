import { Silo, value } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { SiloProvider } from "@priemskiyyy/silo-react";
import type { TanStackDevtoolsReactPlugin } from "@tanstack/react-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { within } from "@testing-library/dom";
import { act, cleanup, render } from "@testing-library/react";
import { Fragment, StrictMode, createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  createStore,
  getInspector,
  getPanelHost,
  macrotask,
  stubResizeObserver,
  waitForPluginPane,
} from "src/devtools.fixture";
import { SiloDevtools, SiloDevtoolsPanel, siloDevtoolsPlugin } from "src/react";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const Schema = { theme: value({ fallback: "light" }) };

const shadowText = (container: HTMLElement) =>
  container.querySelector("[data-silo-devtools]")?.shadowRoot?.textContent ??
  "";

test("the React wrapper mounts the inspector for the provider's store and removes it on unmount", () => {
  const mock = createMockAdapter();
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: Schema } },
  });
  const view = render(
    createElement(
      StrictMode,
      null,
      createElement(
        SiloProvider,
        { silo },
        createElement(SiloDevtools, { initialIsOpen: true }),
      ),
    ),
  );

  expect(shadowText(view.container)).toContain("All records");
  expect(mock.calls).toEqual([]);
  view.unmount();
  expect(view.container.querySelector("[data-silo-devtools]")).toBeNull();
  silo.dispose();
});

test("server rendering emits only the host element and reaches no value", () => {
  const mock = createMockAdapter();
  const silo = new Silo({
    storages: { default: { adapters: [mock.adapter], schema: Schema } },
  });
  const html = renderToString(
    createElement(
      SiloProvider,
      { silo },
      createElement(SiloDevtools, { initialIsOpen: true }),
    ),
  );

  expect(html).toBe('<div data-silo-devtools=""></div>');
  expect(mock.calls).toEqual([]);
  silo.dispose();
});

test("the panel mounts one host under Strict Mode, applies a new theme to it in place and removes it on unmount", () => {
  const { silo, mock } = createStore();
  const panel = (theme: DevtoolsTheme) =>
    createElement(
      StrictMode,
      null,
      createElement(
        SiloProvider,
        { silo },
        createElement(SiloDevtoolsPanel, { theme }),
      ),
    );
  const view = render(panel("dark"));
  const { host, shadow } = getPanelHost(view.container);

  expect(host.dataset.theme).toBe("dark");
  expect(shadow.textContent).toContain("All records");
  view.rerender(panel("light"));
  expect(getPanelHost(view.container).host).toBe(host);
  expect(host.dataset.theme).toBe("light");
  view.unmount();
  expect(host.isConnected).toBe(false);
  expect(shadow.childElementCount).toBe(0);
  expect(mock.calls).toEqual([]);
  silo.dispose();
});

test("the plugin renders the panel in a TanStack Devtools pane with the shell's theme", async () => {
  stubResizeObserver();
  const { silo } = createStore();
  const plugin: TanStackDevtoolsReactPlugin = siloDevtoolsPlugin({ silo });
  const view = render(
    createElement(TanStackDevtools, {
      config: { defaultOpen: true, theme: "dark" },
      plugins: [{ ...plugin, defaultOpen: true }],
    }),
  );
  const { host, shadow } = await waitForPluginPane("silo");

  expect(host.dataset.theme).toBe("dark");
  silo.value("theme").set("dark");
  await macrotask();
  expect(
    within(getInspector(shadow)).getByRole("button", { name: /theme/ }),
  ).toBeTruthy();
  view.unmount();
  expect(host.isConnected).toBe(false);
  silo.dispose();
});

test("a plugin created again on every render keeps its panel and takes the new limit", async () => {
  stubResizeObserver();
  const { silo } = createStore();
  const Shell = ({ title, maxEvents }: { title: string; maxEvents: number }) =>
    createElement(
      Fragment,
      null,
      createElement("h1", null, title),
      createElement(TanStackDevtools, {
        config: { defaultOpen: true },
        plugins: [
          { ...siloDevtoolsPlugin({ silo, maxEvents }), defaultOpen: true },
        ],
      }),
    );
  const view = render(createElement(Shell, { title: "Inbox", maxEvents: 5 }));
  const { host, shadow } = await waitForPluginPane("silo");
  const countEvents = () =>
    within(getInspector(shadow))
      .getByLabelText("Event timeline")
      .querySelectorAll("details").length;

  Array.from({ length: 9 }, (_, index) => silo.value("theme").set(`${index}`));
  await macrotask();
  expect(countEvents()).toBe(5);
  view.rerender(createElement(Shell, { title: "Settings", maxEvents: 3 }));
  await act(macrotask);

  expect(host.isConnected).toBe(true);
  expect((await waitForPluginPane("silo")).host).toBe(host);
  expect(countEvents()).toBe(3);
  silo.dispose();
});

test("a plugin for another store replaces the panel", async () => {
  stubResizeObserver();
  const { silo } = createStore();
  const { silo: nextSilo } = createStore();
  const Shell = ({ store }: { store: Silo }) =>
    createElement(TanStackDevtools, {
      config: { defaultOpen: true },
      plugins: [{ ...siloDevtoolsPlugin({ silo: store }), defaultOpen: true }],
    });
  const view = render(createElement(Shell, { store: silo }));
  const { host } = await waitForPluginPane("silo");

  view.rerender(createElement(Shell, { store: nextSilo }));

  await vi.waitFor(async () => {
    const { pane } = await waitForPluginPane("silo");

    expect(host.isConnected).toBe(false);
    expect(getPanelHost(pane).host).not.toBe(host);
  });
  silo.dispose();
  nextSilo.dispose();
});

test("closing the plugin's tab unmounts the panel and reopening it mounts it again with the recorded events", async () => {
  stubResizeObserver();
  const { silo } = createStore();

  render(
    createElement(TanStackDevtools, {
      config: { defaultOpen: true },
      plugins: [{ ...siloDevtoolsPlugin({ silo }), defaultOpen: true }],
    }),
  );

  const { host } = await waitForPluginPane("silo");
  const wrapper = host.parentElement;

  silo.value("theme").set("dark");
  await macrotask();

  const close = document.querySelector('button[aria-label="Close Silo"]');

  if (!(close instanceof HTMLButtonElement)) {
    throw new Error("Expected the Silo tab's close button.");
  }

  await act(async () => close.click());
  // The shell keeps the portal, so the host component never unmounts and only
  // the plugin's destroy can take the panel out of it.
  expect(wrapper?.contains(host)).toBe(false);

  const reopen = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Silo",
  );

  if (reopen === undefined) {
    throw new Error("Expected the button that reopens Silo.");
  }

  await act(async () => reopen.click());

  const reopened = await waitForPluginPane("silo");

  expect(reopened.host).not.toBe(host);
  expect(
    within(getInspector(reopened.shadow)).getByLabelText("Event timeline")
      .textContent,
  ).toContain("write durable");
  silo.dispose();
});

test("a parent render leaves the inspector mounted, so Pause stays pressed", () => {
  const { silo } = createStore();
  const Application = ({ title }: { title: string }) =>
    createElement(
      SiloProvider,
      { silo },
      title,
      createElement(SiloDevtools, { initialIsOpen: true }),
    );
  const view = render(createElement(Application, { title: "Inbox" }));

  const inspector = () => {
    const root = view.container.querySelector("[data-silo-devtools]")
      ?.shadowRoot?.firstElementChild;

    if (!(root instanceof HTMLElement)) {
      throw new Error("The inspector is not mounted.");
    }

    return within(root);
  };

  act(() => inspector().getByRole("button", { name: "Pause" }).click());
  view.rerender(createElement(Application, { title: "Settings" }));

  expect(inspector().queryByRole("button", { name: "Resume" })).not.toBeNull();
  silo.dispose();
});
