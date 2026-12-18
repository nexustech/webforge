import { BOX_SIDES } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  BOX_CLASS_SAFELIST,
  boxClasses,
  boxPxRules,
  boxTokenPixels,
  underHeaderPxClasses,
} from "./box-classes.js";

describe("boxClasses", () => {
  const SECTION = { top: 16, right: 4, bottom: 16, left: 4 };

  it("boxClasses gives the default sides, left and right first, in pairs where equal", () => {
    expect(boxClasses(undefined, "padding", SECTION)).toBe("px-4 py-16");
    expect(boxClasses({ top: "s" }, "padding", SECTION)).toBe("px-4 pt-8 pb-16");
    expect(boxClasses({ left: "none", right: "xl", bottom: "l" }, "padding", SECTION)).toBe(
      "pl-0 pr-32 pt-16 pb-24",
    );
    expect(boxClasses({ top: "xl", right: "xl", bottom: "xl", left: "xl" }, "padding")).toBe(
      "px-32 py-32",
    );
  });

  it("boxClasses gives a value that is no box the defaults (format 6 migrates old sizes)", () => {
    expect(boxClasses("large", "padding", SECTION)).toBe("px-4 py-16");
  });

  it("boxClasses gives a margin its own scale, and no class for sides never set", () => {
    expect(boxClasses(undefined, "margin")).toBe("");
    expect(boxClasses({}, "margin")).toBe("");
    expect(boxClasses({ top: "s", bottom: "xl" }, "margin")).toBe("mt-4 mb-24");
    expect(boxClasses({ top: "m", bottom: "m" }, "margin")).toBe("my-8");
    // Not `mb-0`, which would take away the section's space between elements below it.
    expect(boxClasses({ top: "s" }, "margin")).toBe("mt-4");
  });

  it("boxClasses reads only the sides asked for", () => {
    expect(boxClasses({ left: "l", top: "l" }, "margin", {}, ["top", "bottom"])).toBe("mt-16");
    expect(boxClasses({ left: "l" }, "margin", {}, ["top", "bottom"])).toBe("");
  });

  it("boxClasses sets a side per device, for that device only where another leaves it unset", () => {
    // Mobile falls back to Tablet, then Desktop, as a whole box.
    expect(
      boxClasses({ $responsive: { desktop: { top: "l" }, mobile: { top: "s" } } }, "margin", {}, [
        "top",
        "bottom",
      ]),
    ).toBe("max-md:mt-4 md:mt-16");
    expect(boxClasses({ $responsive: { desktop: {}, mobile: { bottom: "m" } } }, "margin")).toBe(
      "max-md:mb-8",
    );
    expect(
      boxClasses({ $responsive: { desktop: { top: "s" }, tablet: { top: "m" } } }, "margin"),
    ).toBe("max-lg:mt-8 lg:mt-4");
    expect(
      boxClasses(
        { $responsive: { desktop: { top: "s" }, tablet: { top: "m" }, mobile: { top: "s" } } },
        "margin",
      ),
    ).toBe("max-md:mt-4 md:max-lg:mt-8 lg:mt-4");
    // Every device sets both sides: mobile first.
    expect(
      boxClasses(
        { $responsive: { desktop: { top: "s", bottom: "s" }, mobile: { top: "m", bottom: "s" } } },
        "margin",
      ),
    ).toBe("mt-8 mb-4 md:my-4");
    expect(
      boxClasses({ $responsive: { desktop: { left: "s" }, tablet: {} } }, "padding", SECTION),
    ).toBe("px-4 lg:pl-8 lg:pr-4 py-16");
  });

  it("boxClasses gives a side in px an arbitrary value, beside sizes, on each device (C4a)", () => {
    expect(boxClasses({ top: 13 }, "padding", SECTION)).toBe("px-4 pt-[13px] pb-16");
    expect(boxClasses({ top: 13, bottom: 13 }, "padding", SECTION)).toBe("px-4 py-[13px]");
    expect(boxClasses({ top: 0, bottom: "s" }, "margin")).toBe("mt-[0px] mb-4");
    // A size and px that come to the same pixels are still two classes: never compared as length.
    expect(boxClasses({ left: 64, right: "m" }, "padding", SECTION)).toBe("pl-[64px] pr-16 py-16");
    expect(
      boxClasses({ $responsive: { desktop: { top: 40 }, mobile: { top: "s" } } }, "margin", {}, [
        "top",
        "bottom",
      ]),
    ).toBe("max-md:mt-4 md:mt-[40px]");
  });

  it("boxClasses adds px to the Header's height for the section a Header is joined to (HH-1)", () => {
    expect(boxClasses({ top: 13 }, "padding", SECTION, BOX_SIDES, true)).toBe(
      "px-4 pt-[calc(var(--wf-header-h)+13px)] pb-16",
    );
    expect(boxClasses({ top: "s" }, "padding", SECTION, BOX_SIDES, true)).toBe(
      "px-4 pt-[calc(var(--wf-header-h)+var(--spacing)*8)] pb-16",
    );
  });
});

describe("underHeaderPxClasses (C4a, #1830)", () => {
  const SECTION = { top: 16, right: 4, bottom: 16, left: 4 };

  it("gives the joined-Header class of every px top, as the section drawn unjoined has it", () => {
    const values = [
      { top: 13 },
      { top: 40, bottom: 40 },
      { $responsive: { desktop: { top: 13 }, mobile: { top: 20, bottom: 20 } } },
      { $responsive: { desktop: { top: "s" }, tablet: { top: 24 } } },
    ];
    for (const value of values) {
      const joined = boxClasses(value, "padding", SECTION, BOX_SIDES, true).split(" ");
      const drawn = boxClasses(value, "padding", SECTION).split(" ");
      const needed = joined.filter((name) => name.includes("px)]"));

      expect(needed.length).toBeGreaterThan(0);
      expect(underHeaderPxClasses(drawn)).toEqual(expect.arrayContaining(needed));
    }
    expect(underHeaderPxClasses(["pt-16", "mt-[13px]", "pb-[13px]", "px-[13px]"])).toEqual([]);
  });
});

describe("spacing for the canvas's handles (1.32)", () => {
  it("boxTokenPixels gives each token's size in CSS pixels", () => {
    expect(boxTokenPixels("padding")).toEqual({ none: 0, s: 32, m: 64, l: 96, xl: 128 });
    expect(boxTokenPixels("margin")).toEqual({ none: 0, s: 16, m: 32, l: 64, xl: 96 });
  });

  it("BOX_CLASS_SAFELIST has every class boxClasses gives, on every device", () => {
    const given = [
      boxClasses(undefined, "padding", { top: 16, right: 4, bottom: 16, left: 4 }),
      boxClasses({ left: "xl", right: "none", top: "s" }, "padding", { right: 4, bottom: 16 }),
      boxClasses({ $responsive: { desktop: { top: "xl" }, tablet: { top: "m" } } }, "margin"),
      boxClasses(
        { $responsive: { desktop: { top: "s" }, tablet: { top: "l" }, mobile: { top: "s" } } },
        "margin",
      ),
      boxClasses({ $responsive: { desktop: { top: "s", bottom: "s" }, mobile: {} } }, "margin"),
    ].flatMap((classes) => classes.split(" "));

    expect(given.filter((name) => !BOX_CLASS_SAFELIST.includes(name))).toEqual([]);
    expect(new Set(BOX_CLASS_SAFELIST).size).toBe(BOX_CLASS_SAFELIST.length);
  });
});

describe("boxPxRules (#1944)", () => {
  const not = (prefix: string, kind: string, side: string, axis: string) =>
    [side, axis]
      .flatMap((letter) => [
        `[class^="${prefix}${kind}${letter}-"]`,
        `[class*=" ${prefix}${kind}${letter}-"]`,
      ])
      .join(", ");
  const NOT_MD_TOP = not("md:", "p", "t", "y");
  const NOT_LG_TOP = not("lg:", "p", "t", "y");

  it("writes a px side's rule for each device, readable, in Tailwind's utilities layer", () => {
    expect(boxPxRules(["pt-[13px]"])).toBe(
      [
        "/* The px sides the canvas's CSS has no rule for yet, until it's compiled again (#1944). */",
        "@layer utilities {",
        "  @media (width < 48rem) {",
        String.raw`    .pt-\[13px\] {`,
        "      padding-top: 13px;",
        "    }",
        "  }",
        "  @media (width >= 48rem) and (width < 64rem) {",
        `    ${String.raw`.pt-\[13px\]`}:not(${NOT_MD_TOP}) {`,
        "      padding-top: 13px;",
        "    }",
        "  }",
        "  @media (width >= 64rem) {",
        `    ${String.raw`.pt-\[13px\]`}:not(${NOT_MD_TOP}, ${NOT_LG_TOP}) {`,
        "      padding-top: 13px;",
        "    }",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("gives way on a larger device to its own class for the side, as a mobile-first chain does", () => {
    const rules = boxPxRules(["md:pt-[13px]"]);
    const selector = String.raw`.md\:pt-\[13px\]`;
    // From Tablet, where `md:` starts, as it is; on Desktop only without a top of its own.
    expect(rules).toContain(`@media (width >= 48rem) and (width < 64rem) {\n    ${selector} {`);
    expect(rules).toContain(`@media (width >= 64rem) {\n    ${selector}:not(${NOT_LG_TOP}) {`);
    expect(rules).not.toContain("(width < 48rem)");
    expect(boxPxRules(["lg:pt-[13px]"])).not.toContain(":not(");
  });

  it("splits a pair into its two sides, each giving way to its own side's classes", () => {
    const rules = boxPxRules(["px-[8px]"]);
    expect(rules.match(/padding-left: 8px;/g)).toHaveLength(3);
    expect(rules.match(/padding-right: 8px;/g)).toHaveLength(3);
    expect(rules).toContain(not("lg:", "p", "l", "x"));
    expect(rules).toContain(not("lg:", "p", "r", "x"));
  });

  it("writes a device range's rule for those devices only, and a margin as a margin", () => {
    const mobile = boxPxRules(["max-md:mt-[21px]"]);
    expect(mobile).toContain(
      `@media (width < 48rem) {\n    ${String.raw`.max-md\:mt-\[21px\]`} {\n      margin-top: 21px;`,
    );
    expect(mobile.match(/@media/g)).toHaveLength(1);
    const tablet = boxPxRules(["md:max-lg:mb-[21px]"]);
    expect(tablet).toContain("@media (width >= 48rem) and (width < 64rem)");
    expect(tablet.match(/@media/g)).toHaveLength(1);
    // Top and bottom, each on Mobile and Tablet.
    expect(boxPxRules(["max-lg:my-[21px]"]).match(/@media/g)).toHaveLength(4);
  });

  it("adds the Header's height to a joined section's px top (HH-1)", () => {
    const rules = boxPxRules(["lg:pt-[calc(var(--wf-header-h)+13px)]"]);
    expect(rules).toContain(String.raw`.lg\:pt-\[calc\(var\(--wf-header-h\)\+13px\)\]`);
    expect(rules).toContain("padding-top: calc(var(--wf-header-h) + 13px);");
  });

  it("leaves out every class that isn't a px side", () => {
    const others = ["pt-16", "lg:py-8", "pt-[calc(var(--wf-header-h)+var(--spacing)*16)]"];
    expect(boxPxRules([...others, "w-[13px]", "hover:pt-[13px]"])).toBe("");
  });
});
