// The adapters for a server, against a real Redis and Cloudflare's runtime. It needs Docker, which is why it stays out of `pnpm check`.
import { spawnSync } from "node:child_process";
import { workspace } from "./packages.mjs";

const COMPOSE = ["compose", "-f", "tests/servers/compose.yaml"];
const VITEST = ["exec", "vitest", "run", "--config"];

const run = (command, args) =>
  spawnSync(command, args, { cwd: workspace, stdio: "inherit" }).status ?? 1;

// Ctrl+C reaches the child too; this process stays to remove the containers.
process.on("SIGINT", () => {});

let status = 1;

try {
  if (run("docker", [...COMPOSE, "up", "-d", "--wait"]) === 0) {
    status = run("pnpm", [
      ...VITEST,
      "tests/servers/vitest.config.ts",
      ...process.argv.slice(2),
    ]);
  }
} finally {
  run("docker", [...COMPOSE, "down", "-v"]);
}

process.exit(status);
