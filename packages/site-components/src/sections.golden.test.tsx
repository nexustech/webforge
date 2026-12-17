import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./library.js";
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

/** Every section's type, in the catalogue's order. */
const SECTIONS = Object.entries(siteLibrary.components)
  .filter(([, def]) => def.place === "section")
  .map(([type]) => type);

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
  it("is in the catalogue: the pin covers them all", () => {
    expect(SECTIONS.length).toBeGreaterThanOrEqual(23);
  });

  it("draws as it did in every layout, with the export's context and the canvas's", async () => {
    await expect(`${cases().join("\n")}\n`).toMatchFileSnapshot("../test/golden/sections.html");
  });

  it("is placed with the defaults it had, its starter items' ids included", async () => {
    // Every section, and every other component placed with starter items (the Accordion's, a
    // Columns' columns).
    const withItems = Object.entries(siteLibrary.components)
      .filter(
        ([type, def]) =>
          !SECTIONS.includes(type) &&
          Object.entries(def.fields).some(
            ([name, field]) =>
              field.kind === "slot" &&
              Array.isArray(def.defaults[name]) &&
              (def.defaults[name] as unknown[]).length > 0,
          ),
      )
      .map(([type]) => type);
    const defaults = Object.fromEntries(
      [...SECTIONS, ...withItems].map((type) => [type, siteLibrary.components[type]?.defaults]),
    );
    await expect(`${JSON.stringify(defaults, null, 2)}\n`).toMatchFileSnapshot(
      "../test/golden/section-defaults.json",
    );
  });
});
