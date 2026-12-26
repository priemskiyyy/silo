import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { mutants } from "./mutants.mjs";
import { workspace } from "./packages.mjs";

// `pnpm test:mutation browser` runs only the mistakes that say so, or that are in a file with that name.
const [, , wanted = ""] = process.argv;

// Runs that share the machine are slow, so one that is not over by then proves nothing yet. It runs again, alone.
const PATIENCE = 90_000;
const PATIENCE_ALONE = 300_000;

for (const { file, find, describes } of mutants) {
  const places =
    readFileSync(path.join(workspace, file), "utf8").split(find).length - 1;

  if (places !== 1) {
    console.error(
      `"${describes}" fits ${places} places in ${file}. It has to fit one:\n${find}`,
    );
    process.exit(1);
  }
}

// Vitest writes its report into one file for all runs unless it is told otherwise.
const reports = mkdtempSync(path.join(tmpdir(), "silo-mutants-"));

const running = new Set();

// Each run is a process group of its own, so one that hangs would outlive this script.
process.on("exit", () => {
  for (const pid of running) {
    process.kill(-pid, "SIGKILL");
  }

  rmSync(reports, { recursive: true, force: true });
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(1));
}

const readFailures = (report) => {
  try {
    return JSON.parse(readFileSync(report, "utf8")).testResults.flatMap(
      ({ assertionResults }) =>
        assertionResults
          .filter(({ status }) => status === "failed")
          .map(({ fullName, failureMessages }) => ({
            name: fullName,
            message: failureMessages.join("\n").split("\n")[0],
          })),
    );
  } catch {
    return null;
  }
};

// These render on a server too, in a project of their own.
const RENDERED = ["vue", "solid", "svelte"];

// A mistake runs the tests of the package it is in.
const getProject = (file) => {
  const [, group, adapter] = file.split("/");

  if (group === "adapters") {
    return adapter;
  }

  return RENDERED.includes(group) ? `${group}*` : group;
};

const run = (project, number, patience = PATIENCE) =>
  new Promise((resolve) => {
    const report = path.join(
      reports,
      `${project.replace(/\W/g, "")}-${number}.json`,
    );

    const child = spawn(
      "node_modules/.bin/vitest",
      [
        "run",
        "--config",
        "scripts/mutate.config.mjs",
        "--project",
        project,
        "--reporter",
        "json",
        "--outputFile",
        report,
        // What a random story notices today, it can miss tomorrow. A mistake counts only when a fixed test sees it.
        "--exclude",
        "**/*.oracle.property.test.ts",
        "--maxWorkers",
        "1",
        "--no-isolate",
      ],
      {
        cwd: workspace,
        env: { ...process.env, SILO_MUTANT: number },
        stdio: "ignore",
        detached: true,
      },
    );

    running.add(child.pid);

    let hangs = false;

    const timer = setTimeout(() => {
      hangs = true;
      process.kill(-child.pid, "SIGKILL");
    }, patience);

    child.on("close", (code) => {
      clearTimeout(timer);
      running.delete(child.pid);
      resolve({ code, hangs, failures: readFailures(report) });
    });
  });

const waiting = [...mutants.entries()].filter(([, { file, describes }]) =>
  `${file}: ${describes}`.includes(wanted),
);

const count = waiting.length;

const projects = [...new Set(waiting.map(([, { file }]) => getProject(file)))];

const baselines = new Array(projects.length);
const untested = [...projects.entries()];

// All of them at once would be so slow that a test runs out of time.
const testNext = async () => {
  for (let next = untested.shift(); next; next = untested.shift()) {
    const [index, project] = next;

    baselines[index] = await run(project, undefined, PATIENCE_ALONE);
  }
};

await Promise.all(Array.from({ length: availableParallelism() }, testNext));

const red = projects.filter((_, index) => {
  const { code, failures } = baselines[index];

  return code !== 0 || failures === null || failures.length > 0;
});

if (red.length > 0) {
  console.error(
    `These tests are red before any mistake is planted: ${red.join(", ")}. A mutation run against them proves nothing. Without \`pnpm build\` the bindings are always red.`,
  );

  for (const { failures } of baselines) {
    for (const { name, message } of failures ?? []) {
      console.error(`\n  ${name}\n    ${message}`);
    }
  }

  process.exit(1);
}

console.log(`Baseline green. Planting ${count} mistakes.\n`);

const survivors = [];
const unfinished = [];

const judge = (describes, failures) => {
  // A run also fails when the mistake does not compile, and then no test has noticed it.
  if (failures !== null && failures.length > 0) {
    console.log(`caught   ${describes} (${failures.length} tests went red)`);
    return;
  }

  survivors.push(describes);
  console.log(`SURVIVED ${describes}`);
};

const work = async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [number, { file, describes }] = next;
    const { hangs, failures } = await run(getProject(file), `${number}`);

    if (hangs) {
      unfinished.push(next);
      continue;
    }

    judge(describes, failures);
  }
};

await Promise.all(Array.from({ length: availableParallelism() }, work));

for (const [number, { file, describes }] of unfinished) {
  const { hangs, failures } = await run(
    getProject(file),
    `${number}`,
    PATIENCE_ALONE,
  );

  if (hangs) {
    console.log(`caught   ${describes} (the tests hang, also alone)`);
    continue;
  }

  judge(describes, failures);
}

console.log(`\n${count - survivors.length} of ${count} mutants caught.`);

if (survivors.length > 0) {
  console.error(
    `\nSurvivors, each a missing test or dead code:\n  ${survivors.join("\n  ")}`,
  );
  process.exit(1);
}
