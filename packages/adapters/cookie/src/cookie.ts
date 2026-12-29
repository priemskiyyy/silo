import { createTextStorageAdapter } from "@priemskiyyy/silo";
import type { CookieAdapterOptions } from "src/types/CookieAdapterOptions";
import { toSeconds } from "src/utils/internal/toSeconds";

const parse = (header: string) => {
  const cookies = new Map<string, string>();

  for (const entry of header.split(";")) {
    const separator = entry.indexOf("=");

    if (separator === -1) {
      continue;
    }

    try {
      cookies.set(
        decodeURIComponent(entry.slice(0, separator).trim()),
        entry.slice(separator + 1).trim(),
      );
    } catch {
      // Ignore malformed cookie names written by other code.
    }
  }

  return cookies;
};

/**
 * Stores URI-encoded JSON in document.cookie and verifies writes by reading them back.
 *
 * @example
 * ```ts
 * const adapter = cookie({ maxAge: "365d", sameSite: "lax" });
 * ```
 */
export const cookie = ({
  path = "/",
  domain,
  secure = false,
  sameSite,
  maxAge,
  namespace = "visible",
  available,
  format,
}: CookieAdapterOptions = {}) => {
  const lifetime = maxAge === undefined ? undefined : toSeconds(maxAge);
  let page: Document | null | undefined;

  const resolve = () => {
    try {
      const document = globalThis.document;

      if (document === undefined) {
        return null;
      }

      if (typeof document.cookie !== "string") {
        return null;
      }

      if (globalThis.navigator.cookieEnabled === false) {
        return null;
      }

      return document;
    } catch {
      return null;
    }
  };

  const native = () => {
    if (page !== undefined) {
      return page;
    }

    page = resolve();

    return page;
  };

  const writable = (operation: string, key: string) => {
    const platform = native();

    if (platform === null) {
      throw new Error(
        `Cannot ${operation} "${key}" through the cookie adapter: this environment has no document.cookie, so nothing was persisted.`,
      );
    }

    return platform;
  };

  const attributes = [
    `path=${path}`,
    ...(domain === undefined ? [] : [`domain=${domain}`]),
    ...(secure ? ["secure"] : []),
    ...(sameSite === undefined ? [] : [`samesite=${sameSite}`]),
  ].join("; ");

  const writeHeader = (
    document: Document,
    key: string,
    value: string,
    age: number | undefined,
  ) => {
    const expiry = age === undefined ? "" : `; max-age=${age}`;

    document.cookie = `${encodeURIComponent(key)}=${value}; ${attributes}${expiry}`;
  };

  return createTextStorageAdapter<Document | null>({
    mode: "sync",
    name: "cookie",
    get native() {
      return native();
    },
    format,
    keyspace: { namespace },
    read: (key) => {
      const platform = native();

      if (platform === null) {
        return undefined;
      }

      const encoded = parse(platform.cookie).get(key);

      return encoded === undefined ? undefined : decodeURIComponent(encoded);
    },
    write: (key, text) => {
      const platform = writable("write", key);
      const encoded = encodeURIComponent(text);

      writeHeader(platform, key, encoded, lifetime);

      // Cookie setters can silently refuse a write, so verify the stored value.
      if (parse(platform.cookie).get(key) !== encoded) {
        throw new Error(
          `The browser refused to store the cookie "${key}": it is over the size limit, or its attributes do not fit this page.`,
        );
      }
    },
    remove: (key) => {
      const platform = writable("remove", key);

      writeHeader(platform, key, "", 0);

      // The browser expires only the cookie on this path and domain, and says nothing about another one.
      if (parse(platform.cookie).has(key)) {
        throw new Error(
          `The cookie "${key}" is still there after its removal: it was stored with another path or domain than this adapter's.`,
        );
      }
    },
    available: available ?? (() => native() !== null),
    keys: () => {
      const platform = native();

      return platform === null ? [] : [...parse(platform.cookie).keys()];
    },
    dispose: () => {},
  });
};
