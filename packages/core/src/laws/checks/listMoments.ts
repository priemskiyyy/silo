import type { Frame } from "src/laws/types/Frame";
import type { History } from "src/laws/types/History";
import type { Step } from "src/laws/types/Step";

const isWrite = (call: string | undefined) =>
  call?.startsWith("write") ?? false;

type Moment = { step: Step; before: Frame; after: Frame };

const MOMENTS: Record<string, (moment: Moment) => boolean> = {
  "a write waits behind another": ({ step, before }) =>
    step.kind === "set" && before.open.some(isWrite),
  "an older write fails": ({ step, before, after }) =>
    step.kind === "fail" &&
    isWrite(before.open[step.at % Math.max(before.open.length, 1)]) &&
    after.status === "ready",
  "the latest write fails": ({ before, after }) =>
    after.status.startsWith("write") && !before.status.startsWith("write"),
  "an outside change comes while a write is open": ({ step, before }) =>
    step.kind === "outside" && before.open.some(isWrite),
  "an outside change comes before the first read answers": ({
    step,
    before,
    after,
  }) =>
    step.kind === "outside" &&
    before.status === "hydrating" &&
    after.status === "ready",
  "a value has just expired": ({ step }) =>
    step.kind === "outside" &&
    step.stored !== null &&
    "expiresIn" in step.stored &&
    step.stored.expiresIn === 0,
  "a reload waits for a write": ({ step, before }) =>
    step.kind === "reload" && before.open.some(isWrite),
  "it ends with a write open": ({ step, before }) =>
    step.kind === "dispose" && before.open.some(isWrite),
  "a read fails after the first one": ({ after }) =>
    after.status.startsWith("read "),
};

export const STATES = Object.keys(MOMENTS);

/** Which of the `STATES` a history entered. */
export const listMoments = ({ steps }: History, frames: Frame[]) =>
  Object.entries(MOMENTS).flatMap(([name, isEntered]) => {
    const isReached = steps.some((step, at) => {
      const before = frames[at];
      const after = frames[at + 1];

      if (before === undefined || after === undefined) {
        return false;
      }

      return isEntered({ step, before, after });
    });

    return isReached ? [name] : [];
  });
