import { cookie } from "src/cookie";

/** A lifetime says its unit, so nobody has to know whether a number means seconds. */
export const verifyMaxAge = () => {
  cookie({ maxAge: "365d" });
  cookie({ maxAge: "1.5h" });

  // @ts-expect-error a number has no unit
  cookie({ maxAge: 31_536_000 });

  // @ts-expect-error a number in quotes has none either
  cookie({ maxAge: "31536000" });

  // @ts-expect-error a year is not always as long
  cookie({ maxAge: "1y" });
};
