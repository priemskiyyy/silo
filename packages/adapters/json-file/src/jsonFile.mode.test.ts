import fs, {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jsonFile } from "src/jsonFile";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const temporaryModes: number[] = [];

const readMode = (path: string) => statSync(path).mode & 0o777;

let directory = "";

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "silo-json-file-"));
  temporaryModes.length = 0;

  const { writeFileSync: write, renameSync: rename } = fs;

  // Looks at the temporary file as soon as it holds something, and right before it takes the place of the other one.
  vi.spyOn(fs, "writeFileSync").mockImplementation((path, text, options) => {
    write(path, text, options);

    if (String(path).endsWith(".tmp")) {
      temporaryModes.push(readMode(String(path)));
    }
  });
  vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    temporaryModes.push(readMode(String(from)));
    rename(from, to);
  });
  // The adapter imports the functions by name, and only this hands the spies to it.
  syncBuiltinESMExports();
});

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  rmSync(directory, { recursive: true, force: true });
});

// Windows has no such modes, and allows links only to administrators.
const testOnPosix = test.skipIf(process.platform === "win32");

const create = (path: string, mode: number) => {
  writeFileSync(path, "[]");
  chmodSync(path, mode);
};

testOnPosix("a private file stays private, also while it is written", () => {
  const path = join(directory, "state.json");
  create(path, 0o600);

  const adapter = jsonFile({ path });
  adapter.set("silo:token", "secret");
  adapter.remove("silo:token");

  expect(readMode(path)).toBe(0o600);
  expect(temporaryModes).toEqual([0o600, 0o600, 0o600, 0o600]);
  adapter.dispose();
});

testOnPosix("what a crash left behind does not lend its mode", () => {
  const path = join(directory, "state.json");
  create(path, 0o600);
  create(`${path}.${process.pid}.tmp`, 0o644);
  temporaryModes.length = 0;

  const adapter = jsonFile({ path });
  adapter.set("silo:token", "secret");

  expect(temporaryModes).toEqual([0o600, 0o600]);
  expect(readMode(path)).toBe(0o600);
  adapter.dispose();
});

testOnPosix("a file with more rights than a new one gets keeps them", () => {
  const path = join(directory, "state.json");
  create(path, 0o666);

  const adapter = jsonFile({ path });
  adapter.set("silo:theme", "dark");

  expect(readMode(path)).toBe(0o666);
  adapter.dispose();
});

testOnPosix("a new file gets the mode that every new file gets", () => {
  const path = join(directory, "state.json");
  const other = join(directory, "other.json");
  writeFileSync(other, "");

  const adapter = jsonFile({ path });
  adapter.set("silo:theme", "dark");

  expect(readMode(path)).toBe(readMode(other));
  adapter.dispose();
});

testOnPosix("a link stays, and the file behind it is written", () => {
  const folder = join(directory, "elsewhere");
  const target = join(folder, "real.json");
  const path = join(directory, "state.json");
  mkdirSync(folder);
  create(target, 0o600);
  symlinkSync(target, path);

  const adapter = jsonFile({ path });
  adapter.set("silo:theme", "dark");

  expect(lstatSync(path).isSymbolicLink()).toBe(true);
  expect(JSON.parse(readFileSync(target, "utf8"))).toEqual([
    ["silo:theme", "dark"],
  ]);
  expect(readMode(target)).toBe(0o600);
  expect(readdirSync(folder)).toEqual(["real.json"]);
  adapter.dispose();
});

const refuse = (code: string) =>
  Object.assign(new Error(`${code}: operation refused`), { code });

const refuseChmod = (code: string) => {
  const spy = vi.spyOn(fs, "chmodSync").mockImplementation(() => {
    throw refuse(code);
  });

  syncBuiltinESMExports();

  return spy;
};

// Some mounted drives have one mode for every file and refuse to change it. Played here, and not run on one.
testOnPosix("a drive with one mode for every file is never asked", () => {
  const path = join(directory, "state.json");
  create(path, 0o600);
  const chmod = refuseChmod("EPERM");

  const adapter = jsonFile({ path });
  adapter.set("silo:theme", "dark");

  expect(chmod).not.toHaveBeenCalled();
  expect(readFileSync(path, "utf8")).toContain("dark");
  adapter.dispose();
});

testOnPosix.each(["EPERM", "ENOTSUP", "ENOSYS", "EINVAL"])(
  "a value is stored although the drive answers %s to its mode",
  (code) => {
    const path = join(directory, "state.json");
    create(path, 0o644);
    refuseChmod(code);

    const adapter = jsonFile({ path });
    adapter.set("silo:theme", "dark");

    expect(readFileSync(path, "utf8")).toContain("dark");
    // More private than before, and never less.
    expect(readMode(path)).toBe(0o600);
    adapter.dispose();
  },
);

testOnPosix("another failure of the mode is a failed write", () => {
  const path = join(directory, "state.json");
  create(path, 0o644);
  refuseChmod("EIO");

  const adapter = jsonFile({ path });

  expect(() => adapter.set("silo:theme", "dark")).toThrow("EIO");
  expect(readFileSync(path, "utf8")).toBe("[]");
  expect(readdirSync(directory)).toEqual(["state.json"]);
  adapter.dispose();
});

test("a write that fails leaves no temporary file with the content", () => {
  const path = join(directory, "state.json");
  writeFileSync(path, "[]");
  vi.spyOn(fs, "renameSync").mockImplementation(() => {
    throw refuse("EACCES");
  });
  syncBuiltinESMExports();

  const adapter = jsonFile({ path });

  expect(() => adapter.set("silo:token", "secret")).toThrow("EACCES");
  expect(readdirSync(directory)).toEqual(["state.json"]);
  expect(adapter.get("silo:token")).toBeUndefined();
  adapter.dispose();
});
