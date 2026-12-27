// @vitest-environment happy-dom

import { DEFAULT_THEME, type PageDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CanvasEngine } from "../canvas-engine.js";
import { createPuckEngine } from "./puck-engine.js";

// Text in a box over a picture with a Neutral overlay, on the canvas (#2965): the section tells the
// boxes in it through React's context, which has to pass through Puck's own slots.

/** A Section with an Accordion of one item in it, the section and the Accordion with these props. */
const page = (section: object, accordion: object): PageDoc => ({
  root: { props: {} },
  content: [
    {
      type: "Section",
      props: {
        ...siteLibrary.components.Section?.defaults,
        backgroundImage: { mediaId: "shop" },
        ...section,
        id: "section",
        content: [
          {
            type: "Accordion",
            props: {
              ...accordion,
              id: "accordion",
              items: [
                {
                  type: "AccordionItem",
                  props: { id: "item", title: "Parking", text: "<p>Behind the shop.</p>" },
                },
              ],
            },
          },
        ],
      },
    },
  ],
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

describe("a box over a picture on the canvas (#2965)", () => {
  let element: HTMLDivElement;
  let engine: CanvasEngine;

  beforeEach(async () => {
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, {
        library: siteLibrary,
        theme: { ...DEFAULT_THEME, preset: "test" },
      });
      engine.loadPage(page({ overlayColor: "base" }, {}), { header: [], footer: [] });
    });
    await settle();
  });

  afterEach(async () => {
    engine.destroy();
    await settle();
    element.remove();
  });

  const box = () => element.querySelector(".site-accordion-item");
  const show = async (next: PageDoc) => {
    await act(async () => engine.applyChange({ page: next }));
    await settle();
  };

  it("gives it the page's text colour, less a colour chosen for the element round it", async () => {
    expect(box()?.classList.contains("text-base-content")).toBe(false);

    await show(page({ overlayColor: "neutral" }, {}));
    expect(box()?.classList.contains("text-base-content")).toBe(true);

    await show(page({ overlayColor: "neutral" }, { lookColor: "primary" }));
    expect(box()?.classList.contains("text-base-content")).toBe(false);
  });

  it("draws the same element again, so a text being written keeps its caret", async () => {
    const before = box();
    expect(before).not.toBeNull();

    await show(page({ overlayColor: "neutral" }, {}));
    expect(box()).toBe(before);
    await show(page({ overlayColor: "neutral" }, { lookColor: "primary" }));
    expect(box()).toBe(before);
  });
});
