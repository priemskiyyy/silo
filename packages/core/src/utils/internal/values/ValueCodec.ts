import type { ValueDefinition } from "src/types/ValueDefinition";
import { assertUnreachable } from "src/utils/common/assertUnreachable";

// JSON stores an endless deadline as null.
type Envelope = { value: unknown; expires: { at: number | null } };

type Inbound =
  | { kind: "absent" }
  | { kind: "expired" }
  | { kind: "value"; value: unknown }
  | { kind: "invalid"; error: unknown };

/** Owns the stored representation: codec conversion and expiry envelopes. */
export class ValueCodec {
  #options;

  constructor(options: {
    definition: ValueDefinition<unknown>;
    now: () => number;
  }) {
    this.#options = options;
  }

  get fallback() {
    return this.#options.definition.fallback;
  }

  encode(value: unknown) {
    const { definition, now } = this.#options;
    const raw = definition.encode(value);
    const { expires } = definition;
    if (expires === undefined || raw === undefined) {
      return raw;
    }
    if (expires.in !== undefined) {
      return {
        value: raw,
        expires: { at: now() + expires.in },
      } satisfies Envelope;
    }
    if (expires.at !== undefined) {
      return { value: raw, expires: { at: expires.at } } satisfies Envelope;
    }
    return assertUnreachable(expires);
  }

  decode(raw: unknown): Inbound {
    if (raw === undefined) {
      return { kind: "absent" };
    }
    const { definition, now } = this.#options;

    try {
      // Bare values predate expiry support and remain readable without a deadline.
      if (definition.expires !== undefined && isEnvelope(raw)) {
        if (raw.expires.at !== null && raw.expires.at <= now()) {
          return { kind: "expired" };
        }
        raw = raw.value;
      }

      const value = definition.decode(raw);

      return value === undefined
        ? { kind: "absent" }
        : { kind: "value", value };
    } catch (error) {
      return { kind: "invalid", error };
    }
  }
}

const isEnvelope = (raw: unknown): raw is Envelope => {
  if (typeof raw !== "object" || raw === null) {
    return false;
  }

  if (!("value" in raw) || !("expires" in raw)) {
    return false;
  }

  const { expires } = raw;

  if (typeof expires !== "object" || expires === null) {
    return false;
  }

  if (!("at" in expires)) {
    return false;
  }

  return typeof expires.at === "number" || expires.at === null;
};
