import type { Stored } from "src/laws/types/Step";

export const FALLBACK = "none";

/** The codec refuses to encode the first and to decode the second. */
export const UNENCODABLE = "unencodable";
export const UNDECODABLE = "undecodable";

/** Every value that is set expires after this many milliseconds. */
export const LIFETIME = 10;

/** What a failing storage throws, and what it reports when it cannot read. */
export const DISK = "disk";
export const UNREADABLE = "unreadable";

/** One moment before its deadline, exactly at it, and one after. */
export const DEADLINES = [1, 0, -1];

export const toRaw = (stored: Stored, now: number): unknown => {
  if (stored === null) {
    return undefined;
  }

  if (!("expiresIn" in stored)) {
    return stored.value;
  }

  return { value: stored.value, expires: { at: now + stored.expiresIn } };
};
