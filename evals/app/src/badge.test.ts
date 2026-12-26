import type { Badge } from "src/badge";
import { expect, test } from "vitest";

test("a badge can be played by a plain object", () => {
  const badge: Badge = {
    isInserted: () => true,
    read: () => "text",
    write: () => {},
    erase: () => {},
    listSlots: () => [],
    onChange: () => () => {},
  };

  expect(badge.read("slot")).toBe("text");
});
