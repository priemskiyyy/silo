import { useSilo } from "@priemskiyyy/silo-react";
import { createElement, useCallback, useEffect, useState } from "react";
import { getPluginPanel } from "src/utils/internal/getPluginPanel";
import {
  SiloDevtools as Devtools,
  SiloDevtoolsPanel as Panel,
} from "@priemskiyyy/silo-devtools";
import type {
  DevtoolsTheme,
  SiloDevtoolsOptions,
  SiloDevtoolsPanelOptions,
} from "@priemskiyyy/silo-devtools";

export type SiloDevtoolsProps = Omit<SiloDevtoolsOptions, "silo">;

export type SiloDevtoolsPanelProps = Omit<SiloDevtoolsPanelOptions, "silo"> & {
  theme?: DevtoolsTheme;
};

/**
 * Mounts the inspector for the nearest `SiloProvider`. Renders an empty host
 * element on the server and follows the provider's store after mount.
 *
 * @example
 * ```tsx
 * <SiloProvider silo={silo}>
 *   <App />
 *   {import.meta.env.DEV ? <SiloDevtools /> : null}
 * </SiloProvider>
 * ```
 */
export const SiloDevtools = ({
  initialIsOpen = false,
  maxEvents = 200,
}: SiloDevtoolsProps) => {
  const silo = useSilo();
  const [devtools] = useState(
    () => new Devtools({ silo, initialIsOpen, maxEvents }),
  );

  useEffect(() => {
    devtools.setSilo(silo);
  }, [devtools, silo]);

  useEffect(() => {
    devtools.setMaxEvents(maxEvents);
  }, [devtools, maxEvents]);

  // React detaches and attaches a ref callback that is new, which would mount the inspector again on every render.
  const handleHostRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (element === null) {
        return;
      }

      devtools.mount(element);
      return devtools.unmount;
    },
    [devtools],
  );

  return createElement("div", {
    ref: handleHostRef,
    "data-silo-devtools": "",
  });
};

type PanelHostProps = {
  panel: Pick<Panel, "mount" | "unmount">;
  theme: DevtoolsTheme | undefined;
};

// Mounted from an effect rather than the ref callback, so a new theme
// restyles the mounted host instead of detaching and attaching it.
const PanelHost = ({ panel, theme }: PanelHostProps) => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (container === null) {
      return;
    }

    panel.mount(container, { theme });
  }, [panel, container, theme]);

  useEffect(() => panel.unmount, [panel]);

  return createElement("div", { ref: setContainer, style: { height: "100%" } });
};

/**
 * Mounts the embedded inspector for the nearest `SiloProvider`: no launcher,
 * no close button, no docking, filling its parent. Without `theme` it follows
 * the system colour scheme.
 *
 * @example
 * ```tsx
 * <SiloProvider silo={silo}>
 *   <aside style={{ height: 400 }}>
 *     <SiloDevtoolsPanel theme="dark" />
 *   </aside>
 * </SiloProvider>
 * ```
 */
export const SiloDevtoolsPanel = ({
  maxEvents = 200,
  theme,
}: SiloDevtoolsPanelProps) => {
  const silo = useSilo();
  const [panel] = useState(() => new Panel({ silo, maxEvents }));

  useEffect(() => {
    panel.setSilo(silo);
  }, [panel, silo]);

  useEffect(() => {
    panel.setMaxEvents(maxEvents);
  }, [panel, maxEvents]);

  return createElement(PanelHost, { panel, theme });
};

/**
 * A plugin for `@tanstack/react-devtools` that renders the embedded inspector
 * in its own pane and follows the shell's theme. It takes the store
 * explicitly, because the shell usually renders outside the provider.
 * Closing the pane unmounts the inspector; reopening it mounts it again with
 * the events it recorded before.
 *
 * @example
 * ```tsx
 * <TanStackDevtools plugins={[siloDevtoolsPlugin({ silo })]} />
 * ```
 */
export const siloDevtoolsPlugin = (options: SiloDevtoolsPanelOptions) => {
  const panel = getPluginPanel(options.silo, () => new Panel(options));

  return {
    id: "silo",
    name: "Silo",
    render: (_container: HTMLElement, { theme }: { theme: DevtoolsTheme }) =>
      createElement(PanelHost, { panel, theme }),
    destroy: () => {
      panel.unmount();
    },
  };
};
