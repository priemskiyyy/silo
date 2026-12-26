/**
 * Copies a context or a stored value into plain, size-bounded data. Reads own
 * property descriptors so getters and toJSON never run. Redacts sensitive keys
 * always, and hides value-like keys unless values are shown. A Date is its ISO
 * text, a Map its entries and a Set its items.
 */
export const inspectContext = (context: unknown, showValues: boolean) => {
  const seen = new WeakSet<object>();
  let remaining = 200;

  const coverOf = (key: string) => {
    if (/token|authorization|password|secret|cookie/i.test(key)) {
      return "[Redacted]";
    }

    if (!showValues && /^(?:value|raw|data)$/i.test(key)) {
      return "[Values are hidden]";
    }

    return null;
  };

  const inspectItems = (
    items: Map<unknown, unknown> | Set<unknown>,
    depth: number,
  ) => {
    const entries: [unknown, unknown][] = [...items.entries()];

    const inspected = entries.slice(0, 50).map(([key, item]) => {
      if (items instanceof Set) {
        return inspect(item, depth + 1);
      }

      const cover = typeof key === "string" ? coverOf(key) : null;

      return [inspect(key, depth + 1), cover ?? inspect(item, depth + 1)];
    });

    return entries.length > 50 ? [...inspected, "[Truncated]"] : inspected;
  };

  const inspect = (value: unknown, depth: number): unknown => {
    remaining -= 1;

    if (remaining < 0 || depth > 6) {
      return "[Truncated]";
    }

    if (typeof value === "string") {
      if (value.length <= 2_000) {
        return value;
      }

      return `${value.slice(0, 2_000)}… [Truncated]`;
    }

    if (typeof value === "bigint") {
      return `${value}n`;
    }

    if (typeof value === "function" || typeof value === "symbol") {
      return `[${typeof value}]`;
    }

    if (typeof value !== "object" || value === null) {
      return value;
    }

    if (seen.has(value)) {
      return "[Circular or repeated reference]";
    }

    seen.add(value);

    if (value instanceof Date) {
      return Number.isNaN(value.getTime())
        ? "[Invalid Date]"
        : value.toISOString();
    }

    if (value instanceof Map || value instanceof Set) {
      return inspectItems(value, depth);
    }

    const entries = Object.entries(Object.getOwnPropertyDescriptors(value));
    const result: Record<string, unknown> = Object.create(null);

    for (const [key, descriptor] of entries.slice(0, 50)) {
      if (remaining < 0) {
        result["…"] = "[Truncated]";
        break;
      }

      const cover = coverOf(key);

      if (cover !== null) {
        result[key] = cover;
        continue;
      }

      if (!("value" in descriptor)) {
        result[key] = "[Accessor]";
        continue;
      }

      result[key] = inspect(descriptor.value, depth + 1);
    }

    if (entries.length > 50) {
      result["…"] = "[Truncated]";
    }

    if (Array.isArray(value)) {
      return Object.entries(result).flatMap(([key, item]) =>
        key === "length" ? [] : [item],
      );
    }

    return result;
  };

  return inspect(context, 0);
};
