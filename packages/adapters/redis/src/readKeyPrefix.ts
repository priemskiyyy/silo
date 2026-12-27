/** The `keyPrefix` of an ioredis client, which it puts before a key and not before a pattern. */
export const readKeyPrefix = (client: object) => {
  if (!("options" in client)) {
    return "";
  }

  const { options } = client;

  if (typeof options !== "object" || options === null) {
    return "";
  }

  if (!("keyPrefix" in options) || typeof options.keyPrefix !== "string") {
    return "";
  }

  return options.keyPrefix;
};
