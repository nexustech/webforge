import { EDITOR_RENDER_CONTEXT, type RenderContext } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import {
  EDIT_ONLY,
  RENDER_CONTEXT_SOURCES,
  splitRenderContext,
  staticContext,
  withParts,
} from "./render-context-sources.js";

describe("splitting the render context (#367)", () => {
  it("puts each part on the side its source says, losing none", () => {
    const context: RenderContext = {
      ...EDITOR_RENDER_CONTEXT,
      emptyImage: () => "Choose one",
      previews: { mobileMenu: true },
      emptySetting: () => "Not set",
    };
    const { parts, bindings } = splitRenderContext(context);
    for (const key of Object.keys(parts)) {
      expect(RENDER_CONTEXT_SOURCES[key as keyof RenderContext]).not.toBe("setSettings");
    }
    for (const key of Object.keys(bindings)) {
      expect(RENDER_CONTEXT_SOURCES[key as keyof RenderContext]).toBe("setSettings");
    }
    expect({ ...parts, ...bindings }).toEqual(context);
    // The optional defaults too, which a list of names would drop.
    expect(Object.keys(parts)).toEqual(expect.arrayContaining(["emptyImage", "previews"]));
    expect(Object.keys(bindings)).toEqual(expect.arrayContaining(["setting", "emptySetting"]));
  });
});

describe("a static page's render context (#1975, #2311)", () => {
  it("leaves out every edit-only part, and only those, whichever side it's on", () => {
    const context: RenderContext = {
      ...EDITOR_RENDER_CONTEXT,
      emptyImage: () => "Choose one",
      previews: { mobileMenu: true },
      emptySetting: () => "Not set",
      pageHeading: "about-title",
      belowHeader: "hero",
    };
    const { parts, bindings } = splitRenderContext(context);

    const drawn = staticContext(parts, bindings);

    for (const key of Object.keys(context) as (keyof RenderContext)[]) {
      expect(key in drawn, key).toBe(!EDIT_ONLY[key]);
    }
    // The section under the Header is found again for the page drawn (#2311).
    expect("belowHeader" in drawn).toBe(false);
    expect(drawn.image).toBe(context.image);
  });
});

describe("changing the canvas's parts (#1975)", () => {
  it("sets a part given a value, drops one given undefined, and keeps the rest", () => {
    const { parts } = splitRenderContext({ ...EDITOR_RENDER_CONTEXT, pageHeading: "old" });

    const next = withParts(parts, { pageHeading: undefined, belowHeader: "hero" });

    expect("pageHeading" in next).toBe(false);
    expect(next.belowHeader).toBe("hero");
    expect(next.image).toBe(parts.image);
    // A new object: the engine compares them to know the context changed.
    expect(next).not.toBe(parts);
    expect("pageHeading" in parts).toBe(true);
  });

  it("can't drop a part the context always has", () => {
    const { parts } = splitRenderContext(EDITOR_RENDER_CONTEXT);
    // Types only: a context with no image lookup would fail as the canvas draws a picture.
    // @ts-expect-error: `image` is required, so `undefined` can't remove it.
    const wrong = () => withParts(parts, { image: undefined });
    expect(wrong).toBeTypeOf("function");
  });
});
