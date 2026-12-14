# Testing React components over a real store

## Test components against a real store

Use this when a component test should read and write through Silo.

The test reuses the schemas that the store module from the skill's Setup exports:

```tsx
// src/silo.ts
import { Silo, value } from "@priemskiyyy/silo";
import { indexedDb } from "@priemskiyyy/silo-indexeddb";
import { localStorage as localStorageAdapter } from "@priemskiyyy/silo-local-storage";
import { memory } from "@priemskiyyy/silo-memory";
import { z } from "zod";

export const AppSchema = {
  theme: value({ schema: z.enum(["light", "dark"]), fallback: "light" }),
  draft: value({ schema: z.string(), fallback: "" }),
  user: value({ schema: z.object({ id: z.string(), name: z.string() }) }),
};

export const JournalSchema = {
  entries: value({ schema: z.array(z.string()), fallback: [] }),
};

export const silo = new Silo({
  storages: {
    default: { adapters: [localStorageAdapter(), memory()], schema: AppSchema },
    journal: {
      adapters: [indexedDb({ name: "acme" }), memory()],
      schema: JournalSchema,
    },
  },
});

declare module "@priemskiyyy/silo-react" {
  interface Register {
    silo: typeof silo;
  }
}
```

```tsx
import { Silo } from "@priemskiyyy/silo";
import { memory } from "@priemskiyyy/silo-memory";
import { SiloProvider, useValue } from "@priemskiyyy/silo-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { AppSchema, JournalSchema } from "src/silo";

const Theme = () => {
  const [theme, setTheme] = useValue("theme");

  return <button onClick={() => setTheme("dark")}>{theme}</button>;
};

test("the theme toggles and persists", async () => {
  const preferences = memory();
  preferences.native.set("silo:theme", "light");
  const silo = new Silo({
    storages: {
      default: { adapters: [preferences], schema: AppSchema },
      journal: { adapters: [memory()], schema: JournalSchema },
    },
  });

  render(
    <SiloProvider silo={silo}>
      <Theme />
    </SiloProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "light" }));
  await silo.flush();

  expect(screen.getByRole("button").textContent).toBe("dark");
  expect(preferences.native.get("silo:theme")).toBe("dark");

  silo.dispose();
});
```

- Build the test store from the application's exported schemas over `memory()`.
- With `Register` augmented, `SiloProvider` accepts the test store when every candidate list in the application ends in `memory()`.
- The test-silo skill covers the mock adapter for held reads and refused writes.
