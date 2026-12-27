import type { Silo } from "@priemskiyyy/silo";
import type {
  SiloDevtoolsPanel,
  SiloDevtoolsPanelOptions,
} from "src/SiloDevtoolsPanel";

type PluginPanel = Pick<
  SiloDevtoolsPanel,
  "mount" | "unmount" | "setMaxEvents"
>;

// TanStack Devtools hosts create an inline plugin again on every render or
// configuration change, so each store keeps one panel with its timeline.
const panels = new WeakMap<Silo, PluginPanel>();

export const getPluginPanel = (
  { silo, maxEvents }: SiloDevtoolsPanelOptions,
  createPanel: () => PluginPanel,
) => {
  const existing = panels.get(silo);

  if (existing !== undefined) {
    if (maxEvents !== undefined) {
      existing.setMaxEvents(maxEvents);
    }

    return existing;
  }

  const panel = createPanel();
  panels.set(silo, panel);

  return panel;
};
