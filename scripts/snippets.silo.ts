import { Silo, value } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

// The store an example imports as `src/silo` when its page declares none.

export const ThemeSchema = z.enum(["light", "dark"]);
export const UserSchema = z.object({ id: z.string(), name: z.string() });

export type Theme = z.infer<typeof ThemeSchema>;
export type User = z.infer<typeof UserSchema>;

export const Schema = {
  theme: value({ schema: ThemeSchema, fallback: "light" }),
  draft: value({ schema: z.string(), fallback: "" }),
  count: value({ schema: z.number().int(), fallback: 0 }),
  user: value({ schema: UserSchema }),
  token: value({ schema: z.string(), expires: { in: 60 * 60 * 1000 } }),
};

export const JournalSchema = {
  entries: value({ schema: z.array(z.string()), fallback: [] }),
};

export const storages = {
  default: { adapters: [memory()], schema: Schema },
  secure: {
    adapters: [memory()],
    schema: { token: value({ schema: z.string() }) },
  },
};

export const silo = new Silo({ storages });
