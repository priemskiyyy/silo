import type { ObservableValue } from "@priemskiyyy/silo";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useSyncExternalStore,
} from "react";

/**
 * Reads an external snapshot and optionally observes subsequent changes with the latest callback.
 *
 * @example
 * ```ts
 * const silo = useSilo();
 * const status = useObservableValue(silo.status, getServerSiloStatus);
 * ```
 */
export const useObservableValue = <TValue>(
  value: ObservableValue<TValue>,
  getServerSnapshot: () => TValue,
  onChange?: (value: TValue) => void | Promise<unknown>,
) => {
  const handleChange = useEffectEvent(() => {
    if (typeof onChange !== "function") {
      return;
    }

    return onChange(value.get());
  });

  const hasOnChange = typeof onChange === "function";

  // A separate effect-owned listener isolates callback errors from React's snapshot updates.
  useEffect(() => {
    if (!hasOnChange) {
      return;
    }

    return value.subscribe(() => handleChange());
  }, [value, hasOnChange]);

  // Called on the handle, because one that an application wrote may need its receiver.
  const subscribe = useCallback(
    (listener: () => void) => value.subscribe(listener),
    [value],
  );

  return useSyncExternalStore(subscribe, () => value.get(), getServerSnapshot);
};
