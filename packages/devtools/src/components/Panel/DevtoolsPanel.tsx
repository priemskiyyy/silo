import type { Silo, SiloSnapshot } from "@priemskiyyy/silo";
import { PanelBody } from "src/components/Panel/PanelBody";
import { PanelControls } from "src/components/Panel/PanelControls";
import { PanelHeader } from "src/components/Panel/PanelHeader";
import { ResizeHandle } from "src/components/Panel/ResizeHandle";
import { useAutoFocus } from "src/hooks/useAutoFocus";
import type { PanelPosition } from "src/types/PanelPosition";
import type { DevtoolsState } from "src/utils/devtoolsState";
import type { RecordedEvent } from "src/utils/EventLog";

type DevtoolsPanelProps = {
  silo: Silo;
  snapshot: SiloSnapshot;
  events: RecordedEvent[];
  recording: DevtoolsState["recording"];
  /** False when the panel opened from stored preferences, so mounting never steals focus. */
  autoFocus: boolean;
  position: PanelPosition;
  /** Height when docked to the bottom, width when docked to the right. */
  size: number;
  onSizeChange: (size: number) => void;
  onDock: () => void;
  onTogglePause: () => void;
  onShowValuesChange: (enabled: boolean) => void;
  onClear: () => void;
  onClose: () => void;
};

export const DevtoolsPanel = (props: DevtoolsPanelProps) => {
  const focusOnMount = useAutoFocus(props.autoFocus);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") {
      return;
    }

    event.stopPropagation();
    props.onClose();
  };

  return (
    <aside
      ref={focusOnMount}
      tabIndex={-1}
      class="panel"
      data-position={props.position}
      aria-label="Silo devtools"
      style={
        props.position === "bottom"
          ? { height: `${props.size}px` }
          : { width: `${props.size}px` }
      }
      onKeyDown={handleKeyDown}
    >
      <ResizeHandle
        position={props.position}
        size={props.size}
        onSizeChange={(size) => props.onSizeChange(size)}
      />
      <PanelHeader snapshot={props.snapshot}>
        <PanelControls
          position={props.position}
          onDock={() => props.onDock()}
          onClose={() => props.onClose()}
        />
      </PanelHeader>
      <PanelBody
        silo={props.silo}
        snapshot={props.snapshot}
        events={props.events}
        recording={props.recording}
        onTogglePause={() => props.onTogglePause()}
        onShowValuesChange={(enabled) => props.onShowValuesChange(enabled)}
        onClear={() => props.onClear()}
      />
    </aside>
  );
};
