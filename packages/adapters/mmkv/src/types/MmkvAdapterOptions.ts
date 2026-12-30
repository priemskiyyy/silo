import type { TextFormat } from "@priemskiyyy/silo";
import type { MmkvStorage } from "src/types/MmkvStorage";

/**
 * Options for `mmkv()`.
 *
 * @example
 * ```ts
 * const adapter = mmkv({ storage: createMMKV({ id: "app" }), format: superjson });
 * ```
 */
export type MmkvAdapterOptions<TStorage extends MmkvStorage = MmkvStorage> = {
  storage: TStorage;
  /** Overrides availability. Defaults to true. */
  available?: () => boolean;
  /** Serialization format. Defaults to JSON; changing it requires migrating existing data. */
  format?: TextFormat;
};
