import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** A home page of Heroes with their text over a picture, each with its own Overlay (HH-3). */
export const HERO_OVERLAY_SITE: FixtureSite = {
  title:
    "export a page of Heroes over a picture, with their Overlay, text place and buttons (HH-3, HH-5, HH-6)",
  dir: siteDir("hero-overlay"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no pages");
    // One page and no files, through the pipeline alone: the overlays and the text over them, in the
    // stylesheet the export makes for them, are what matter here.
    const hero = (
      id: string,
      overlay: string,
      overlayColor: string,
      more: Record<string, unknown> = {},
    ): NodeDoc => ({
      type: "Hero",
      props: {
        id,
        title: `Hero ${id}`,
        text: "Fresh bread.",
        variant: "background",
        overlay,
        overlayColor,
        ...more,
      },
    });
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [],
        documents: [],
        pages: [
          {
            ...home,
            doc: {
              root: { props: {} },
              // Chosen: Medium in the page's colour. Saved before HH-3: Neutral at 70% (format 21).
              // Then one with its text at the bottom, on the left (HH-6).
              content: [
                hero("chosen", "40", "base"),
                hero("before", "70", "neutral"),
                hero("bottom", "60", "neutral", { textPlace: "bottom", alignment: "left" }),
                // Two buttons on the picture, each with its link (HH-5).
                hero("two", "60", "neutral", {
                  buttonLabel: "See the menu",
                  buttonLink: { kind: "url", href: "https://example.com/menu" },
                  secondButtonLabel: "Book a table",
                  secondButtonLink: { kind: "url", href: "https://example.com/book" },
                }),
                // Centred, its text Narrow, then Wide at Content width Wide and Full (#1631).
                ...[
                  ["narrow", "wide"],
                  ["wide", "wide"],
                  ["wide", "full"],
                ].map(([textWidth, contentWidth]) =>
                  hero(`text-${textWidth}-${contentWidth}`, "60", "neutral", {
                    variant: "centred",
                    textWidth,
                    contentWidth,
                    text: "Sourdough, cakes and pastries from our oven to your table, baked fresh before the doors open every morning, with coffee from the roaster down the road and bread to take home.",
                  }),
                ),
                // A Text colour of its own, with the title's own over it and not (#3076).
                hero("coloured", "60", "neutral", {
                  lookColor: "accent",
                  buttonNote: "No booking needed",
                  secondButtonLabel: "Book a table",
                  secondButtonLink: { kind: "url", href: "https://example.com/book" },
                }),
                hero("titled", "60", "neutral", {
                  lookColor: "accent",
                  lookTitleColor: "secondary",
                }),
                // On the left behind its picture, Narrow at Content width Wide, then Wide at Full
                // (#1658): the text at the row's left edge.
                ...[
                  ["narrow", "wide"],
                  ["wide", "full"],
                ].map(([textWidth, contentWidth]) =>
                  hero(`left-${textWidth}-${contentWidth}`, "60", "neutral", {
                    alignment: "left",
                    textWidth,
                    contentWidth,
                    text: "Sourdough, cakes and pastries from our oven to your table, baked fresh before the doors open every morning, with coffee from the roaster down the road and bread to take home.",
                  }),
                ),
              ],
            },
          },
        ],
      },
      dir,
    );
    expect(pages).toContain("index.html");
  },
};
