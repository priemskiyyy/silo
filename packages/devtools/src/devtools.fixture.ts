import { Silo, value } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { vi } from "vitest";

export const createStore = () => {
  const mock = createMockAdapter();
  const silo = new Silo({
    namespace: "app",
    storages: {
      default: {
        adapters: [mock.adapter],
        schema: { theme: value({ fallback: "light" }) },
      },
    },
  });

  return { silo, mock };
};

export const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Lets the TanStack shell mount in jsdom, which has no `ResizeObserver` to measure panes with. */
export const prepareShell = () => {
  // The shell keeps its styles in the element that a browser finds as `window._goober`. Here it found none, and added a
  // `<style>` for each class, which jsdom parses and `getByRole` looks through. In a `<template>` they cost nothing.
  vi.stubGlobal("_goober", document.createElement("template"));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
};

const findPanelHosts = (container: ParentNode) =>
  [...container.querySelectorAll("div")].flatMap((host) =>
    host.shadowRoot === null ? [] : [{ host, shadow: host.shadowRoot }],
  );

/** The embedded inspector's host element inside `container`, and its shadow root. */
export const getPanelHost = (container: ParentNode) => {
  const hosts = findPanelHosts(container);
  const [found] = hosts;

  if (hosts.length !== 1 || found === undefined) {
    throw new Error(`Expected one devtools host, found ${hosts.length}.`);
  }

  return found;
};

/** The inspector root inside a host's shadow root. */
export const getInspector = (shadow: ShadowRoot) => {
  const inspector = shadow.querySelector("section");

  if (inspector === null) {
    throw new Error("Expected the inspector inside the shadow root.");
  }

  return inspector;
};

/** Polls until the TanStack shell has rendered the plugin's pane and the inspector inside it. */
export const waitForPluginPane = async (pluginId: string) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const pane = document.querySelector(
      `[data-testid="plugin-pane-${pluginId}"]`,
    );
    const [found] = pane === null ? [] : findPanelHosts(pane);

    if (pane !== null && found !== undefined) {
      return { pane, ...found };
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error(`Timed out waiting for the ${pluginId} pane to render.`);
};
