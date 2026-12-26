import {
  chmodSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { createStorageAdapter } from "@priemskiyyy/silo";
import type { JsonFileAdapterOptions } from "src/types/JsonFileAdapterOptions";
import type { JsonFileHandle } from "src/types/JsonFileHandle";

const hasCode = (error: unknown, codes: string[]) =>
  error instanceof Error &&
  "code" in error &&
  typeof error.code === "string" &&
  codes.includes(error.code);

const isMissing = (error: unknown) => hasCode(error, ["ENOENT"]);

const readMode = (path: string) => statSync(path).mode & 0o777;

/** Some mounted drives have one mode for every file, and refuse to change it. */
const giveMode = (path: string, mode: number) => {
  if (readMode(path) === mode) {
    return;
  }

  try {
    chmodSync(path, mode);
  } catch (error) {
    // The file stays private then, which is no reason to lose the value.
    if (!hasCode(error, ["EPERM", "ENOTSUP", "ENOSYS", "EINVAL"])) {
      throw error;
    }
  }
};

const isEntry = (item: unknown): item is [string, unknown] =>
  Array.isArray(item) && item.length === 2 && typeof item[0] === "string";

/** The file that a write replaces, behind a link if there is one, and its permissions. */
const findTarget = (file: string) => {
  try {
    const target = realpathSync(file);

    return { target, mode: readMode(target) };
  } catch (error) {
    if (!isMissing(error)) {
      throw error;
    }

    return { target: file, mode: undefined };
  }
};

const parse = (text: string, path: string): Map<string, unknown> => {
  if (text.trim() === "") {
    return new Map();
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new Error(
      `The json-file adapter cannot read "${path}": it is not valid JSON.`,
      { cause },
    );
  }

  if (!Array.isArray(parsed) || !parsed.every(isEntry)) {
    throw new Error(
      `The json-file adapter cannot read "${path}": expected a JSON array of [key, value] entries.`,
    );
  }

  return new Map(parsed);
};

/**
 * Stores JSON values in one file, loaded lazily and replaced on each write.
 * Use one writer per file; writes are not coordinated across processes.
 *
 * @example
 * ```ts
 * const adapter = jsonFile({ path: "state.json" });
 * ```
 */
export const jsonFile = ({
  path,
  available = () => true,
}: JsonFileAdapterOptions) => {
  const file = resolve(path);
  const native: JsonFileHandle = { path: file };
  let entries: Map<string, unknown> | null = null;

  const load = () => {
    if (entries !== null) {
      return entries;
    }

    let text = "";

    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }

    entries = parse(text, file);
    return entries;
  };

  const save = (current: Map<string, unknown>) => {
    mkdirSync(dirname(file), { recursive: true });
    const { target, mode } = findTarget(file);
    const temporary = `${target}.${process.pid}.tmp`;
    const text = JSON.stringify([...current], null, 2);

    // One that a crash left behind would keep its own permissions.
    rmSync(temporary, { force: true });

    try {
      if (mode === undefined) {
        writeFileSync(temporary, text);
      } else {
        // Private until it is written, so that nobody reads it who may not read the file.
        writeFileSync(temporary, text, { mode: 0o600, flag: "wx" });
        giveMode(temporary, mode);
      }

      renameSync(temporary, target);
    } catch (error) {
      // It holds everything that the file holds.
      rmSync(temporary, { force: true });
      throw error;
    }

    entries = current;
  };

  return createStorageAdapter({
    mode: "sync",
    name: "json-file",
    native,
    get: (key) => structuredClone(load().get(key)),
    set: (key, value) => {
      const current = new Map(load());
      const text = JSON.stringify(value);

      if (text === undefined) {
        current.delete(key);
        save(current);
        return;
      }

      current.set(key, JSON.parse(text));
      save(current);
    },
    remove: (key) => {
      const current = new Map(load());
      current.delete(key);
      save(current);
    },
    keys: () => [...load().keys()],
    available,
    dispose: () => {},
  });
};
