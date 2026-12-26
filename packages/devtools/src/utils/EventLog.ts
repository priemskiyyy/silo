import type { SiloDiagnosticEvent } from "@priemskiyyy/silo";
import { describeContext } from "src/utils/describeContext";
import type { RecordedEventKind } from "src/utils/getEventKind";

export type RecordedEvent = Omit<SiloDiagnosticEvent, "context"> & {
  id: number;
  context: string;
  summary: string;
  kind: RecordedEventKind;
};

// Clamp instead of throwing. A bad prop must not crash the host application.
const clampLimit = (limit: number) =>
  Number.isNaN(limit) ? 200 : Math.min(1_000, Math.max(1, Math.trunc(limit)));

export class EventLog {
  #events: RecordedEvent[] = [];
  #listeners = new Set<() => void>();
  #limit: number;
  #next = 0;
  #lastErrorAt: number | null = null;
  #scheduled = false;

  constructor(limit: number) {
    this.#limit = clampLimit(limit);
  }

  get = () => this.#events;

  /** When the latest error came, also after newer events have pushed it out. */
  get lastErrorAt() {
    return this.#lastErrorAt;
  }

  setLimit = (limit: number) => {
    this.#limit = clampLimit(limit);

    if (this.#events.length <= this.#limit) {
      return;
    }

    this.#events = this.#events.slice(0, this.#limit);
    this.#notify();
  };

  subscribe = (listener: () => void) => {
    const notify = () => listener();
    this.#listeners.add(notify);

    return () => {
      this.#listeners.delete(notify);
    };
  };

  add = (event: SiloDiagnosticEvent, showValues: boolean) => {
    this.#next += 1;
    const recorded = {
      ...event,
      id: this.#next,
      ...describeContext(event, showValues),
    };

    if (recorded.kind === "ERROR") {
      this.#lastErrorAt = recorded.timestamp;
    }

    this.#events = [recorded, ...this.#events].slice(0, this.#limit);
    this.#notify();
  };

  clear = () => {
    this.#events = [];
    this.#lastErrorAt = null;
    this.#notify();
  };

  #notify = () => {
    if (this.#scheduled) {
      return;
    }

    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;

      for (const listener of [...this.#listeners]) {
        if (!this.#listeners.has(listener)) {
          continue;
        }

        listener();
      }
    });
  };
}
