import { spawnSync } from "node:child_process";
import path from "node:path";
import { workspace } from "./packages.mjs";

// `SILO_STORIES=5000 pnpm test:tear` plays more stories, and `SILO_SEED=7` the same ones again. Tear needs Bun.
const { SILO_STORIES = "150", SILO_SEED = `${Date.now()}` } = process.env;

console.log(`SILO_STORIES=${SILO_STORIES} SILO_SEED=${SILO_SEED}`);

// Tear finds the models by itself, and fails without one. They import `src/...`, which Bun resolves through the tsconfig of the package it runs in.
const { status } = spawnSync(
  path.join(workspace, "node_modules/.bin/tear"),
  ["test", "--runs", SILO_STORIES, "--seed", SILO_SEED],
  { cwd: path.join(workspace, "packages/core"), stdio: "inherit" },
);

process.exit(status ?? 1);
