import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { workspace } from "./packages.mjs";

// Canon is a private package, so its rules come from a checkout of the owner: ASSAY_CANON=~/canon pnpm lint:canon

const checkout = process.env.ASSAY_CANON;

if (checkout === undefined) {
  console.error(
    "Set ASSAY_CANON to a built checkout of priemskiyyy/canon, for example ASSAY_CANON=~/canon pnpm lint:canon",
  );
  process.exit(1);
}

const entry = path.join(checkout, "packages/eslint-config/dist/configs.js");

if (!existsSync(entry)) {
  console.error(`${entry} does not exist. Build Canon first: pnpm build`);
  process.exit(1);
}

const { base, formatting, library, node, typeChecked, typescript } =
  await import(pathToFileURL(entry).href);

const sources = ["packages/**/src/**/*.{ts,tsx}"];

const eslint = new ESLint({
  cwd: workspace,
  // Its other fixes can change what a function does or says, so those are made by hand.
  fix: ({ ruleId }) =>
    process.argv.includes("--fix") &&
    ["import-x/order", "@typescript-eslint/array-type"].includes(ruleId),
  overrideConfigFile: true,
  overrideConfig: [
    {
      ignores: [
        "**/dist/**",
        "**/node_modules/**",
        "**/.svelte-kit/**",
        ".artifacts/**",
        "docs/.vitepress/**",
        "scripts/snippets.*.d.ts",
        // Wrong on purpose.
        "**/*.contracts.{ts,tsx}",
      ],
    },
    ...base,
    ...typescript(),
    ...typeChecked({ tsconfigRootDir: workspace, files: sources }),
    ...library({
      files: sources,
      entryPoints: [
        "packages/*/src/index.ts",
        "packages/adapters/*/src/index.ts",
        "packages/core/src/{mock,testing}.ts",
      ],
    }),
    ...node({ files: ["scripts/**/*.mjs", "evals/*.mjs", "*.config.js"] }),
    formatting,
    {
      // The ESLint of the repository owns these comments: AGENTS.md names each of them, and Canon has other rules for the same places.
      linterOptions: { reportUnusedDisableDirectives: "off" },
      rules: { "@eslint-community/eslint-comments/require-description": "off" },
    },
    {
      // They print what they found.
      files: ["scripts/**/*.mjs", "evals/*.mjs"],
      // The scope of the packages is priemskiyyy, and a quantifier inside of it reads worse.
      rules: { "no-console": "off", "regexp/prefer-quantifier": "off" },
    },
    {
      rules: {
        // Silo checks what its types promise: a caller in JavaScript, a platform without the API and a stored value can answer anything. And a union ends in assertUnreachable, where the last member is known already.
        "@typescript-eslint/no-unnecessary-condition": "off",
        // A public type says what it is, and does not lean on the default of another one.
        "@typescript-eslint/no-unnecessary-type-arguments": "off",
        // The public API and an adapter's parts say what they take and return, or the packed types follow the code.
        "canon/no-unnecessary-type-annotations": "off",
        // A method signature is how a parameter stays bivariant. AGENTS.md names the types that need it.
        "@typescript-eslint/method-signature-style": "off",
        // An optional method is read first and called with its object after.
        "@typescript-eslint/unbound-method": "off",
        // The names were there before Canon, and `disposed` or `live` read well without a prefix.
        "@typescript-eslint/naming-convention": "off",
        // An answer that is handed on says so in both directions, inside of a try and outside of it.
        "@typescript-eslint/return-await": "off",
      },
    },
    {
      // A rejection that nobody can act on is observed, so that it is not an unhandled one. Each place says why.
      files: [
        "packages/adapters/indexeddb/src/indexedDb.ts",
        "packages/adapters/simulcast/src/simulcast.ts",
        "packages/core/src/testing/testStorageAdapter.ts",
        "packages/core/src/utils/common/deferred.ts",
        "packages/core/src/utils/internal/migrations/Migrations.ts",
        "packages/core/src/utils/value.ts",
        "packages/devtools/src/hooks/useStoredValue.ts",
        "scripts/verify-memory.mjs",
      ],
      rules: {
        "canon/no-swallowed-errors": "off",
        "canon/no-promise-resolve-call": "off",
      },
    },
    {
      // What an adapter threw is handed on as it is. The application gets it as the cause.
      files: [
        "packages/core/src/utils/internal/adapter/Backend.ts",
        "packages/core/src/utils/internal/values/WriteQueue.ts",
      ],
      rules: { "@typescript-eslint/prefer-promise-reject-errors": "off" },
    },
    {
      // Two overloads, because one reads the type from the schema and the other from the fallback.
      files: ["packages/core/src/utils/value.ts"],
      rules: { "@typescript-eslint/unified-signatures": "off" },
    },
    {
      // Async, so that what throws at once becomes a rejection too.
      files: [
        "packages/core/src/mock/createMockAdapter.ts",
        "packages/core/src/utils/internal/migrations/MigrationStore.ts",
      ],
      rules: { "@typescript-eslint/require-await": "off" },
    },
    {
      // Both sides of its `then` are handled, and `void` is not allowed here.
      files: ["packages/adapters/tauri-store/src/tauriStore.ts"],
      rules: { "@typescript-eslint/no-floating-promises": "off" },
    },
    {
      // The one cast that AGENTS.md allows.
      files: ["packages/core/src/utils/internal/adapter/AcquiredStorages.ts"],
      rules: { "@typescript-eslint/no-unsafe-type-assertion": "off" },
    },
    {
      // Two guards, one for each reason, read better than a chain that compares undefined.
      files: ["packages/core/src/utils/internal/Keyspace.ts"],
      rules: { "@typescript-eslint/prefer-optional-chain": "off" },
    },
    {
      // `svelte` and `svelte/reactivity` are two modules, and the types of both are in one file.
      files: ["packages/svelte/src/**/*.ts"],
      rules: { "import-x/no-duplicates": "off" },
    },
    {
      // Declaration merging needs an interface.
      files: ["packages/*/src/types/Register.ts"],
      rules: { "canon/no-interfaces": "off" },
    },
    {
      // A callback of the application may be async. The store observes its rejection.
      files: ["packages/*/src/**/internal/useObservableValue*.ts"],
      rules: { "@typescript-eslint/no-misused-promises": "off" },
    },
    {
      // It says itself why it speaks: a development warning about a blocked upgrade.
      files: ["packages/adapters/indexeddb/src/indexedDb.ts"],
      rules: { "no-console": "off" },
    },
    {
      // Only an explicit false says that cookies are off. A platform without the property may have them.
      files: ["packages/adapters/cookie/src/cookie.ts"],
      rules: {
        "@typescript-eslint/no-unnecessary-boolean-literal-compare": "off",
      },
    },
    {
      // The pattern is SQL's rule for a name, written as SQL's documentation writes it.
      files: ["packages/adapters/sqlite/src/sqlite.ts"],
      rules: { "regexp/prefer-w": "off", "regexp/use-ignore-case": "off" },
    },
    {
      // Private helpers of the inspector, with one caller each. What is no object there has a text.
      files: ["packages/devtools/src/**/*.{ts,tsx}"],
      rules: {
        "canon/no-boolean-parameters": "off",
        "@typescript-eslint/no-base-to-string": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
      },
    },
    {
      // Setting it to null is the point: the collector takes what nothing holds.
      files: ["scripts/benchmark-memory.mjs"],
      rules: { "no-useless-assignment": "off" },
    },
    {
      // A state with three answers, in one place each.
      files: ["examples/**/*.tsx", "scripts/verify-docs.mjs"],
      rules: { "no-nested-ternary": "off" },
    },
    {
      files: [
        "**/*.test.{ts,tsx}",
        "**/*.fixture.ts",
        "packages/core/src/testing/testStorageAdapter.ts",
        "tests/browser/apps/web/main.ts",
      ],
      rules: {
        // An untyped value comes from JSON.parse, because casts are not allowed.
        "@typescript-eslint/no-unsafe-argument": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
        "@typescript-eslint/no-unsafe-member-access": "off",
        "@typescript-eslint/no-unsafe-return": "off",
        // What answers later is played by what answers at once, and an application may hand over an async callback.
        "@typescript-eslint/require-await": "off",
        "@typescript-eslint/no-misused-promises": "off",
        "@typescript-eslint/no-floating-promises": "off",
        "@typescript-eslint/prefer-promise-reject-errors": "off",
        "@typescript-eslint/restrict-template-expressions": "off",
        "no-promise-executor-return": "off",
        // They sort and empty lists of their own, and swallow what is not under test.
        "canon/no-array-mutation": "off",
        "canon/no-swallowed-errors": "off",
        "canon/no-promise-resolve-call": "off",
        // The wrong input is the test: `__proto__` as a name.
        "no-proto": "off",
        // The fake has the signature and the key pattern of the provider.
        "canon/no-boolean-parameters": "off",
        "regexp/prefer-w": "off",
        "regexp/use-ignore-case": "off",
      },
    },
  ],
});

const results = await eslint.lintFiles(["."]);

await ESLint.outputFixes(results);

const { format } = await eslint.loadFormatter("stylish");
const output = await format(results);

if (output !== "") {
  console.log(output);
}

if (
  results.some(
    ({ errorCount, warningCount }) => errorCount > 0 || warningCount > 0,
  )
) {
  process.exit(1);
}

console.log(`${results.length} files follow Canon.`);
