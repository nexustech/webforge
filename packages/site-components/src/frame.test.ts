import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { boxFieldClasses, marginClasses, sectionPadding } from "./frame.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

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

  it("has every px class each component draws a `box` field with: they draw it with those two", () => {
    const value = {
      $responsive: { desktop: { top: 13, bottom: 17, left: 9 }, mobile: { top: 21 } },
    };
    let checked = 0;
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      for (const [name, field] of Object.entries(def.fields)) {
        if (field.kind !== "box") continue;
        const html = renderNodesToHtml(
          [{ type, props: { ...def.defaults, id: "n", [name]: value } }],
          siteLibrary,
          EDITOR_RENDER_CONTEXT,
        );
        const drawn = [...html.matchAll(/\sclass="([^"]*)"/g)]
          .flatMap((match) => (match[1] ?? "").split(" "))
          .filter((each) => each.endsWith("px]") || each.endsWith("px)]"))
          // How far out a focus ring goes isn't a box's (#3087).
          .filter((each) => !each.startsWith("[--wf-ring-reach:"));
        expect(boxFieldClasses(field.property, value), `${type}'s ${name}`).toEqual(
          expect.arrayContaining(drawn),
        );
        if (drawn.length > 0) checked += 1;
      }
    }
    // Sections' padding and elements' margins, at least.
    expect(checked).toBeGreaterThan(10);
  });
});
