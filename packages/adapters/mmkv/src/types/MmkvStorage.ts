/**
 * The methods of MMKV 3 and 4 that the adapter uses. A key goes with `delete`
 * in 3 and with `remove` in 4.
 *
 * @example
 * ```ts
 * const storage: MmkvStorage = createMMKV({ id: "app" });
 * ```
 */
export type MmkvStorage = {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  getAllKeys(): string[];
  addOnValueChangedListener(listener: (key: string) => void): {
    remove(): void;
  };
} & ({ delete(key: string): void } | { remove(key: string): boolean });
