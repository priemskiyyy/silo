/** What changed in the storage of a badge. Without a slot, everything can be different. */
export type BadgeChange =
  { slot: string; text: string | null } | { slot: null };

/** The storage of a badge. The app gets one from the shell when it starts, and shares it with other programs of the terminal. */
export type Badge = {
  isInserted: () => boolean;
  /** `null` for a slot that holds nothing. It throws while the contact is bad. */
  read: (slot: string) => string | null;
  /** It throws when the badge is full or the contact is bad. */
  write: (slot: string, text: string) => void;
  erase: (slot: string) => void;
  listSlots: () => string[];
  /** Tells about every change, whoever made it, in the right order and a moment later. */
  onChange: (listener: (change: BadgeChange) => void) => () => void;
};
