import { join } from "node:path";
import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * A home page opening with a Whole screen Hero (HH-4), under a Header with
 * its own band (`own/`) and joined to it (`joined/`).
 */
export const HERO_HEIGHT_SITE: FixtureSite = {
  title:
    "export a page opening with a Whole screen Hero, under the Header and joined, with a bar above (HH-4, #1489)",
  dir: siteDir("hero-height"),
  async build() {
    const sample = sampleSite();
    const [home] = sample.pages;
    const [header, ...rest] = sample.layout.header;
    if (home === undefined || header === undefined) throw new Error("The fixture site has no home");
    // One page and no files, through the pipeline alone: the Hero's height under the Header is what
    // matters here, with its own band and joined to it (HH-1), and a section after it.
    const content: NodeDoc[] = [
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Baked fresh every morning",
          text: "Sourdough, cakes and pastries.",
          variant: "background",
          height: "screen",
        },
      },
      {
        type: "TextSection",
        props: { id: "story", title: "Our story", text: "<p>Since 1998.</p>" },
      },
    ];
    // An Announcement bar above the Header (#1489), shown or past its last day.
    const bar = (lastDay = ""): NodeDoc => ({
      type: "AnnouncementBar",
      // Thin, as the Add panel adds it.
      props: {
        id: "bar",
        text: "Closed 24–26 December",
        lastDay,
        padding: { top: "none", bottom: "none" },
        contentWidth: "full",
      },
    });
    // Each folder: the bar above the Header, if any, and the Header's own props.
    const variants: readonly (readonly [string, NodeDoc[], Record<string, unknown>])[] = [
      ["own", [], { background: "own" }],
      ["joined", [], { background: "section" }],
      ["own-bar", [bar()], { background: "own" }],
      ["joined-bar", [bar()], { background: "section" }],
      ["own-past", [bar("2000-01-01")], { background: "own" }],
      ["bar-only", [bar()], { hidden: true }],
      ["shrink-bar", [bar()], { background: "own", sticky: true, scrollStyle: "shrink" }],
    ];
    for (const [folder, above, props] of variants) {
      const pages = await exportThroughPipeline(
        {
          ...sample,
          media: [],
          documents: [],
          layout: {
            ...sample.layout,
            header: [...above, { ...header, props: { ...header.props, ...props } }, ...rest],
          },
          pages: [{ ...home, doc: { root: { props: {} }, content } }],
        },
        join(HERO_HEIGHT_SITE.dir, folder),
      );
      expect(pages).toContain("index.html");
    }
  },
};
