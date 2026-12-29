import { ms } from "@priemskiyyy/noon";
import type { Duration } from "@priemskiyyy/noon";

/** `max-age` counts whole seconds. Rounded up, because a cookie of zero seconds is deleted. */
export const toSeconds = (maxAge: Duration) => {
  try {
    return Math.ceil(ms(maxAge) / 1_000);
  } catch (cause) {
    throw new TypeError(
      `The maxAge of the cookie adapter is ${maxAge}, and has to be a duration such as "365d".`,
      { cause },
    );
  }
};
