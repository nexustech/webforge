import { describe, expect, it, vi } from "vitest";
import { type Clock, watchClock } from "./watched-clock.js";

// `Date` and `Intl` are watched in `view-page.test.ts`, with a page's own; Node has no `Temporal`.

describe("the watch on Temporal (#3137)", () => {
  it("hears of each question for the present, and not of where the computer is", () => {
    const Now = {
      instant: () => "now",
      plainDateISO: (zone: string) => `today in ${zone}`,
      timeZoneId: () => "Europe/London",
    };
    const asked = vi.fn();
    const scope: Clock = {
      Date: class extends Date {} as DateConstructor,
      Intl: { ...Intl, DateTimeFormat: class {} as unknown as typeof Intl.DateTimeFormat },
      Temporal: { Now },
    };
    watchClock(scope, asked);

    expect(Now.timeZoneId()).toBe("Europe/London");
    expect(asked).not.toHaveBeenCalled();
    expect(Now.instant()).toBe("now");
    expect(asked).toHaveBeenCalledTimes(1);
    expect(Now.plainDateISO("UTC")).toBe("today in UTC");
    expect(asked).toHaveBeenCalledTimes(2);
  });
});
