import { describe, expect, it } from "vitest";
import { responsiveClasses } from "./responsive-value-classes.js";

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
