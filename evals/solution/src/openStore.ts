import { Silo, value } from "@priemskiyyy/silo";
import type { TextFormat } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import type { Badge } from "src/badge";
import { fromBadge } from "src/fromBadge";

type Theme = "light" | "dark";

const HOUR = 3_600_000;

const readTheme = (raw: unknown): Theme => {
  if (raw === "light" || raw === "dark") {
    return raw;
  }

  throw new Error("This is no theme.");
};

const readParcels = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    return raw.map(String);
  }

  throw new Error("This is no list of parcels.");
};

const CourierSchema = {
  theme: value<Theme>({
    codec: { encode: (theme) => theme, decode: readTheme },
    fallback: "light",
  }),
  parcels: value<string[]>({
    codec: { encode: (parcels) => parcels, decode: readParcels },
    fallback: [],
  }),
  pin: value<string>({ expires: { in: 8 * HOUR } }),
};

// The app of last year wrote no JSON, and a parcel like "17" shall not become a number.
const plainText: TextFormat = { stringify: String, parse: (text) => text };

const OLD_PARCELS = "parcels/";

export const openStore = (badge: Badge, now: () => number) =>
  new Silo({
    storages: {
      default: {
        adapters: [fromBadge(badge), memory()],
        schema: CourierSchema,
      },
      old: {
        namespace: "",
        adapters: [fromBadge(badge, plainText), memory()],
        schema: {},
      },
    },
    migrations: {
      1: (store) => {
        const old = store.storage("old");
        const theme = old.get("theme");

        if (theme === "night" || theme === "day") {
          store.set("theme", theme === "night" ? "dark" : "light");
          old.remove("theme");
        }

        for (const slot of old.keys()) {
          const parcels = slot.startsWith(OLD_PARCELS)
            ? old.get(slot)
            : undefined;

          if (typeof parcels !== "string") {
            continue;
          }

          store.set(
            `people:${slot.slice(OLD_PARCELS.length)}:parcels`,
            parcels.split(",").filter((parcel) => parcel !== ""),
          );
          old.remove(slot);
        }
      },
    },
    now,
  });
