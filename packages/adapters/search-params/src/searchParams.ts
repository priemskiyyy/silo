import { createTextStorageAdapter } from "@priemskiyyy/silo";
import { createClock } from "src/createClock";
import { replaceParameter } from "src/replaceParameter";
import type { SearchParamsAdapterOptions } from "src/types/SearchParamsAdapterOptions";

type Announcement = { key: string; text: string | null };

const isAnnouncement = (data: unknown): data is Announcement => {
  if (typeof data !== "object" || data === null) {
    return false;
  }

  if (!("key" in data) || typeof data.key !== "string") {
    return false;
  }

  if (!("text" in data)) {
    return false;
  }

  return typeof data.text === "string" || data.text === null;
};

/**
 * Stores values in URL parameters using replaceState.
 * Optional cross-tab synchronization updates URLs on the same path.
 *
 * @example
 * ```ts
 * const adapter = searchParams({ hash: true, sharing: "cross-tab" });
 * ```
 */
export const searchParams = ({
  hash = false,
  sharing = "single-tab",
  namespace = "hidden",
  available,
  format,
}: SearchParamsAdapterOptions = {}) => {
  let page: Location | null | undefined;
  let channel: BroadcastChannel | null = null;
  const clock = createClock();
  const stops = new Set<() => void>();
  const event = hash ? "hashchange" : "popstate";

  const resolve = () => {
    try {
      const { location, history } = globalThis;

      if (location === undefined) {
        return null;
      }

      if (history === undefined) {
        return null;
      }

      return typeof history.replaceState === "function" ? location : null;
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
        `Cannot ${operation} "${key}" through the search-params adapter: this environment has no location, so nothing was persisted.`,
      );
    }

    return platform;
  };

  const textOf = (location: Location) =>
    hash ? location.hash.slice(1) : location.search;

  // The router and other scripts can change the URL without notifying this adapter.
  const parametersOf = (location: Location) =>
    new URLSearchParams(textOf(location));

  const replace = (location: Location, parameters: string) => {
    const url = new URL(location.href);

    url[hash ? "hash" : "search"] = parameters;

    globalThis.history.replaceState(globalThis.history.state, "", url);
  };

  // One channel both sends and receives, avoiding echoes of this adapter's writes.
  const openChannel = (location: Location) => {
    if (sharing === "single-tab") {
      return null;
    }

    const Channel = globalThis.BroadcastChannel;

    if (typeof Channel !== "function") {
      return null;
    }

    if (channel === null) {
      channel = new Channel(
        `silo:search-params:${hash ? "hash" : "search"}:${location.pathname}`,
      );
    }

    return channel;
  };

  const apply = (location: Location, { key, text }: Announcement) => {
    replace(location, replaceParameter(textOf(location), key, text));
  };

  const change = (location: Location, announcement: Announcement) => {
    apply(location, announcement);
    openChannel(location)?.postMessage({
      ...announcement,
      ...clock.stamp(announcement.key),
    });
  };

  return createTextStorageAdapter<Location | null>({
    mode: "sync",
    name: "search-params",
    get native() {
      return native();
    },
    format,
    keyspace: { namespace },
    read: (key) => {
      const platform = native();

      return platform === null ? undefined : parametersOf(platform).get(key);
    },
    write: (key, text) => change(writable("write", key), { key, text }),
    remove: (key) => change(writable("remove", key), { key, text: null }),
    available: available ?? (() => native() !== null),
    keys: () => {
      const platform = native();

      return platform === null
        ? []
        : [...new Set(parametersOf(platform).keys())];
    },
    dispose: () => {
      for (const stop of [...stops]) {
        stop();
      }

      channel?.close();
      channel = null;
    },
    observe: (listener) => {
      const platform = native();

      if (platform === null) {
        return () => {};
      }

      const handleNavigation = () => listener({ key: null });
      const handleMessage = ({ data }: MessageEvent<unknown>) => {
        if (!isAnnouncement(data) || !clock.admit(data)) {
          return;
        }

        apply(platform, data);
        listener(data);
      };
      const target = openChannel(platform);
      const stop = () => {
        if (!stops.delete(stop)) {
          return;
        }

        globalThis.removeEventListener(event, handleNavigation);
        target?.removeEventListener("message", handleMessage);
      };

      globalThis.addEventListener(event, handleNavigation);
      target?.addEventListener("message", handleMessage);
      stops.add(stop);

      return stop;
    },
  });
};
