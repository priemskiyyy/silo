import type { StorageAdapterConformanceOptions } from "src/testing/testStorageAdapter";
import type { StorageAdapter } from "src/types/StorageAdapter";
import { expect, vi } from "vitest";

type Registered = { name: string; run: () => unknown };

/**
 * Runs the conformance suite over an adapter and answers what it complains
 * about, instead of failing: the message of each assertion that broke.
 */
export const collectComplaints = async <TAdapter extends StorageAdapter>(
  options: StorageAdapterConformanceOptions<TAdapter>,
) => {
  const registered: Registered[] = [];

  const block = (_name: string, register: () => void) => {
    register();
  };

  const collect = (name: string, run: () => unknown) => {
    registered.push({ name, run });
  };

  vi.resetModules();
  vi.doMock("vitest", () => ({
    expect,
    vi,
    describe: Object.assign(block, {
      runIf: (isChosen: boolean) => (name: string, register: () => void) => {
        if (isChosen) {
          block(name, register);
        }
      },
    }),
    test: Object.assign(collect, {
      each:
        (cases: [string, unknown][]) =>
        (name: string, run: (label: string, value: unknown) => unknown) => {
          for (const [label, value] of cases) {
            collect(name.replace("%s", label), () => run(label, value));
          }
        },
    }),
  }));

  try {
    const { testStorageAdapter } =
      await import("src/testing/testStorageAdapter");

    testStorageAdapter(options);
  } finally {
    vi.doUnmock("vitest");
    vi.resetModules();
  }

  const complaints: string[] = [];

  for (const { name, run } of registered) {
    try {
      await run();
    } catch (cause) {
      complaints.push(
        `${name}: ${cause instanceof Error ? cause.message : "no error"}`,
      );
    }
  }

  return { complaints, count: registered.length };
};
