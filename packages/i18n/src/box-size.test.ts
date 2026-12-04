import { describe, expect, it } from "vitest";
import { boxPxName } from "./box-size.js";

describe("boxPxName (C4a, #1830)", () => {
  it("names px Custom in Simple mode, with no px (UI rules §8.3)", () => {
    expect(boxPxName(13, false)).toBe("Custom");
    expect(boxPxName(13, false, "alone")).toBe("Custom");
  });

  it("names the px in Advanced mode, beside the sizes or alone", () => {
    expect(boxPxName(13, true)).toBe("Custom (13 px)");
    expect(boxPxName(0, true, "alone")).toBe("0 px");
  });
});
