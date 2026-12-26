/** Everything that an application and its storage can see after one step. */
export type Frame = {
  shown: string;
  /** `ready`, `hydrating`, or the phase and the cause of an error. */
  status: string;
  /** What a subscriber read each time it was told during this step. */
  told: string[];
  /** What lies in the storage, as text. */
  stored: string;
  /** The calls that the storage has not answered, oldest first. */
  open: string[];
  /** Every promise that was asked for so far, with what became of it. */
  promises: string[];
  /** What `set` threw in this step. */
  threw: string | null;
};
