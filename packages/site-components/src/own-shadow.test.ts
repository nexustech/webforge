import { scaledTestTimeout } from "@webforge/test-run";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { FieldDef, RenderContext, ResolvedImage } from "./schema.js";

// An element's inner shadow (the Appearance dialog's toggle) replaces its outer one, by drawing
// `inset-shadow-*!` where the Appearance's `shadow-*!` would be. That only holds while no element
// the Appearance styles has an outer shadow of its own, as a component's class: it would show
// under the inner one, and `None` wouldn't take it away (#2289, which found none). This holds it,
// for every component that has the inner shadow, through every choice its select and toggle
// fields offer, each given what it draws only with (a picture, a social profile, a post's tags).
// It first checks that each of them drew the inner shadow somewhere, so a change to how or where
// that's drawn fails here rather than leaving nothing to check.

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
/**
 * The editor's context, with what an element draws only when it has it: a picture, a social
 * profile (Social links), a post's tags and its page's address (Post tags, Share buttons), and an
 * embed's frame drawn when it has no address yet (the two embeds).
 */
const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: () => picture,
  socialProfiles: [{ network: "facebook", url: "https://www.facebook.com/ourbakery" }],
  item: () => ({ kind: "tags", tags: [{ name: "News", path: "blog/tag/news" }] }),
  pageAddress: "https://example.com/blog/spring-opening.html",
  emptyEmbed: true,
};

/** A value for each field of a kind an element needs filled before it draws: a picture. */
const FILLED: Readonly<Partial<Record<FieldDef["kind"], unknown>>> = {
  media: { mediaId: "sample" },
};

describe("an element the Appearance styles (#2289)", () => {
  it(
    "carries no outer shadow of its own under the inner one, for any component's choices",
    () => {
      const both: string[] = [];
      const withInner = new Set<string>();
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
      // Every component with the inner shadow drew it on some element, or there was nothing to check.
      expect(types.length).toBeGreaterThan(0);
      expect(types.map(([type]) => type).filter((type) => !withInner.has(type))).toEqual([]);
      expect(both).toEqual([]);
    },
    scaledTestTimeout(120_000),
  );
});
