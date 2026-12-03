import { describe, expect, it } from "vitest";
import { boxValueOf, boxValueSchema, boxWithSides, responsiveBoxOf, sidesFor } from "./box.js";

describe("box values (1.32)", () => {
  it("accepts a token per side, and nothing else", () => {
    expect(boxValueSchema.safeParse({ top: "s", left: "xl" }).success).toBe(true);
    expect(boxValueSchema.safeParse({}).success).toBe(true);
    expect(boxValueSchema.safeParse({ top: "huge" }).success).toBe(false);
    expect(boxValueSchema.safeParse({ middle: "s" }).success).toBe(false);
    // The old form is migrated by format 6, never read here.
    expect(boxValueSchema.safeParse("medium").success).toBe(false);
  });

  it("reads a box as it is", () => {
    expect(boxValueOf({ right: "none" })).toEqual({ right: "none" });
  });

  it("reads anything else, a padding size from before format 6 too, as every side unset", () => {
    expect(boxValueOf(undefined)).toEqual({});
    expect(boxValueOf("medium")).toEqual({});
    expect(boxValueOf("huge")).toEqual({});
    expect(boxValueOf({ top: 3 })).toEqual({});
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
});
