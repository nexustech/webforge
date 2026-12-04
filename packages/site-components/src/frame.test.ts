import { describe, expect, it } from "vitest";
import { boxFieldClasses, marginClasses, sectionPadding } from "./frame.js";

describe("boxFieldClasses (#1944)", () => {
  it("gives a padding's classes as a section draws them, with a Header joined and without", () => {
    const value = { top: 13 };

    expect(boxFieldClasses("padding", value)).toEqual([
      ...sectionPadding(value).split(" "),
      ...sectionPadding(value, true).split(" "),
    ]);
    expect(boxFieldClasses("padding", value)).toEqual(
      expect.arrayContaining(["pt-[13px]", "pt-[calc(var(--wf-header-h)+13px)]"]),
    );
  });

  it("gives a margin's classes as an element draws them, and none when it's unset", () => {
    const value = { $responsive: { desktop: {}, mobile: { bottom: 21 } } };

    expect(boxFieldClasses("margin", value)).toEqual(marginClasses(value).trim().split(" "));
    expect(boxFieldClasses("margin", value)).toContain("max-md:mb-[21px]");
    expect(boxFieldClasses("margin", undefined)).toEqual([]);
  });
});
