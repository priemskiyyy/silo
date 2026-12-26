/**
 * Expiry as a lifetime in milliseconds or an absolute Unix timestamp in milliseconds.
 *
 * The deadline is checked when a stored value is loaded, and never by a timer. A
 * value that is already loaded stays until it is read from storage again.
 *
 * @example
 * ```ts
 * value<string>({ expires: { in: 60_000 } });
 * value<string>({ expires: { at: Date.UTC(2030, 0, 1) } });
 * ```
 */
export type Expiration =
  { in: number; at?: never } | { at: number; in?: never };
