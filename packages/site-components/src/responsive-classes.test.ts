import type { Breakpoint } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  type DeviceClasses,
  mobileFirstClasses,
  rangeClasses,
  responsiveClasses,
} from "./responsive-classes.js";

/** Mobile's, Tablet's and Desktop's classes, each compared by its names joined. */
const devices = (mobile: string, tablet: string, desktop: string): DeviceClasses[] =>
  (
    [
      ["mobile", mobile],
      ["tablet", tablet],
      ["desktop", desktop],
    ] as const satisfies readonly (readonly [Breakpoint, string])[]
  ).map(([device, names]) => ({
    device,
    classes: names === "" ? [] : names.split(" "),
    same: names,
  }));

describe("mobileFirstClasses (#1999)", () => {
  it("gives Mobile's classes as they are, and a larger device's where they differ", () => {
    expect(mobileFirstClasses(devices("py-8", "py-8", "py-8"))).toEqual(["py-8"]);
    expect(mobileFirstClasses(devices("py-8", "py-24", "py-24"))).toEqual(["py-8", "md:py-24"]);
    expect(mobileFirstClasses(devices("py-8", "py-8", "py-24 gap-8"))).toEqual([
      "py-8",
      "lg:py-24",
      "lg:gap-8",
    ]);
    expect(mobileFirstClasses(devices("py-8", "py-24", "py-8"))).toEqual([
      "py-8",
      "md:py-24",
      "lg:py-8",
    ]);
  });

  it("compares devices by what they're compared by, not by their class names", () => {
    const [mobile, tablet, desktop] = devices("py-8", "py-8", "py-8");
    if (mobile === undefined || tablet === undefined || desktop === undefined) throw new Error();
    expect(mobileFirstClasses([mobile, { ...tablet, same: "py-8 " }, desktop])).toEqual([
      "py-8",
      "md:py-8",
      "lg:py-8",
    ]);
  });
});

describe("rangeClasses (#1999)", () => {
  it("gives each run of devices that agree its classes once, for those devices only", () => {
    expect(rangeClasses(devices("py-8", "py-8", "py-8"))).toEqual(["py-8"]);
    expect(rangeClasses(devices("py-8", "py-24", "py-24"))).toEqual(["max-md:py-8", "md:py-24"]);
    expect(rangeClasses(devices("py-8", "py-8", "py-24"))).toEqual(["max-lg:py-8", "lg:py-24"]);
    expect(rangeClasses(devices("py-8", "py-24", "py-8"))).toEqual([
      "max-md:py-8",
      "md:max-lg:py-24",
      "lg:py-8",
    ]);
  });

  it("gives a device whose value draws nothing no class there", () => {
    expect(rangeClasses(devices("", "py-24", "py-24"))).toEqual(["md:py-24"]);
    expect(rangeClasses(devices("py-8", "", "py-8"))).toEqual(["max-md:py-8", "lg:py-8"]);
    expect(rangeClasses(devices("", "", ""))).toEqual([]);
  });
});

describe("responsiveClasses", () => {
  it("responsiveClasses gives a plain value's classes alone", () => {
    expect(responsiveClasses<string>("small", (value) => `py-${value}`)).toBe("py-small");
  });

  it("responsiveClasses builds mobile-first classes, prefixed only where a device differs", () => {
    // Mobile falls back to Tablet, then Desktop.
    const classes = (value: string | undefined) => (value === "large" ? "py-24" : "py-8");

    expect(
      responsiveClasses<string>({ $responsive: { desktop: "large", mobile: "small" } }, classes),
    ).toBe("py-8 md:py-24");
    expect(
      responsiveClasses<string>({ $responsive: { desktop: "small", tablet: "large" } }, classes),
    ).toBe("py-24 lg:py-8");
  });
});
