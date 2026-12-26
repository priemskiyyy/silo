/** What lies in the storage, or is on its way there, as text that two worlds can compare. */
export const describeRaw = (raw: unknown) =>
  raw === undefined ? "nothing" : JSON.stringify(raw);
