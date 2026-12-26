import fc from "fast-check";
import {
  DEADLINES,
  UNDECODABLE,
  UNENCODABLE,
} from "src/laws/histories/vocabulary";
import type { History } from "src/laws/types/History";
import type { Step, Stored } from "src/laws/types/Step";

// Built from records over primitives, because only those can be taken back and made shorter.
const kinds = <const TKind extends string>(...names: TKind[]) =>
  fc.constantFrom(...names);

const storedArbitrary: fc.Arbitrary<Stored> = fc.oneof(
  fc.constant(null),
  fc.record({ value: kinds("a", "x", UNDECODABLE) }),
  fc.record({
    value: kinds("a", "x", UNDECODABLE),
    expiresIn: fc.constantFrom(5, ...DEADLINES),
  }),
);

const at = fc.nat(4);

const stepArbitrary: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      kind: kinds("set"),
      value: kinds("a", "b", "c", UNENCODABLE),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: kinds("remove", "reload", "flush", "hydrated"),
    }),
  },
  { weight: 5, arbitrary: fc.record({ kind: kinds("answer"), at }) },
  { weight: 2, arbitrary: fc.record({ kind: kinds("fail"), at }) },
  {
    weight: 2,
    arbitrary: fc.record({ kind: kinds("outside"), stored: storedArbitrary }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: kinds("everything"),
      stored: storedArbitrary,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: kinds("unreadable", "dispose") }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: kinds("wait"),
      milliseconds: fc.constantFrom(1, 9),
    }),
  },
);

const STEPS = 16;

export const storyArbitrary: fc.Arbitrary<History> = fc.record({
  mode: kinds("async", "async", "sync"),
  stored: storedArbitrary,
  steps: fc.array(stepArbitrary, { maxLength: STEPS }),
});
