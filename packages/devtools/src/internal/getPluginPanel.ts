import type { Silo } from "@priemskiyyy/silo";
import type { SiloDevtoolsPanel } from "src/SiloDevtoolsPanel";

type PluginPanel = Pick<SiloDevtoolsPanel, "mount" | "unmount">;

// TanStack Devtools hosts create an inline plugin again on every render or
// configuration change, so each store keeps one panel with its timeline.
const panels = new WeakMap<Silo, PluginPanel>();

export const getPluginPanel = (silo: Silo, createPanel: () => PluginPanel) => {
  const existing = panels.get(silo);

  if (existing !== undefined) {
    return existing;
  }

  const panel = createPanel();
  panels.set(silo, panel);

  return panel;
};
