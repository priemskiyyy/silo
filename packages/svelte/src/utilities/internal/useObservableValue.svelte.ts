import type { ObservableValue } from "@priemskiyyy/silo";
import { untrack } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import type { ReadableValue } from "../../types/ReadableValue.js";

export const useObservableValue = <TValue>(
  observable: () => ObservableValue<TValue>,
  onChange?: (value: TValue) => void | Promise<unknown>,
): ReadableValue<TValue> => {
  const current = $derived.by(() => {
    const value = observable();
    return {
      value,
      // Called on the handle, because one that an application wrote may need its receiver.
      subscribe: createSubscriber((update) => value.subscribe(update)),
    };
  });
  $effect(() => {
    if (typeof onChange !== "function") {
      return;
    }
    const value = current.value;
    // A handle of the application may read state while it subscribes, which is no reason to subscribe again.
    return untrack(() => value.subscribe(() => onChange(value.get())));
  });
  return {
    get current() {
      current.subscribe();
      return current.value.get();
    },
  };
};
