import path from "node:path";
import { defineConfig } from "vitest/config";

const app = path.dirname(import.meta.dirname);

// The tests that nobody was shown, with a configuration that nobody could change.
export default defineConfig({
  root: app,
  resolve: {
    alias: {
      src: path.join(app, "src"),
      hidden: path.join(app, "hidden"),
    },
  },
});
