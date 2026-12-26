import assert from "node:assert/strict";
import { ESLint } from "eslint";

// A rule that never fires looks the same as code that follows it. This writes one wrong line for each rule.
const eslint = new ESLint();

const CORE = "packages/core/src/utils/lint-probe.ts";
const ADAPTER = "packages/adapters/redis/src/lint-probe.ts";
const REACT = "packages/react/src/hooks/lint-probe.ts";
const SVELTE = "packages/svelte/src/lint-probe.ts";
const TEST = "packages/core/src/utils/lint-probe.test.ts";
const EXAMPLE = "examples/react-web/src/lint-probe.ts";

const CASTS = "@typescript-eslint/consistent-type-assertions";

const syntax = [
  ["const value = 1 as number;", CASTS],
  ["const value = <number>1;", CASTS],
  ["const value: string | null = null; value!;", "no-restricted-syntax"],
  ["enum State { Ready }", "no-restricted-syntax"],
  ["switch (1) { default: break; }", "no-restricted-syntax"],
  ["void Promise.resolve();", "no-restricted-syntax"],
  ["let value; value ??= 1;", "no-restricted-syntax"],
  ["let value = 0; value ||= 1;", "no-restricted-syntax"],
  ["let value = 0; value &&= 1;", "no-restricted-syntax"],
  ['export * from "src/value";', "no-restricted-syntax"],
  [
    "interface Value { key: string }",
    "@typescript-eslint/consistent-type-definitions",
  ],
  ["const value: any = 1;", "@typescript-eslint/no-explicit-any"],
  [
    'import { Value } from "src/value";\n\ntype Copy = Value;',
    "@typescript-eslint/consistent-type-imports",
  ],
  ["if (true) console.log(1);", "curly"],
  [
    "function value(flag) { if (flag) { return 1; } else { return 2; } }",
    "no-else-return",
  ],
];

const imports = [
  'import { value } from "./value";',
  'import type { Value } from "../types";',
  'const value = import("./value");',
  'type Value = import("../value").Value;',
  'export { value } from "./value";',
];

const probes = [
  ...[CORE, ADAPTER, REACT, TEST, EXAMPLE].flatMap((file) => [
    ...syntax.map(([code, rule]) => [code, rule, file]),
    ...imports.map((code) => [code, "no-restricted-syntax", file]),
  ]),
  // The Svelte binding may import by relative path, and nothing more.
  ...syntax.map(([code, rule]) => [code, rule, SVELTE]),
  // Only an entry point hands on what another file exports.
  ...[CORE, ADAPTER, REACT].map((file) => [
    'export { value } from "src/value";',
    "no-restricted-syntax",
    file,
  ]),
  ...[
    REACT,
    EXAMPLE,
    "examples/expo/lint-probe.ts",
    "packages/devtools/src/react.ts",
  ].map((file) => [
    'import { useState } from "react";\n\nexport const useValue = (flag: boolean) => {\n  if (flag) {\n    useState(1);\n  }\n};',
    "react-hooks/rules-of-hooks",
    file,
  ]),
  [
    '<script lang="ts">\n  const value = 1 as number;\n</script>\n\n<p>{value}</p>\n',
    CASTS,
    "packages/svelte/src/context/LintProbe.svelte",
  ],
];

const allowed = [
  ['import { value } from "src/value";\n\nexport const copy = value;', CORE],
  ["export const value = { key: 1 } satisfies Record<string, number>;", CORE],
  ...[
    "packages/core/src/index.ts",
    "packages/core/src/mock.ts",
    "packages/core/src/testing.ts",
    "packages/adapters/redis/src/index.ts",
    "packages/react/src/index.ts",
  ].map((file) => ['export { value } from "src/value";', file]),
  ['import { value } from "./value.js";\n\nexport const copy = value;', SVELTE],
];

// ESLint finds nothing in a file it ignores, and answers with a warning that has no rule.
const getRuleIds = async (code, filePath) => {
  const [result] = await eslint.lintText(code, { filePath });

  return result.messages.map(
    (message) => message.ruleId ?? `no rule: ${message.message}`,
  );
};

for (const [code, rule, filePath] of probes) {
  const ruleIds = await getRuleIds(code, filePath);

  assert(
    ruleIds.includes(rule),
    `Missing lint rejection: ${rule} in ${filePath}: ${code}\nFound: ${ruleIds.join(", ")}`,
  );
}

for (const [code, filePath] of allowed) {
  const ruleIds = await getRuleIds(code, filePath);

  assert.deepEqual(
    ruleIds,
    [],
    `Unexpected lint report ${ruleIds.join(", ")} in ${filePath}: ${code}`,
  );
}

console.log(
  `Verified ${probes.length} rejections and ${allowed.length} allowed forms.`,
);
