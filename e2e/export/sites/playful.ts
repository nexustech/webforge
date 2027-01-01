import type { NodeDoc } from "@webforge/model";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { themePreset } from "@webforge/themes";
import { exportThroughPipeline, type FixtureSite, nodesOf, siteDir } from "./site.js";

const node = nodesOf("playful");

/** No space at the sides, so what's turned reaches past the page's own edge. */
const TO_THE_EDGE = { contentWidth: "full", padding: { left: "none", right: "none" } } as const;

/** An Image as wide as the page, a Button and an Icon, each turned to `lookTilt` and straight when hovered. */
const tilted = (lookTilt: "left" | "right"): NodeDoc[] => [
  node("Image", {
    image: { mediaId: "shop", alt: "Our shop" },
    width: "full",
    hover: "tilt",
    lookTilt,
  }),
  node("Button", {
    label: "Book a table",
    link: { kind: "url", href: "https://example.com/" },
    hover: "tilt",
    lookTilt,
  }),
  node("Icon", { icon: "star", size: "xlarge", hover: "tilt", lookTilt }),
];

const tags = (words: readonly string[], props: Readonly<Record<string, unknown>> = {}) =>
  node("List", {
    style: "tags",
    ...props,
    items: words.map((text, at) => node("ListItem", { text, hidden: at === 1 })),
  });

/** What's on the page: tilts at its edges, then tags and cards that take turns. */
const content = (): NodeDoc[] => [
  node("Section", { ...TO_THE_EDGE, content: tilted("left") }),
  node("Section", { ...TO_THE_EDGE, content: tilted("right") }),
  node("Section", {
    content: [
      tags(["One", "Not shown", "Two", "Three", "Four"], { tagColors: "turns" }),
      tags(
        Array.from({ length: 30 }, (_, at) =>
          at === 4 ? "Donaudampfschifffahrtsgesellschaftskapitänsmütze".repeat(2) : `Tag ${at}`,
        ),
      ),
    ],
  }),
  node("Steps", {
    variant: "cards",
    cardColors: "turns",
    items: ["One", "Not shown", "Two", "Three", "Four"].map((title, at) =>
      node("Step", { title, text: "<p>Words</p>", hidden: at === 1 }),
    ),
  }),
  node("Pricing", {
    variant: "cards",
    cardColors: "turns",
    items: ["One", "Highlighted", "Two", "Three"].map((name, at) =>
      node("PricingPlan", { name, price: "£10", featured: at === 1 }),
    ),
  }),
];

/** Tags, cards that take turns and tilts (#1571, #1572, #1574), in the theme made for them (#1575). */
export const PLAYFUL_SITE: FixtureSite = {
  title: "export a page of tags, cards that take turns and tilts (#1571)",
  dir: siteDir("playful"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    const theme = themePreset("pop");
    if (home === undefined || theme === undefined) throw new Error("No home page, or no theme");
    await exportThroughPipeline(
      {
        ...sample,
        theme,
        media: [{ id: "shop", name: "shop", mimeType: "image/png", data: blackPng(1440, 900) }],
        documents: [],
        pages: [{ ...home, doc: { root: { props: {} }, content: content() } }],
      },
      dir,
    );
  },
};
