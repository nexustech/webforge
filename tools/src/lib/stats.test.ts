import { describe, expect, it } from "vitest";
import { spread } from "./stats.js";

describe("spread", () => {
  it("gives the count, median, 75th and 90th percentiles and largest", () => {
    expect(spread([5, 1, 3, 2, 4, 6, 7, 8, 9, 10])).toEqual({
      count: 10,
      median: 5.5,
      p75: 8,
      p90: 10,
      max: 10,
    });
    expect(spread([3, 1, 2])).toEqual({ count: 3, median: 2, p75: 3, p90: 3, max: 3 });
  });

  it("gives zeros for nothing", () => {
    expect(spread([])).toEqual({ count: 0, median: 0, p75: 0, p90: 0, max: 0 });
  });
});
