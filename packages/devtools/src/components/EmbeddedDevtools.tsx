import { createMemo, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import type { Silo } from "@priemskiyyy/silo";
import { PanelBody } from "src/components/Panel/PanelBody";
import { PanelHeader } from "src/components/Panel/PanelHeader";
import { useObservableValue } from "src/hooks/useObservableValue";
import { useRecording } from "src/hooks/useRecording";
import { embeddedStyles, styles } from "src/styles";
import { devtoolsReducer, initialDevtoolsState } from "src/utils/devtoolsState";
import type { DevtoolsAction } from "src/utils/devtoolsState";
import type { EventLog } from "src/utils/EventLog";

export type EmbeddedDevtoolsProps = {
  silo: Accessor<Silo>;
  maxEvents: Accessor<number>;
  log: EventLog;
};

/** The shadow-root application of the embedded inspector: the floating panel's header and body, always open, filling its host. */
export const EmbeddedDevtools = (props: EmbeddedDevtoolsProps) => {
  // Always open, so only the recording half of the floating state ever changes.
  const [state, setState] = createSignal(initialDevtoolsState(true));
  const snapshot = useObservableValue(() => props.silo().diagnostics);
  const events = useObservableValue(() => props.log);
  const recording = createMemo(() => state().recording);

  const dispatch = (action: DevtoolsAction) => {
    setState((current) => devtoolsReducer(current, action));
  };

  useRecording(props, recording);

  return (
    <section class="inspector" aria-label="Silo devtools">
      <style>{`${styles}${embeddedStyles}`}</style>
      <PanelHeader snapshot={snapshot()} />
      <PanelBody
        silo={props.silo()}
        snapshot={snapshot()}
        events={events()}
        recording={recording()}
        onTogglePause={() => dispatch({ type: "TOGGLE_PAUSE" })}
        onShowValuesChange={(enabled) =>
          dispatch({ type: "SET_SHOW_VALUES", enabled })
        }
        onClear={props.log.clear}
      />
    </section>
  );
};
