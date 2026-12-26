import { Silo, value } from "@priemskiyyy/silo";
import { createMockAdapter } from "@priemskiyyy/silo/mock";
import { within } from "@testing-library/dom";
import { macrotask } from "src/devtools.fixture";
import { SiloDevtools } from "src/SiloDevtools";
import { afterEach, expect, test } from "vitest";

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
