import type { ObservableValue } from "@priemskiyyy/silo";
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js";
import type { Accessor } from "solid-js";

export const useObservableValue = <TValue>(
  observable: Accessor<ObservableValue<TValue>>,
  onChange?: (value: TValue) => void | Promise<unknown>,
): Accessor<TValue> => {
  const current = createMemo(observable);
  const [track, notify] = createSignal(undefined, { equals: false });
  createEffect(() => {
    const value = current();
    // A handle of the application may read a signal while it subscribes, which is no reason to subscribe again.
    onCleanup(untrack(() => value.subscribe(() => notify())));
    if (typeof onChange === "function") {
      onCleanup(untrack(() => value.subscribe(() => onChange(value.get()))));
    }
    // Recheck changes between the render and subscription.
    notify();
  });
  return () => {
    track();
    return current().get();
  };
};
