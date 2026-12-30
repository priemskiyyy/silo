import { defineConfig } from "vitest/config";

// Apart from the others, because `pnpm test:servers` has to start Redis first.
export default defineConfig({
  test: { name: "servers", include: ["tests/servers/**/*.test.ts"] },
});
