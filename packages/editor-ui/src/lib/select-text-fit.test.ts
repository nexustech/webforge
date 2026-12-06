import { describe, expect, it } from "vitest";
import { isSelectTextCut, type SelectTextFit } from "./select-text-fit.js";

describe("a select's text against its room (#1769, #1781)", () => {
  const fit = (
    text: number,
    room: number | null,
    limit = Number.POSITIVE_INFINITY,
  ): SelectTextFit => ({
    text,
    limit,
    room,
  });

  it("is cut only when wider than its room, with a pixel's leeway", () => {
    expect(isSelectTextCut(fit(100, 100))).toBe(false);
    expect(isSelectTextCut(fit(101, 100))).toBe(false);
    expect(isSelectTextCut(fit(102, 100))).toBe(true);
  });

  it("goes by the limit before it's laid out, and by nothing without one", () => {
    expect(isSelectTextCut(fit(200, null, 160))).toBe(true);
    expect(isSelectTextCut(fit(150, null, 160))).toBe(false);
    expect(isSelectTextCut(fit(10_000, null))).toBe(false);
  });

  it("isn't cut while nothing could measure", () => {
    expect(isSelectTextCut(null)).toBe(false);
  });
});
