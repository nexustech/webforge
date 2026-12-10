import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./library.js";
import type { FieldDef, RenderContext, ResolvedImage } from "./schema.js";

// An element's inner shadow (the Appearance dialog's toggle) replaces its outer one, by drawing
// `inset-shadow-*!` where the Appearance's `shadow-*!` would be. That only holds while no element
// the Appearance styles has an outer shadow of its own, as a component's class: it would show
// under the inner one, and `None` wouldn't take it away (#2289, which found none). This holds it,
// for every component that has the inner shadow, through every choice its select and toggle
// fields offer. It first checks that each of them drew the inner shadow somewhere, so a change to
// how or where that's drawn fails here rather than leaving nothing to check.

/**
 * An outer shadow a class gives: `shadow`, `shadow-md`, `shadow-[0_1px_2px_#000]`,
 * `shadow-(--x)`, `drop-shadow-lg`, after any variants (`data-scrolled:`, `[&.open]:`), with or
 * without `!`. Not `inset-shadow-*`, the inner shadow itself.
 */
const OWN_SHADOW = /^(?:(?:\[[^\]]*\]|[\w-]+(?:\/[\w-]+)?):)*(?:drop-)?shadow(?:-\S+)?!?$/;

/** The Appearance's inner shadow, in any form: `inset-shadow-xs!`, `md:inset-shadow-(--x)`. */
const INNER_SHADOW = /^(?:(?:\[[^\]]*\]|[\w-]+(?:\/[\w-]+)?):)*inset-shadow-\S+$/;

/**
 * A waiver: the Appearance's own hover effect (motion.ts' `hover:shadow-(--wf-hover-shadow)!`),
 * which a person chose, drawn only while hovered. It isn't a component's own shadow.
 */
const APPEARANCE_HOVER = "--wf-hover-shadow";

/** Any picture asked for, so an element draws what it draws only around one (an Image's). */
const picture: ResolvedImage = {
  sources: [{ type: "image/webp", srcset: "assets/img/sample-640.webp 640w" }],
  src: "assets/img/sample-640.jpg",
  fallback: { type: "image/jpeg", srcset: "assets/img/sample-640.jpg 640w" },
  width: 640,
  height: 427,
  alt: "",
};
const context: RenderContext = { ...EDITOR_RENDER_CONTEXT, image: () => picture };

/** A value for each field of a kind an element needs filled before it draws: a picture. */
const FILLED: Readonly<Partial<Record<FieldDef["kind"], unknown>>> = {
  media: { mediaId: "sample" },
};

describe("an element the Appearance styles (#2289)", () => {
  it("carries no outer shadow of its own under the inner one, for any component's choices", () => {
    const both: string[] = [];
    const withInner = new Set<string>();
    const drewNothing = new Set<string>();
    const types = Object.entries(siteLibrary.components).filter(
      ([, component]) => "lookShadowInner" in component.fields,
    );
    for (const [type, component] of types) {
      // Its defaults, then each choice of each select and toggle field, one at a time.
      const filled = Object.fromEntries(
        Object.entries(component.fields).flatMap(([name, field]) =>
          FILLED[field.kind] === undefined ? [] : [[name, FILLED[field.kind]] as const],
        ),
      );
      const settings: Record<string, unknown>[] = [{}];
      for (const [name, field] of Object.entries(component.fields)) {
        if (name.startsWith("look")) continue;
        const values =
          field.kind === "select"
            ? field.options.map((option) => option.value)
            : field.kind === "toggle"
              ? [true, false]
              : [];
        for (const value of values) settings.push({ [name]: value });
      }
      for (const setting of settings) {
        const html = renderComponent(
          type,
          { ...filled, ...setting, lookShadow: "large", lookShadowInner: true },
          context,
        );
        if (html === "") drewNothing.add(type);
        for (const [, list = ""] of html.matchAll(/class="([^"]*)"/g)) {
          const classes = list.split(" ");
          if (!classes.some((name) => INNER_SHADOW.test(name))) continue;
          withInner.add(type);
          const own = classes.filter(
            (name) => OWN_SHADOW.test(name) && !name.includes(APPEARANCE_HOVER),
          );
          if (own.length > 0) both.push(`${type} ${JSON.stringify(setting)}: ${own.join(" ")}`);
        }
      }
    }
    // Every component with the inner shadow drew it on some element, or there was nothing to check:
    // but for those that draw nothing at all without content the kit has no way to give (links to
    // other sites, an embed's address, the site's posts, a page's address), named here.
    expect(types.length).toBeGreaterThan(0);
    const unchecked = types.map(([type]) => type).filter((type) => !withInner.has(type));
    expect(unchecked.filter((type) => !drewNothing.has(type))).toEqual([]);
    expect(unchecked).toMatchInlineSnapshot(`
      [
        "SocialLinks",
        "EmbedVideo",
        "EmbedMap",
        "PostTags",
        "ShareButtons",
      ]
    `);
    expect(both).toEqual([]);
  }, 120_000);
});
