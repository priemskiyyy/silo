import { UNDECODABLE } from "src/laws/histories/vocabulary";

type Found =
  { cause: string } | { isExpired: boolean; value: string | undefined };

/** docs/ttl.md: a bare value never expires, and a deadline that has come reads as absent. */
export const readRaw = (raw: unknown, now: number): Found => {
  if (raw === undefined) {
    return { isExpired: false, value: undefined };
  }

  let inner: unknown = raw;

  if (typeof raw === "object" && raw !== null && "value" in raw) {
    inner = raw.value;

    if (hasPassed(raw, now)) {
      return { isExpired: true, value: undefined };
    }
  }

  if (typeof inner !== "string" || inner === UNDECODABLE) {
    return { cause: UNDECODABLE };
  }

  return { isExpired: false, value: inner };
};

const hasPassed = (raw: object, now: number) => {
  if (!("expires" in raw) || typeof raw.expires !== "object") {
    return false;
  }

  if (raw.expires === null || !("at" in raw.expires)) {
    return false;
  }

  return typeof raw.expires.at === "number" && raw.expires.at <= now;
};
