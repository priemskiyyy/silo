import type { StorageChange } from "@priemskiyyy/silo";
import type { SimulcastChannel } from "src/types/SimulcastChannel";

/**
 * Options for `simulcast()`.
 *
 * @example
 * ```ts
 * const options: SimulcastAdapterOptions<AsyncStorageAdapter<HttpHandle>> = {
 *   adapter: http({ url: "https://api.example.com/kv" }),
 *   channel: realtime.channel("silo"),
 * };
 * ```
 */
export type SimulcastAdapterOptions<TAdapter> = {
  adapter: TAdapter;
  channel: SimulcastChannel;
  /**
   * Announces a write of this device. The message also says who sent it and which number it has, so
   * that a late one is not taken for the newest. Pass it on as it is.
   */
  publish?: (change: StorageChange) => void | Promise<unknown>;
  available?: () => boolean;
};
