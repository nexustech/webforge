import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext } from "./schema.js";

// Every section in the catalogue, in each of its layouts, as placed (its defaults, starter items
// included), with the export's context and the canvas's (#1997). Written on main's code before the
// sections took one title field, one intro field, one header, one items context, one starter list
// and one frame default: every line must stay as it was. Its defaults are pinned too, as JSON, so
// a starter item's id, which a stored site keeps, can't change unseen.

/**
 * The render contexts each section is drawn in: the editor's, as the export draws with it, and the
 * canvas's, which also draws a placeholder for a picture not chosen yet (`emptyImage`).
 */
const CONTEXTS: Readonly<Record<string, RenderContext>> = {
  export: EDITOR_RENDER_CONTEXT,
  canvas: {
    ...EDITOR_RENDER_CONTEXT,
    emptyImage: () => <span className="canvas-empty-image" />,
  },
};

/**
 * The sections there were when they took the shared pieces, named so a section added later (one a
 * scaffold writes, as \`pnpm try-scaffolds\` does) leaves the pin as it is.
 */
const SECTIONS = [
  "Section",
  "Hero",
  "TextSection",
  "TextImage",
  "CallToAction",
  "Faq",
  "Gallery",
  "Video",
  "Map",
  "ContactDetails",
  "ContactForm",
  "Newsletter",
  "Features",
  "Testimonials",
  "Team",
  "Pricing",
  "Logos",
  "Stats",
  "AnnouncementBar",
  "LatestPosts",
  "ContactButtons",
  "Steps",
  "Menu",
] as const;

/** The elements there were that are placed with starter items (the Accordion's, a Columns'). */
const ELEMENTS_WITH_ITEMS = ["Columns", "List", "Form", "Tabs", "Accordion", "Table"] as const;

/** A section's layouts: its `variant` field's options, or none when it has one layout only. */
function layoutsOf(type: string): readonly (string | undefined)[] {
  const field = siteLibrary.components[type]?.fields.variant;
  if (field === undefined || field.kind !== "select") return [undefined];
  return field.options.map((option) => option.value);
}

function cases(): string[] {
  const out: string[] = [];
  for (const type of SECTIONS)
    for (const variant of layoutsOf(type))
      for (const [name, context] of Object.entries(CONTEXTS)) {
        const props = variant === undefined ? {} : { variant };
        const html = renderComponent(type, props, context).replaceAll("><", ">\n<");
        out.push(`=== ${type}${variant === undefined ? "" : ` ${variant}`}, ${name}`, html);
      }
  return out;
}

describe("every section as placed (#1997)", () => {
  it("names sections and elements the catalogue has, each placed as it says", () => {
    for (const type of SECTIONS) expect(siteLibrary.components[type]?.place).toBe("section");
    for (const type of ELEMENTS_WITH_ITEMS) {
      expect(siteLibrary.components[type]?.place).not.toBe("section");
    }
  });

  it("draws as it did in every layout, with the export's context and the canvas's", async () => {
    await expect(`${cases().join("\n")}\n`).toMatchFileSnapshot("../test/golden/sections.html");
  });

  it("is placed with the defaults it had, its starter items' ids included", async () => {
    const defaults = Object.fromEntries(
      [...SECTIONS, ...ELEMENTS_WITH_ITEMS].map((type) => [
        type,
        siteLibrary.components[type]?.defaults,
      ]),
    );
    await expect(`${JSON.stringify(defaults, null, 2)}\n`).toMatchFileSnapshot(
      "../test/golden/section-defaults.json",
    );
  });
});
