/**
 * Whether two raw values are the same one, as far as JSON can tell. A backend hands an echo back
 * as a copy, with its keys in another order, without `undefined`, or with a date as text. What
 * JSON cannot tell counts as different.
 */
export const isSameRaw = (left: unknown, right: unknown) => {
  if (Object.is(left, right)) {
    return true;
  }

  try {
    return describe(left) === describe(right);
  } catch {
    return false;
  }
};

const describe = (raw: unknown) =>
  JSON.stringify(raw, (_key, inner: unknown) => {
    if (typeof inner !== "object" || inner === null || Array.isArray(inner)) {
      return inner;
    }

    if (!isPlain(inner)) {
      throw new TypeError("A value of its own kind cannot be compared.");
    }

    return Object.fromEntries(
      [...Object.entries(inner)].sort(([left], [right]) =>
        left < right ? -1 : 1,
      ),
    );
  });

// Also for an object of another realm, whose prototype is not this `Object.prototype`.
const isPlain = (value: object) => {
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === null || Object.getPrototypeOf(prototype) === null;
};
