/**
 * Sets or removes one parameter in the text of a query or a fragment. Every
 * other parameter keeps its spelling: `URLSearchParams` would write `%20` as
 * `+` and `debug` as `debug=`, and would destroy what is not UTF-8.
 *
 * @example
 * ```ts
 * replaceParameter("?q=a%20b&debug", "filter", "open"); // "?q=a%20b&debug&filter=open"
 * ```
 */
export const replaceParameter = (
  parameters: string,
  key: string,
  text: string | null,
) => {
  const written =
    text === null ? [] : [new URLSearchParams([[key, text]]).toString()];

  const parts = parameters === "" ? [] : parameters.split("&");

  // URLSearchParams drops a leading "?", and only there. Every later part keeps its own.
  const owned = parts.map((part, at) =>
    new URLSearchParams(at === 0 ? part : `&${part}`).has(key),
  );

  const first = owned.indexOf(true);

  if (first === -1) {
    return [...parts, ...written].filter((part) => part !== "?").join("&");
  }

  return parts
    .flatMap((part, at) => {
      if (owned[at] !== true) {
        return [part];
      }

      return at === first ? written : [];
    })
    .join("&");
};
