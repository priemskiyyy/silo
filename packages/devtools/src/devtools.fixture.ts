import { Silo, value } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";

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
