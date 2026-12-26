import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { TextFormat, TextStorageChange } from "@priemskiyyy/silo";
import type { Badge, BadgeChange } from "src/badge";

export const fromBadge = (badge: Badge, format?: TextFormat) => {
  const stops = new Set<() => void>();

  // The text of a change is as old as its news. The badge knows what it holds now.
  const readChange = ({ slot }: BadgeChange): TextStorageChange => {
    if (slot === null) {
      return { key: null };
    }

    try {
      return { key: slot, text: badge.read(slot) };
    } catch (cause) {
      return { key: slot, error: { cause } };
    }
  };

  return createTextStorageAdapter({
    mode: "sync",
    name: "badge",
    native: badge,
    format,
    read: (key) => badge.read(key),
    write: (key, text) => badge.write(key, text),
    remove: (key) => badge.erase(key),
    keys: () => badge.listSlots(),
    available: () => badge.isInserted(),
    dispose: () => {
      for (const stop of [...stops]) {
        stop();
      }
    },
    observe: (listener) => {
      const stopListening = badge.onChange((change) =>
        listener(readChange(change)),
      );

      const stop = () => {
        stops.delete(stop);
        stopListening();
      };

      stops.add(stop);

      return stop;
    },
  });
};
