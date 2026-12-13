import { createComponent } from "solid-js";
import { render } from "solid-js/web";
import type { Silo } from "@priemskiyyy/silo";
import type { SiloDevtoolsOptions } from "src/SiloDevtools";
import { EmbeddedDevtools } from "src/components/EmbeddedDevtools";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";
import { createDevtoolsSource } from "src/utils/createDevtoolsSource";
import type { DevtoolsSource } from "src/utils/createDevtoolsSource";

export type SiloDevtoolsPanelOptions = Omit<
  SiloDevtoolsOptions,
  "initialIsOpen"
>;

type PanelMountOptions = { theme?: DevtoolsTheme | undefined };

type MountedPanel = {
  container: HTMLElement;
  host: HTMLElement;
  dispose: () => void;
};

/**
 * The inspector without the launcher, the close button, docking or resizing:
 * it fills the element it is mounted in, for a devtools shell or a page of
 * your own. Recording works like `SiloDevtools`: it runs while mounted, and
 * the events survive an unmount.
 *
 * @example
 * ```ts
 * const panel = new SiloDevtoolsPanel({ silo });
 * const element = document.body.appendChild(document.createElement("div"));
 * panel.mount(element, { theme: "dark" });
 * ```
 */
export class SiloDevtoolsPanel {
  #source: DevtoolsSource;
  #mounted: MountedPanel | null = null;

  constructor({ silo, maxEvents = 200 }: SiloDevtoolsPanelOptions) {
    this.#source = createDevtoolsSource(silo, maxEvents);
  }

  /**
   * Renders into `container` and starts recording. Mounting into the same
   * element again only applies `theme`, keeping the inspector's state; another
   * element moves the inspector there.
   */
  mount = (container: HTMLElement, { theme }: PanelMountOptions = {}) => {
    const host =
      this.#mounted?.container === container
        ? this.#mounted.host
        : this.#mountIn(container);

    if (theme === undefined) {
      host.removeAttribute("data-theme");
      return;
    }

    host.dataset.theme = theme;
  };

  /** Removes the inspector and stops recording. Recorded events survive until the next mount. */
  unmount = () => {
    if (this.#mounted === null) {
      return;
    }

    this.#mounted.dispose();
    this.#mounted.host.remove();
    this.#mounted = null;
  };

  /** Points the inspector at another store, for example after its adapters changed. */
  setSilo = (silo: Silo) => {
    this.#source.setSilo(silo);
  };

  setMaxEvents = (maxEvents: number) => {
    this.#source.setMaxEvents(maxEvents);
  };

  #mountIn = (container: HTMLElement) => {
    this.unmount();

    const host = document.createElement("div");
    const dispose = render(
      () =>
        createComponent(EmbeddedDevtools, {
          silo: this.#source.silo,
          maxEvents: this.#source.maxEvents,
          log: this.#source.log,
        }),
      host.attachShadow({ mode: "open" }),
    );
    container.append(host);
    this.#mounted = { container, host, dispose };

    return host;
  };
}
