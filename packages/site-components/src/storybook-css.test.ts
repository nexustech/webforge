import {
  BOX_SIDES,
  CARD_TURNS_CLASS,
  MOVING_STRIP_CLASS,
  ON_GROUND_CLASS,
  ONE_PLAN_CLASS,
  PAGE_PALETTE_CLASS,
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  PICTURE_ROWS_CLASS,
  PICTURE_ROWS_RIGHT_CLASS,
  PICTURE_STRIP_CLASS,
  SHADE_STEPS,
  SPACING_TOKENS,
  TICKS_CLASS,
  TURNED_CARD_CLASS,
  WALL_CLASS,
} from "@webforge/model";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import sourcesCss from "../.storybook/sources.css?raw";
import { APPEARANCE_FIELDS, appearanceBoxClasses } from "./appearance.js";
import { boxClasses } from "./box-classes.js";
import { textAroundKey } from "./box-text.js";
import { COLUMN_LAYOUT_CLASS, COLUMN_LAYOUTS } from "./catalogue/column-layouts.js";
import { siteLibrary } from "./catalogue/index.js";
import { colorClass } from "./color-class.js";
import { SECTION_PADDING } from "./frame.js";
import { joinedButtonClasses } from "./on-ground.js";
import { DEVICE_RANGE } from "./responsive-classes.js";
import { responsiveClasses } from "./responsive-value-classes.js";
import { edgeClasses, edgeNamesOn } from "./stories/button-edges.js";
import { drawnOn, PAGE_TEXT, textClass, textInside } from "./text-around.js";
import { textOnBackgroundClasses } from "./text-on-background.js";

/** Every class an `@source inline("…")` pattern stands for, its `{a,b}` groups expanded. */
function expand(pattern: string): string[] {
  const group = /\{([^{}]*)\}/.exec(pattern);
  if (group === null) return [pattern];
  const [whole, choices = ""] = group;
  return choices.split(",").flatMap((choice) => expand(pattern.replace(whole, choice)));
}

/** The classes the Storybook's CSS compiles whatever the stories' sources say. */
const inline = new Set(
  [...sourcesCss.matchAll(/@source inline\("([^"]*)"\)/g)].flatMap(([, pattern = ""]) =>
    expand(pattern),
  ),
);

const token = fc.option(fc.constantFrom(...SPACING_TOKENS), { nil: undefined });
const box = fc.record(Object.fromEntries(BOX_SIDES.map((side) => [side, token])), {
  requiredKeys: [],
});
/** A stored box: one for every device, or set per device. */
const stored = fc.oneof(
  box,
  fc.record({
    $responsive: fc.record(
      { desktop: box, tablet: box, mobile: box },
      { requiredKeys: ["desktop"] },
    ),
  }),
);

describe("the site Storybook's CSS", () => {
  it("reads no class a security test refuses, as one could break every story's stylesheet (#2163)", () => {
    expect(sourcesCss).toContain('@source not "../src/**/*.security.test.{ts,tsx}";');
  });

  it("compiles every spacing class boxClasses can give, as the export does for its pages", () => {
    expect(inline.size).toBeGreaterThan(0);
    fc.assert(
      fc.property(stored, fc.boolean(), fc.boolean(), (value, section, underHeader) => {
        const classes = [
          boxClasses(value, "padding", section ? SECTION_PADDING : {}, undefined, underHeader),
          boxClasses(value, "margin", {}, ["top", "bottom"]),
          boxClasses(value, "margin"),
        ]
          .join(" ")
          .split(" ")
          .filter((name) => name !== "");
        for (const name of classes) expect(inline).toContain(name);
      }),
      { numRuns: 500 },
    );
  });

  it("compiles every class the Columns layouts can give per device (2.9)", () => {
    const layout = fc.constantFrom(...COLUMN_LAYOUTS);
    const stored = fc.oneof(
      layout,
      fc.record({
        $responsive: fc.record(
          { desktop: layout, tablet: layout, mobile: layout },
          { requiredKeys: ["desktop"] },
        ),
      }),
    );
    fc.assert(
      fc.property(stored, (value) => {
        const classes = responsiveClasses(value, (each) => COLUMN_LAYOUT_CLASS[each]).split(" ");
        for (const name of classes) expect(inline).toContain(name);
      }),
      { numRuns: 200 },
    );
  });

  it("compiles the page's text colour for a box, on any run of devices (#2965)", () => {
    for (const range of Object.values(DEVICE_RANGE)) {
      expect(inline).toContain(`${range}text-base-content`);
    }
  });

  it("compiles a button's and a mark's classes on every Background with a text colour (#2979)", () => {
    const paired = APPEARANCE_FIELDS.lookBackground.options.filter(({ value }) =>
      textOnBackgroundClasses({ lookBackground: value }).includes("wf-links-as-text"),
    );
    expect(paired.length).toBeGreaterThan(3);
    const edges = new Set(edgeNamesOn([]).flatMap((name) => expand(edgeClasses(name))));
    for (const { value } of paired) {
      const classes = joinedButtonClasses({
        around: textAroundKey(textInside({ lookBackground: value }, PAGE_TEXT)),
      });
      expect(classes).toContain(ON_GROUND_CLASS);
      for (const each of classes.replaceAll("not-in-data-scrolled:", "").split(" ")) {
        // An edge's class is in each theme's stylesheet (theme-gallery.ts), as no file writes it out.
        const from = each.startsWith("[--wf-edge:") ? edges : inline;
        for (const range of Object.values(DEVICE_RANGE)) {
          expect(from).toContain(`${range}${each}`);
        }
      }
    }
    for (const range of Object.values(DEVICE_RANGE)) {
      const onItsOwn = paired.flatMap(({ value }) => {
        const role = drawnOn({ lookBackground: value }, PAGE_TEXT.desktop, "desktop").inside.rest;
        return [textClass(role.text), `hover:${textClass(role.text)}`];
      });
      for (const each of ["text-primary", "before:bg-primary", "before:bg-current", ...onItsOwn]) {
        expect(inline).toContain(`${range}${each}`);
      }
    }
  });

  it("compiles the text's colour on every Background with one, and its links', per device (#2974)", () => {
    const paired = APPEARANCE_FIELDS.lookBackground.options.filter(
      ({ value }) => textOnBackgroundClasses({ lookBackground: value }) !== "",
    );
    expect(paired.length).toBeGreaterThan(5);
    for (const { value } of paired) {
      const classes = textOnBackgroundClasses({ lookBackground: value, lookHoverColor: value });
      for (const each of classes.split(" ")) {
        for (const range of Object.values(DEVICE_RANGE)) {
          expect(inline).toContain(`${range}${each}`);
        }
      }
    }
  });

  it("compiles every theme colour the Appearance group offers, with each shade (2.22)", () => {
    const colours = ["lookColor", "lookBackground", "lookBorderColor"] as const;
    for (const name of colours) {
      for (const { value } of APPEARANCE_FIELDS[name].options) {
        for (const shade of ["", ...SHADE_STEPS.map((step) => `-${step}`)]) {
          const classes = appearanceBoxClasses({ [name]: `${value}${shade}` });
          for (const each of classes.split(" ").filter((part) => part !== "")) {
            expect(inline, `${name} ${value}${shade}`).toContain(each);
          }
        }
      }
    }
  });

  it("compiles every theme colour an element's own colour field can have (#2166)", () => {
    const offered = ["Heading", "Icon", "SocialLinks"].flatMap((type) => {
      const field = siteLibrary.components[type]?.fields.color;
      return field?.kind === "color" ? field.options.map(({ value }) => value) : [];
    });
    const classes = offered.map((value) => colorClass("text", value)).filter((name) => name !== "");
    expect(classes.length).toBeGreaterThan(5);
    // Page isn't offered, but can be stored: "Your colours, reversed" has a title in it.
    for (const name of [...classes, "text-base-100"]) expect(inline).toContain(name);
  });

  it("compiles the classes the components take from the model (#1641, #1589)", () => {
    const names = [
      CARD_TURNS_CLASS,
      TURNED_CARD_CLASS,
      PAGE_PALETTE_CLASS,
      TICKS_CLASS,
      ONE_PLAN_CLASS,
      WALL_CLASS,
      PICTURE_STRIP_CLASS,
      MOVING_STRIP_CLASS,
      PICTURE_ROWS_CLASS,
      PICTURE_ROWS_RIGHT_CLASS,
      PICTURE_ROW_CLASS,
      PICTURE_PLACE_CLASS,
    ];
    for (const name of names) expect(inline).toContain(name);
  });
});
