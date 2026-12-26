import type { Frame } from "src/laws/types/Frame";

/** The trace of an oracle holds unknown values, and this is how one of ours is told from them. */
export const isFrame = (value: unknown): value is Frame =>
  typeof value === "object" && value !== null && "shown" in value;
