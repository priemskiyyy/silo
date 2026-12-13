import { createSignal } from "solid-js";
import type { Silo } from "@priemskiyyy/silo";
import { EventLog } from "src/utils/EventLog";

/** What both presentations render from: the store and the event limit as signals, and a log that outlives each mount. */
export const createDevtoolsSource = (silo: Silo, maxEvents: number) => {
  const [currentSilo, setSilo] = createSignal(silo);
  const [currentMaxEvents, setMaxEvents] = createSignal(maxEvents);

  return {
    silo: currentSilo,
    maxEvents: currentMaxEvents,
    log: new EventLog(maxEvents),
    setSilo: (next: Silo) => {
      setSilo(() => next);
    },
    setMaxEvents: (next: number) => {
      setMaxEvents(next);
    },
  };
};

export type DevtoolsSource = ReturnType<typeof createDevtoolsSource>;
