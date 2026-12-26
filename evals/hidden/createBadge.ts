import type { Badge, BadgeChange } from "src/badge";

/** A badge that a test plays. It tells about a change only when the test says so, as the real one does a moment later. */
export const createBadge = () => {
  const slots = new Map<string, string>();
  const listeners = new Set<{ listener: (change: BadgeChange) => void }>();
  const untold: BadgeChange[] = [];

  let isInserted = true;
  let isFull = false;
  let isContactBad = false;

  const change = (slot: string, text: string | null) => {
    if (text === null) {
      slots.delete(slot);
    } else {
      slots.set(slot, text);
    }

    untold.push({ slot, text });
  };

  const badge: Badge = {
    isInserted: () => isInserted,
    read: (slot) => {
      if (isContactBad) {
        throw new Error("The contact is bad.");
      }

      return slots.get(slot) ?? null;
    },
    write: (slot, text) => {
      if (isFull) {
        throw new Error("The badge is full.");
      }

      change(slot, text);
    },
    erase: (slot) => {
      if (isFull) {
        throw new Error("The badge refuses.");
      }

      change(slot, null);
    },
    listSlots: () => [...slots.keys()],
    onChange: (listener) => {
      const registration = { listener };

      listeners.add(registration);

      return () => {
        listeners.delete(registration);
      };
    },
  };

  const tellNext = () => {
    const next = untold.shift();

    if (next === undefined) {
      return;
    }

    for (const { listener } of [...listeners]) {
      listener(next);
    }
  };

  return {
    badge,
    slots,
    /** What another program of the terminal does. */
    change,
    wipe: () => {
      slots.clear();
      untold.push({ slot: null });
    },
    tellNext,
    tellAll: () => {
      while (untold.length > 0) {
        tellNext();
      }
    },
    pullOut: () => {
      isInserted = false;
    },
    setFull: (next: boolean) => {
      isFull = next;
    },
    setContactBad: (next: boolean) => {
      isContactBad = next;
    },
    countListeners: () => listeners.size,
  };
};
