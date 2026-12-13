import { SiloDevtoolsPanel } from "src/SiloDevtoolsPanel";
import type { SiloDevtoolsPanelOptions } from "src/SiloDevtoolsPanel";
import type { DevtoolsTheme } from "src/types/DevtoolsTheme";
import { getPluginPanel } from "src/utils/internal/getPluginPanel";
import { mountPluginPanel } from "src/utils/internal/mountPluginPanel";

/**
 * A TanStack Devtools plugin that renders `SiloDevtoolsPanel` in its own
 * pane and follows the shell's theme. Closing the pane unmounts the panel.
 * React apps use the plugin from `@priemskiyyy/silo-devtools/react`.
 *
 * @example
 * ```ts
 * new TanStackDevtoolsCore({
 *   plugins: [siloDevtoolsPlugin({ silo })],
 * }).mount(document.body.appendChild(document.createElement("div")));
 * ```
 */
export const siloDevtoolsPlugin = (options: SiloDevtoolsPanelOptions) => {
  const panel = getPluginPanel(
    options.silo,
    () => new SiloDevtoolsPanel(options),
  );

  return {
    id: "silo",
    name: "Silo",
    render: (container: HTMLElement, { theme }: { theme: DevtoolsTheme }) => {
      mountPluginPanel(container, panel, theme);
    },
    destroy: () => {
      panel.unmount();
    },
  };
};
