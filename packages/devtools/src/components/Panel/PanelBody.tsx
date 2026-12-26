import type { Silo, SiloSnapshot } from "@priemskiyyy/silo";
import { Show, createMemo } from "solid-js";
import { RecordDetail } from "src/components/Records/RecordDetail";
import { RecordList } from "src/components/Records/RecordList";
import { Timeline } from "src/components/Timeline/Timeline";
import { useEventFilters } from "src/hooks/useEventFilters";
import type { DevtoolsState } from "src/utils/devtoolsState";
import type { RecordedEvent } from "src/utils/EventLog";

type PanelBodyProps = {
  silo: Silo;
  snapshot: SiloSnapshot;
  events: RecordedEvent[];
  recording: DevtoolsState["recording"];
  onTogglePause: () => void;
  onShowValuesChange: (enabled: boolean) => void;
  onClear: () => void;
};

/** The records sidebar, the selected record and the timeline, shared by the floating and the embedded inspector. */
export const PanelBody = (props: PanelBodyProps) => {
  const filters = useEventFilters(() => props.events);
  // The selection names a record; the snapshot says whether it still exists.
  const selectedRecord = createMemo(() => {
    const selected = filters.filters().record;

    if (selected === null) {
      return null;
    }

    return (
      props.snapshot.records.find(
        (record) =>
          record.storage === selected.storage &&
          record.physicalKey === selected.physicalKey,
      ) ?? null
    );
  });

  // Another record gets a detail of its own, so that no draft or error moves over to it.
  const selectedKey = createMemo(() => {
    const record = selectedRecord();

    return record === null
      ? null
      : JSON.stringify([record.storage, record.physicalKey]);
  });

  return (
    <div class="body">
      <RecordList
        storages={props.snapshot.storages}
        records={props.snapshot.records}
        selected={filters.filters().record}
        onSelect={(record) => filters.update({ record })}
      />
      <div class="main">
        <Show when={selectedKey()} keyed>
          <Show when={selectedRecord()}>
            {(record) => (
              <RecordDetail
                silo={props.silo}
                record={record()}
                showValues={props.recording.showValues}
                onClose={() => filters.update({ record: null })}
              />
            )}
          </Show>
        </Show>
        <Timeline
          events={props.events}
          recording={props.recording}
          filters={filters}
          onTogglePause={() => props.onTogglePause()}
          onShowValuesChange={(enabled) => props.onShowValuesChange(enabled)}
          onClear={() => props.onClear()}
        >
          <Timeline.Toolbar />
          <Timeline.Kinds />
          <Timeline.Rows emptyState={<Timeline.Empty />} />
        </Timeline>
      </div>
    </div>
  );
};
