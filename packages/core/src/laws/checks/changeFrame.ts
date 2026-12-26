import type { Observation } from "@tanstack/oracles";
import { isFrame } from "src/laws/checks/isFrame";
import type { Frame } from "src/laws/types/Frame";

/** A wrong answer for a calibration: replaces the last thing that was seen. */
export const changeFrame = (
  trace: Iterable<Observation, unknown, unknown>,
  change: (frame: Frame) => Partial<Frame>,
) => {
  const observations = [...trace];
  const last = observations.at(-1);

  if (last === undefined || !isFrame(last.value)) {
    return undefined;
  }

  return [
    ...observations.slice(0, -1),
    { ...last, value: { ...last.value, ...change(last.value) } },
  ];
};
