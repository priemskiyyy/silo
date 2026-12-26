import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { performance } from "node:perf_hooks";
import { workspace } from "./packages.mjs";

// None reads what another one writes, so they can run at once. The longest ones start first.
const CHECKS = [
  "lint:typescript",
  "build:examples",
  "lint:docs",
  "test:any",
  "lint:eslint",
  "lint:prettier",
  "verify:snippets",
  "test:memory",
  "lint:skills",
  "test:lint",
  "verify:release",
];

const run = (name) =>
  new Promise((resolve) => {
    const start = performance.now();
    const output = [];

    const child = spawn("pnpm", ["--silent", "run", name], {
      cwd: workspace,
    });

    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => output.push(chunk));
    child.on("close", (code) => {
      const seconds = ((performance.now() - start) / 1000).toFixed(1);

      if (code === 0) {
        console.log(`ok     ${name} (${seconds}s)`);
      } else {
        console.log(
          `FAILED ${name} (${seconds}s)\n${Buffer.concat(output).toString().trimEnd()}`,
        );
      }

      resolve(code === 0);
    });
  });

// The packages read each other's build, so without it every other answer would be about an old one.
if (!(await run("build"))) {
  process.exit(1);
}

const waiting = [...CHECKS];
const failed = [];

// Alone, because it takes every core by itself. Beside the others it needs three times as long, and the tests that render a whole application can time out.
if (!(await run("test:unit"))) {
  failed.push("test:unit");
}

const work = async () => {
  for (let name = waiting.shift(); name; name = waiting.shift()) {
    if (!(await run(name))) {
      failed.push(name);
    }
  }
};

await Promise.all(Array.from({ length: availableParallelism() }, work));

const count = CHECKS.length + 2;

if (failed.length > 0) {
  console.error(
    `\n${failed.length} of ${count} checks failed: ${failed.join(", ")}.`,
  );
  process.exit(1);
}

console.log(`\nAll ${count} checks passed.`);
