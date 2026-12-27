import { isSameRaw } from "src/utils/internal/values/isSameRaw";
import { expect, test } from "vitest";

const circular: Record<string, unknown> = {};
circular.itself = circular;

test.each<[string, unknown, unknown]>([
  ["the same text", "dark", "dark"],
  ["nothing twice", undefined, undefined],
  ["not a number twice", NaN, NaN],
  ["a copy", { list: [1, { deep: true }] }, { list: [1, { deep: true }] }],
  ["keys in another order", { a: 1, b: [2] }, { b: [2], a: 1 }],
  ["a key that is undefined", { a: 1, b: undefined }, { a: 1 }],
  ["a date and its text", { at: new Date(0) }, { at: new Date(0).toJSON() }],
  [
    "an object without a prototype",
    Object.assign(Object.create(null), { a: 1 }),
    { a: 1 },
  ],
  ["one circular value", circular, circular],
])("%s is the same", (_name, left, right) => {
  expect(isSameRaw(left, right)).toBe(true);
  expect(isSameRaw(right, left)).toBe(true);
});

test.each<[string, unknown, unknown]>([
  ["another text", "dark", "light"],
  ["nothing and null", undefined, null],
  ["a number and its text", 1, "1"],
  ["a list and an object", [1], { 0: 1 }],
  ["another order in a list", [1, 2], [2, 1]],
  ["one more key", { a: 1 }, { a: 1, b: 2 }],
  ["another value deep inside", { a: { b: 1 } }, { a: { b: 2 } }],
  ["two maps", new Map([["a", 1]]), new Map([["a", 2]])],
  ["a set and an empty object", { tags: new Set([1]) }, { tags: {} }],
  ["two circular values", circular, { itself: circular }],
  ["big numbers", { id: 1n }, { id: 2n }],
])("%s is not", (_name, left, right) => {
  expect(isSameRaw(left, right)).toBe(false);
  expect(isSameRaw(right, left)).toBe(false);
});
