/**
 * One thing that happened inside a store. `value` events carry the storage
 * and physical key of the record they belong to. Store observation failures
 * carry the affected storage and optional key; migrations carry neither. `type`
 * is a short phrase such as `write accepted`, `hydrate landed`, `outside
 * dropped` or `migration step`; `context` is the detail, whose cause can be
 * whatever an adapter or the application threw.
 *
 * @example
 * ```ts
 * silo.diagnostics.events.subscribe((event) => console.debug(event.type, event.key, event.context));
 * ```
 */
export type SiloDiagnosticEvent = {
  source: "value" | "migration" | "store";
  type: string;
  storage: string | null;
  key: string | null;
  timestamp: number;
  context: unknown;
};
