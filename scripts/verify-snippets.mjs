import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Compiles every `ts` and `tsx` fence in the documentation and the skills
// against the built packages in strict mode, so an example cannot drift from
// the API it shows. `intent maintainer validate` cannot: it compiles a package
// from `src/index.ts` without the package's `src/*` paths, so every export it
// sees is `any`.
//
// A fence marked `no-check`, or preceded by `<!-- snippet: fragment -->`, is
// skipped. Intent types the library as `any`, so it rejects some correct
// examples, such as `any` passed to `never`: those carry `no-check` for Intent
// and `<!-- snippet: check -->` on the line before, which keeps them checked
// here. A fence marked `expect-error` or `expect-error=TS2339,TS2345` must
// fail with those codes.
//
// A fence whose first line is a path comment, such as `// src/silo.ts`, is that
// module for the other fences on its page. A page reads top to bottom, so its
// fences may also use what an earlier fence imported or declared; a skill's
// fences import everything they use.

const workspace = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(workspace, ".artifacts", "snippets");
const ts = createRequire(import.meta.url)("typescript");
const FRAGMENT = "<!-- snippet: fragment -->";
const CHECK = "<!-- snippet: check -->";

const readManifest = (directory) =>
  JSON.parse(
    readFileSync(path.join(workspace, directory, "package.json"), "utf8"),
  );

const listPackages = (group) =>
  readdirSync(path.join(workspace, group))
    .map((directory) => path.join(group, directory))
    .filter((directory) =>
      existsSync(path.join(workspace, directory, "package.json")),
    );

const packages = ["packages", "packages/adapters"].flatMap(listPackages);

const entryName = (packageName, subpath) => {
  if (subpath === ".") {
    return packageName;
  }

  return `${packageName}/${subpath.slice("./".length)}`;
};

// Every published entry, read from each package's own `exports`, so a new
// package is checked without being listed here.
const entries = Object.fromEntries(
  packages.flatMap((directory) => {
    const manifest = readManifest(directory);

    return Object.entries(manifest.exports ?? {}).flatMap(
      ([subpath, target]) => {
        if (typeof target?.types !== "string") {
          return [];
        }

        return [
          [
            entryName(manifest.name, subpath),
            [path.join(workspace, directory, target.types)],
          ],
        ];
      },
    );
  }),
);

// Examples import modules the workspace root does not install: zod from the
// example applications, ioredis and unstorage from their adapters. They
// compile against the versions installed there.
const installedElsewhere = Object.fromEntries(
  [...packages, ...listPackages("examples")].flatMap((directory) => {
    const manifest = readManifest(directory);
    const names = Object.keys({
      ...manifest.dependencies,
      ...manifest.peerDependencies,
      ...manifest.devDependencies,
    });

    return names
      .filter(
        (name) =>
          !(name in entries) &&
          !existsSync(path.join(workspace, "node_modules", name)) &&
          existsSync(path.join(workspace, directory, "node_modules", name)),
      )
      .flatMap((name) => {
        const installed = realpathSync(
          path.join(workspace, directory, "node_modules", name),
        );

        return [
          [name, [installed]],
          [`${name}/*`, [`${installed}/*`]],
        ];
      });
  }),
);

const bindings = Object.keys(entries).filter((name) =>
  /^@priemskiyyy\/silo-(?:react|vue|solid|svelte)$/.test(name),
);

const listMarkdown = (directory) =>
  readdirSync(path.join(workspace, directory), { withFileTypes: true }).flatMap(
    (entry) => {
      const relative = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        return ["node_modules", "dist", ".vitepress"].includes(entry.name)
          ? []
          : listMarkdown(relative);
      }

      return entry.name.endsWith(".md") ? [relative] : [];
    },
  );

// A skill compiles with only the names it imports or declares, and types the
// hooks of the bindings its package can import. A page or README may also use
// the application's own objects, which `snippets.ambient.d.ts` declares.
const sources = [
  ...packages
    .filter((directory) =>
      existsSync(path.join(workspace, directory, "skills")),
    )
    .flatMap((directory) => {
      const visible = bindings.filter(
        (name) =>
          readManifest(directory).name === name ||
          existsSync(path.join(workspace, directory, "node_modules", name)),
      );

      return listMarkdown(path.join(directory, "skills")).map((file) => ({
        file,
        ambient: false,
        bindings: visible,
      }));
    }),
  ...[
    "README.md",
    ...listMarkdown("docs"),
    ...listMarkdown("packages").filter((file) => file.endsWith("README.md")),
  ].map((file) => ({ file, ambient: true, bindings })),
];

const fixture = (name) =>
  readFileSync(path.join(workspace, "scripts", name), "utf8");

const store = fixture("snippets.silo.ts");
const ambientDeclarations = fixture("snippets.ambient.d.ts");
const moduleDeclarations = fixture("snippets.modules.d.ts");

const options = {
  target: ts.ScriptTarget.ES2022,
  lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  moduleDetection: ts.ModuleDetectionKind.Force,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  verbatimModuleSyntax: true,
  skipLibCheck: true,
  noEmit: true,
  types: ["node", "vite/client"],
};

// Each fence compiles as its own program, because pages declare different
// stores under the same path. Library files parse once.
const host = ts.createCompilerHost(options);
const parsed = new Map();
const parse = host.getSourceFile.bind(host);

host.getSourceFile = (fileName, ...rest) => {
  if (fileName.startsWith(output)) {
    return parse(fileName, ...rest);
  }

  if (!parsed.has(fileName)) {
    parsed.set(fileName, parse(fileName, ...rest));
  }

  return parsed.get(fileName);
};

const fencePattern = /^```(tsx?)([^\n]*)\n([\s\S]*?)^```$/gm;
const headerPattern = /^\/\/ ([\w/.-]+\.tsx?)\n/;
const titlePattern = /\[([\w/.-]+\.tsx?)\]/;
const augmentationPattern =
  /declare module "([^"]+)" \{\s*interface Register\b/g;

const bindingNames = (name) => {
  if (ts.isIdentifier(name)) {
    return [name.text];
  }

  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : bindingNames(element.name),
  );
};

// A later fence may declare one of an import's names itself, so each name is
// carried on its own.
const importsOf = (statement) => {
  const clause = statement.importClause;

  if (clause === undefined) {
    return [];
  }

  const type = clause.isTypeOnly ? "type " : "";
  const named = clause.namedBindings;
  const renders = [
    ...(clause.name === undefined
      ? []
      : [[clause.name.text, `import ${type}${clause.name.text} from`]]),
    ...(named !== undefined && ts.isNamespaceImport(named)
      ? [[named.name.text, `import ${type}* as ${named.name.text} from`]]
      : []),
    ...(named !== undefined && ts.isNamedImports(named)
      ? named.elements.map((element) => [
          element.name.text,
          `import ${type || (element.isTypeOnly ? "type " : "")}{ ${element.propertyName?.text ?? element.name.text} as ${element.name.text} } from`,
        ])
      : []),
  ];

  return renders.map(([name, prefix]) => ({
    names: [name],
    kind: "import",
    prefix,
    from: statement.moduleSpecifier.text,
  }));
};

const bindingsOf = (statement, text) => {
  if (ts.isImportDeclaration(statement)) {
    return importsOf(statement);
  }

  const names = ts.isVariableStatement(statement)
    ? statement.declarationList.declarations.flatMap((declaration) =>
        bindingNames(declaration.name),
      )
    : [statement.name].flatMap((name) =>
        name !== undefined && ts.isIdentifier(name) ? [name.text] : [],
      );

  return names.length === 0 ? [] : [{ names, kind: "declaration", text }];
};

const write = (file, content) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};

const failures = [];
let compiled = 0;
let skipped = 0;
let expected = 0;
let previous;

rmSync(output, { recursive: true, force: true });

for (const source of sources) {
  const content = readFileSync(path.join(workspace, source.file), "utf8");
  const fences = [...content.matchAll(fencePattern)].map((match) => {
    const [, extension, info, code] = match;
    const before = content.slice(0, match.index).trimEnd();
    const properties = info.trim().split(/\s+/);
    const parsedFence = ts.createSourceFile(
      `fence.${extension}`,
      code,
      ts.ScriptTarget.Latest,
      false,
      extension === "tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    return {
      extension,
      code,
      properties,
      line: content.slice(0, match.index).split("\n").length + 1,
      ownPath: headerPattern.exec(code)?.[1] ?? titlePattern.exec(info)?.[1],
      skipped:
        before.endsWith(FRAGMENT) ||
        (properties.includes("no-check") && !before.endsWith(CHECK)),
      bindings: parsedFence.statements.flatMap((statement) =>
        bindingsOf(
          statement,
          code.slice(statement.getStart(parsedFence), statement.end),
        ),
      ),
    };
  });

  // Each name the page has brought into scope so far, mapped to the import or
  // declaration that last brought it in.
  const scope = new Map();

  for (const [index, current] of fences.entries()) {
    const { extension, code, properties, line, ownPath } = current;

    if (current.skipped) {
      skipped += 1;
      continue;
    }

    const directory = path.join(
      output,
      `${source.file.replace(/[^a-z0-9]+/gi, "_")}__L${line}`,
    );
    const fenceFile = ownPath ?? `fence.${extension}`;
    const fence = path.join(directory, fenceFile);

    // A module another fence on the page declares, the nearest one above
    // first, so a setup may import a helper the page shows after it.
    const modules = [
      ...new Map(
        [...fences.slice(index + 1).reverse(), ...fences.slice(0, index)]
          .filter((other) => !other.skipped && other.ownPath !== undefined)
          .filter((other) => other.ownPath !== ownPath)
          .map((other) => [other.ownPath, other.code]),
      ),
    ];

    // A binding the page registers itself is not registered again.
    const registered = new Set(
      [code, ...modules.map(([, text]) => text)].flatMap((text) =>
        [...text.matchAll(augmentationPattern)].map((found) => found[1]),
      ),
    );
    const register = source.bindings
      .filter((name) => !registered.has(name))
      .map(
        (name) =>
          `declare module "${name}" {\n  interface Register {\n    silo: typeof silo;\n  }\n}\n`,
      )
      .join("\n");

    const roots = new Map([
      ["application/silo.ts", source.ambient ? store : `${store}\n${register}`],
      // Module augmentation applies only once the augmented module is loaded.
      [
        "application/bindings.ts",
        `${source.bindings.map((name) => `import type {} from "${name}";\n`).join("")}export {};\n`,
      ],
      ["application/modules.d.ts", moduleDeclarations],
      ...(source.ambient
        ? [
            ["application/ambient.d.ts", ambientDeclarations],
            ["silo.ts", `export * from "./application/silo";\n`],
            ["storage.ts", `export * from "./application/silo";\n`],
          ]
        : []),
      ["src/silo.ts", `export * from "../application/silo";\n`],
      ...modules,
    ]);

    roots.delete(ownPath);

    for (const [file, text] of roots) {
      write(path.join(directory, file), text);
    }

    const own = new Set(current.bindings.flatMap((binding) => binding.names));
    const carried = [...new Set(scope.values())].filter(
      (binding) =>
        binding.names.every(
          (name) => scope.get(name) === binding && !own.has(name),
        ) &&
        // JSX does not parse in a `ts` fence.
        (binding.kind === "import" ||
          extension === "tsx" ||
          binding.extension === "ts"),
    );
    const declarations = carried
      .filter((binding) => binding.kind === "declaration")
      .map((binding) => `${binding.text}\n`)
      .join("");
    // Imports are hoisted, so they go after the fence.
    const imports = carried
      .filter((binding) => binding.kind === "import")
      .map((binding) => {
        if (!binding.from.startsWith(".")) {
          return `${binding.prefix} "${binding.from}";\n`;
        }

        const target = path.relative(
          path.dirname(fenceFile),
          path.join(path.dirname(binding.origin), binding.from),
        );

        return `${binding.prefix} "${target.startsWith(".") ? target : `./${target}`}";\n`;
      })
      .join("");
    const offset = declarations.split("\n").length - 1;

    // The hooks are typed by the store the fence reads. A fence without one,
    // such as a test that builds its store inside, shows them unregistered.
    const readsStore = [
      ...own,
      ...carried.flatMap((binding) => binding.names),
    ].includes("silo");

    write(
      fence,
      `${declarations}${code}${imports}${source.ambient && readsStore ? register : ""}`,
    );

    if (source.ambient) {
      for (const binding of current.bindings) {
        const placed = { ...binding, extension, origin: fenceFile };

        for (const name of binding.names) {
          scope.set(name, placed);
        }
      }
    }

    const solid = /from "(?:solid-js|@priemskiyyy\/silo-solid)"/.test(code);
    const program = ts.createProgram({
      rootNames: [
        fence,
        ...[...roots.keys()].map((file) => path.join(directory, file)),
      ],
      options: {
        ...options,
        ...(solid
          ? { jsx: ts.JsxEmit.Preserve, jsxImportSource: "solid-js" }
          : {}),
        baseUrl: directory,
        paths: { ...installedElsewhere, ...entries, "src/*": ["src/*"] },
      },
      host,
      oldProgram: previous,
    });

    previous = program;
    compiled += 1;

    const fenceLines = code.split("\n").length - 1;
    const located = [
      ...program.getSyntacticDiagnostics(),
      ...program.getSemanticDiagnostics(),
      ...program.getGlobalDiagnostics(),
    ].flatMap((diagnostic) => {
      const message = `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`;

      if (diagnostic.file === undefined) {
        return [{ code: diagnostic.code, text: `${source.file} ${message}` }];
      }

      const file = diagnostic.file.fileName;

      // Code carried from other fences reports its errors where it is shown.
      if (file !== fence) {
        return file.startsWith(path.join(directory, "application"))
          ? [{ code: diagnostic.code, text: `${file} ${message}` }]
          : [];
      }

      const position = diagnostic.file.getLineAndCharacterOfPosition(
        diagnostic.start ?? 0,
      ).line;

      if (position < offset || position >= offset + fenceLines) {
        return [];
      }

      return [
        {
          code: diagnostic.code,
          text: `${source.file}:${line + position - offset} ${message}`,
        },
      ];
    });

    const expectation = properties
      .map((property) =>
        /^expect-error(?:="?(TS\d+(?:,TS\d+)*)"?)?$/.exec(property),
      )
      .find((result) => result !== null);

    if (expectation === undefined) {
      failures.push(...located.map((diagnostic) => diagnostic.text));
      continue;
    }

    const codes = expectation[1]?.split(",") ?? [];
    const reported = new Set(
      located.map((diagnostic) => `TS${diagnostic.code}`),
    );

    expected += 1;

    if (reported.size === 0) {
      failures.push(
        `${source.file}:${line - 1} expected ${codes.join(", ") || "an error"}, but the example compiles`,
      );
      continue;
    }

    const missing = codes.filter((wanted) => !reported.has(wanted));

    if (missing.length > 0) {
      failures.push(
        `${source.file}:${line - 1} expected ${missing.join(", ")}, but the example reported ${[...reported].join(", ")}`,
      );
    }
  }
}

rmSync(output, { recursive: true, force: true });

if (failures.length > 0) {
  process.stderr.write(`${[...new Set(failures)].join("\n")}\n`);
  process.stderr.write(
    `\nSome of the ${compiled} snippets do not compile as marked.\n`,
  );
  process.exit(1);
}

process.stdout.write(
  `${compiled} snippets compile across ${sources.length} files, ${expected} of them with their expected errors. ${skipped} skipped.\n`,
);
