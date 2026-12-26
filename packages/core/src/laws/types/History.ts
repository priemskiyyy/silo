import type { Step, Stored } from "src/laws/types/Step";

export type History = {
  mode: "sync" | "async";
  stored: Stored;
  steps: Step[];
};
