import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { renderComponent } from "./component-test-kit.test-helper.js";

// An element's inner shadow (the Appearance dialog's toggle) replaces its outer one, by drawing
// `inset-shadow-*!` where the Appearance's `shadow-*!` would be. That only holds while no element
// the Appearance styles has an outer shadow of its own, as a component's class: it would show
// under the inner one, and `None` wouldn't take it away (#2289, which found none). This holds it,
// for every component that has the inner shadow, through every choice its select and toggle
// fields offer.

/** An outer shadow a component gives an element itself: `shadow-md`, `data-scrolled:shadow-sm`. */
const OWN_SHADOW = /^(?:[\w-]+:)*shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl))?$/;

/** The Appearance's inner shadow, which marks the element it styles. */
const INNER_SHADOW = /(?:^|:)inset-shadow-[\w-]+!$/;

describe("an element the Appearance styles (#2289)", () => {
  it("carries no outer shadow of its own under the inner one, for any component's choices", () => {
    const both: string[] = [];
    let drawn = 0;
    for (const [type, component] of Object.entries(siteLibrary.components)) {
      if (!("lookShadowInner" in component.fields)) continue;
      // Its defaults, then each choice of each select and toggle field, one at a time.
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
        const html = renderComponent(type, {
          ...setting,
          lookShadow: "large",
          lookShadowInner: true,
        });
        drawn += 1;
        for (const [, list = ""] of html.matchAll(/class="([^"]*)"/g)) {
          const classes = list.split(" ");
          if (!classes.some((name) => INNER_SHADOW.test(name))) continue;
          // A hover effect's shadow is the Appearance's own effect, drawn only while hovered.
          const own = classes.filter((name) => OWN_SHADOW.test(name) && !name.includes("hover:"));
          if (own.length > 0) both.push(`${type} ${JSON.stringify(setting)}: ${own.join(" ")}`);
        }
      }
    }
    expect(both).toEqual([]);
    // The inner shadow was drawn: a scan that found no element would pass by finding nothing.
    expect(drawn).toBeGreaterThan(100);
  }, 120_000);
});
