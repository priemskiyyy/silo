/** When a parameter was written, and by which tab. */
type Stamp = { at: number; by: string };

const isLater = (one: Stamp, other: Stamp) =>
  one.at === other.at ? one.by > other.by : one.at > other.at;

const readStamp = (message: object): Stamp | null => {
  if (!("at" in message) || typeof message.at !== "number") {
    return null;
  }

  if (!("by" in message) || typeof message.by !== "string") {
    return null;
  }

  return { at: message.at, by: message.by };
};

/**
 * Puts the writes of all tabs into one order, so that two tabs that write together keep the same
 * one. The tab decides between two writes of one moment.
 */
export const createClock = () => {
  // `crypto.randomUUID` is missing on a page without https.
  const by = Math.random().toString(36).slice(2);
  const latest = new Map<string, Stamp>();

  return {
    /** Stamps a write of this tab, later than everything that is known of the key. */
    stamp: (key: string) => {
      const known = latest.get(key)?.at ?? 0;
      const stamp = { at: Math.max(Date.now(), known + 1), by };

      latest.set(key, stamp);

      return stamp;
    },

    /** Whether the write of another tab is the latest one. An older version does not say when it wrote, and is always heard. */
    admit: (message: { key: string }) => {
      const stamp = readStamp(message);

      if (stamp === null) {
        return true;
      }

      const known = latest.get(message.key);

      if (known !== undefined && !isLater(stamp, known)) {
        return false;
      }

      latest.set(message.key, stamp);

      return true;
    },
  };
};
