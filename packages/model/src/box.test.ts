import { describe, expect, it } from "vitest";
import {
  boxChoiceOf,
  boxPxOf,
  boxSizeOfChoice,
  boxSizePx,
  boxValueOf,
  boxValueSchema,
  boxWithSides,
  responsiveBoxOf,
  sidesFor,
} from "./box.js";

describe("box values (1.32)", () => {
  it("accepts a token per side, and nothing else", () => {
    expect(boxValueSchema.safeParse({ top: "s", left: "xl" }).success).toBe(true);
    expect(boxValueSchema.safeParse({}).success).toBe(true);
    expect(boxValueSchema.safeParse({ top: "huge" }).success).toBe(false);
    expect(boxValueSchema.safeParse({ middle: "s" }).success).toBe(false);
    // The old form is migrated by format 6, never read here.
    expect(boxValueSchema.safeParse("medium").success).toBe(false);
  });

  it("accepts a side in whole px from 0 to 400, the one value C4 allows (C4a)", () => {
    expect(boxValueSchema.safeParse({ top: 0, bottom: 400, left: "m" }).success).toBe(true);
    for (const px of [401, 1.5, -1, Number.NaN]) {
      expect(boxValueSchema.safeParse({ top: px }).success).toBe(false);
    }
    // A number written as text is a token that isn't one.
    expect(boxValueSchema.safeParse({ top: "13" }).success).toBe(false);
    expect(boxValueOf({ top: 13, bottom: "l" })).toEqual({ top: 13, bottom: "l" });
  });

  it("reads a box as it is", () => {
    expect(boxValueOf({ right: "none" })).toEqual({ right: "none" });
  });

  it("reads anything else, a padding size from before format 6 too, as every side unset", () => {
    expect(boxValueOf(undefined)).toEqual({});
    expect(boxValueOf("medium")).toEqual({});
    expect(boxValueOf("huge")).toEqual({});
    // px past what a side takes (C4a).
    expect(boxValueOf({ top: 401 })).toEqual({});
  });

  it("reads each device's value of a box set per device", () => {
    expect(responsiveBoxOf({ top: "l" })).toEqual({ top: "l" });
    expect(
      responsiveBoxOf({ $responsive: { desktop: { top: "l" }, mobile: { left: "s" } } }),
    ).toEqual({ $responsive: { desktop: { top: "l" }, mobile: { left: "s" } } });
    expect(responsiveBoxOf({ $responsive: { desktop: {}, tablet: "small" } })).toEqual({
      $responsive: { desktop: {}, tablet: {} },
    });
  });
});

describe("sidesFor (1.32, #1830)", () => {
  const all = ["top", "right", "bottom", "left"] as const;

  it("gives the side, it and the side across, or every side the field has", () => {
    expect(sidesFor("side", "top", all)).toEqual(["top"]);
    expect(sidesFor("pair", "right", all)).toEqual(["right", "left"]);
    expect(sidesFor("every", "top", all)).toEqual(all);
    expect(sidesFor("every", "top", ["top", "bottom"])).toEqual(["top", "bottom"]);
  });

  it("gives the side alone for a pair where the field hasn't the side across", () => {
    expect(sidesFor("pair", "top", ["top"])).toEqual(["top"]);
  });
});

describe("boxWithSides (1.32, #1830)", () => {
  it("sets the sides given, keeps the others, and unsets a side for Default", () => {
    const box = { top: "s", bottom: "m", left: "l" } as const;

    expect(boxWithSides(box, ["top", "bottom"], "xl")).toEqual({
      top: "xl",
      bottom: "xl",
      left: "l",
    });
    expect(boxWithSides(box, ["left"], undefined)).toEqual({ top: "s", bottom: "m" });
    expect(boxWithSides({}, ["right"], "none")).toEqual({ right: "none" });
  });

  it("sets px as it sets a size, and a size over px (C4a)", () => {
    expect(boxWithSides({ top: "s" }, ["top", "bottom"], 13)).toEqual({ top: 13, bottom: 13 });
    expect(boxWithSides({ top: 13, left: 0 }, ["top"], "m")).toEqual({ top: "m", left: 0 });
  });
});

describe("boxPxOf (C4a, #1830)", () => {
  it("reads a whole number from 0 to 400, with spaces round it", () => {
    expect(boxPxOf("13")).toBe(13);
    expect(boxPxOf(" 0 ")).toBe(0);
    expect(boxPxOf("400")).toBe(400);
  });

  it("reads nothing else", () => {
    for (const typed of ["", " ", "401", "1.5", "-1", "13px", "1e2", "0x10", "١٣"]) {
      expect(boxPxOf(typed)).toBeUndefined();
    }
  });
});

describe("boxChoiceOf (C4a, #1830)", () => {
  it("shows Default, a size, or Custom for px", () => {
    expect(boxChoiceOf(undefined)).toBe("default");
    expect(boxChoiceOf("m")).toBe("m");
    expect(boxChoiceOf(0)).toBe("custom");
  });

  it("goes back to the size a choice sets: none for Default or Custom", () => {
    expect(boxSizeOfChoice("m")).toBe("m");
    expect(boxSizeOfChoice("default")).toBeUndefined();
    expect(boxSizeOfChoice("custom")).toBeUndefined();
  });

  it("reads the px a side holds, none for a size or nothing", () => {
    expect(boxSizePx(13)).toBe(13);
    expect(boxSizePx(0)).toBe(0);
    expect(boxSizePx("m")).toBeUndefined();
    expect(boxSizePx(undefined)).toBeUndefined();
  });
});
