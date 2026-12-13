import { createEffect, createMemo, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";
import type { Silo } from "@priemskiyyy/silo";
import type { DevtoolsState } from "src/utils/devtoolsState";
import type { EventLog } from "src/utils/EventLog";

type RecordingSource = {
  silo: Accessor<Silo>;
  maxEvents: Accessor<number>;
  log: EventLog;
};

/** Records the store's diagnostic events into the log while the owner is mounted and recording is not paused. */
export const useRecording = (
  source: RecordingSource,
  recording: Accessor<DevtoolsState["recording"]>,
) => {
  const isPaused = createMemo(() => recording().isPaused);

  createEffect(() => {
    source.log.setLimit(source.maxEvents());
  });

  createEffect(() => {
    if (isPaused()) {
      return;
    }

    const { diagnostics } = source.silo();
    onCleanup(
      diagnostics.events.subscribe((event) =>
        source.log.add(event, recording().showValues),
      ),
    );
  });
};
