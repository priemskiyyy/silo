import { differs } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { isFrame } from "src/laws/checks/isFrame";
import type { Frame } from "src/laws/types/Frame";

/** Compares what was seen with what should have been, one law after the other, at the first step where they part. */
export const compareFrames = (
  trace: Iterable<Observation, unknown, unknown>,
  expected: Frame[],
  laws: Record<keyof Frame, string>,
) => {
  const frames = [...trace].flatMap(({ value }) =>
    isFrame(value) ? [value] : [],
  );

  for (const [at, wanted] of expected.entries()) {
    const seen = frames[at];
    const where = `after step ${at}`;

    const verdict =
      differs(where, laws.shown, seen?.shown, wanted.shown) ??
      differs(where, laws.status, seen?.status, wanted.status) ??
      differs(where, laws.told, seen?.told, wanted.told) ??
      differs(where, laws.open, seen?.open, wanted.open) ??
      differs(where, laws.stored, seen?.stored, wanted.stored) ??
      differs(where, laws.promises, seen?.promises, wanted.promises) ??
      differs(where, laws.threw, seen?.threw, wanted.threw);

    if (verdict !== undefined) {
      return verdict;
    }
  }

  return undefined;
};
