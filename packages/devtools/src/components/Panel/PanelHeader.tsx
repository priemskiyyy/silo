import type { ParentProps } from "solid-js";
import type { SiloSnapshot } from "@priemskiyyy/silo";
import { SiloIcon } from "src/components/SiloIcon";
import { formatVersion } from "src/formatting/formatVersion";

type PanelHeaderProps = ParentProps<{ snapshot: SiloSnapshot }>;

export const PanelHeader = (props: PanelHeaderProps) => (
  <header class="header">
    <SiloIcon />
    <strong>Silo</strong>
    <span class="status" data-state={props.snapshot.status.state}>
      <span class="dot" data-state={props.snapshot.status.state} />
      {props.snapshot.status.state}
    </span>
    <code class="version" title="Migration version">
      {formatVersion(props.snapshot.version)}
    </code>
    {props.children}
  </header>
);
