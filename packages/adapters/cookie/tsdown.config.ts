import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "es2022",
  platform: "neutral",
  dts: true,
  clean: true,
  sourcemap: true,
  // Any other package that gets in would be a mistake, and fails the build.
  deps: { onlyBundle: ["@priemskiyyy/noon"] },
});
