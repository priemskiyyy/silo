/** Who sent a message, and how many messages it had sent before. */
type Stamp = { by: string; number: number };

const readStamp = (message: unknown): Stamp | null => {
  if (typeof message !== "object" || message === null) {
    return null;
  }

  if (!("by" in message) || typeof message.by !== "string") {
    return null;
  }

  if (!("number" in message) || typeof message.number !== "number") {
    return null;
  }

  return { by: message.by, number: message.number };
};

/**
 * Numbers the messages of this device and finds a message that comes after a newer one of the same
 * sender. It says nothing about the order of two senders: only the storage knows that.
 */
export const createSequence = () => {
  // `crypto.randomUUID` is missing on a page without https.
  const by = Math.random().toString(36).slice(2);
  const latest = new Map<string, number>();
  let number = 0;

  const remember = (key: string, stamp: Stamp) =>
    latest.set(`${stamp.by} ${key}`, stamp.number);

  return {
    /** Numbers a message of this device. */
    stamp: (key: string): Stamp => {
      number += 1;
      remember(key, { by, number });

      return { by, number };
    },

    /** Whether the sender has said something newer about the key. A message without a sender is never late. */
    isLate: (key: string, message: unknown) => {
      const stamp = readStamp(message);

      if (stamp === null) {
        return false;
      }

      if (stamp.number < (latest.get(`${stamp.by} ${key}`) ?? 0)) {
        return true;
      }

      remember(key, stamp);

      return false;
    },
  };
};
