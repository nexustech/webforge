import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { slugOf } from "../../slug.js";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** What a plan of the page includes: a list with a list in it, and a numbered one with one too. */
export const LINES = [
  "Weeding and mowing",
  "Hedges and edges cut back twice in the season, clippings taken away",
  "Bulbs planted",
  "Tulips",
  "A plan of the garden",
] as const;
const [WEEDING, HEDGES, BULBS, TULIPS, DRAWING] = LINES;
const DETAILS = [
  "<p>All of this:</p>",
  `<ul><li><p>${WEEDING}</p></li><li><p>${HEDGES}</p></li>`,
  `<li><p>${BULBS}</p><ul><li><p>${TULIPS}</p></li></ul></li><li><p>${DRAWING}</p></li></ul>`,
  "<ol><li><p>We visit</p><ul><li><p>On a Monday</p></li></ul></li><li><p>We draw</p></li></ol>",
].join("");

/** A plan with every option, a long name and a long price: the most a card has to fit. */
const FULL = {
  name: "Everything for the whole year, front and back",
  price: "£1,250.00",
  period: "a visit",
  description: "For a garden of up to half an acre, with a greenhouse.",
  details: DETAILS,
  buttonLabel: "Book now",
  link: { kind: "url", href: "https://example.com/book" },
  badge: "Most popular",
};
const picture = { mediaId: "photo", alt: "A garden" };

const plans = (id: string, ...own: readonly Readonly<Record<string, unknown>>[]) =>
  own.map((props, index) => testNode("PricingPlan", `${id}-${index}`, { ...FULL, ...props }));

/** A Pricing section titled `title`. */
const pricing = (
  title: string,
  props: Readonly<Record<string, unknown>>,
  items: readonly NodeDoc[],
): NodeDoc =>
  testNode("Pricing", `pricing-${slugOf(title)}`, {
    variant: "cards",
    contentWidth: "wide",
    text: "<p>What it costs.</p>",
    planNote: "Prices include VAT.",
    title,
    items,
    ...props,
  });

const REVERSED = {
  highlightStyle: "reversed",
  listStyle: "ticks",
  hover: "lift",
  hoverSpeed: "slow",
  hoverEasing: "springy",
};
const three = (id: string) =>
  plans(
    id,
    { icon: "sprout", name: "Basic" },
    { featured: true, image: picture },
    { name: "Tidy" },
  );

const CONTENT: readonly NodeDoc[] = [
  pricing("Ticks", { listStyle: "ticks" }, plans("ticks", {}, {}, {})),
  pricing("One plan", { onePlanWide: true, listStyle: "ticks" }, plans("one", { image: picture })),
  pricing("Nothing listed", { onePlanWide: true }, plans("bare", { details: "<p></p>" })),
  pricing(
    "Only a picture",
    { onePlanWide: true },
    plans("pictured", { details: "", image: picture }),
  ),
  pricing("Two plans", { onePlanWide: true }, plans("two", {}, {})),
  pricing("On the page", REVERSED, three("page")),
  pricing("In a Reversed section", { ...REVERSED, colors: "inverse" }, three("inverse")),
  pricing("Price list", { ...REVERSED, variant: "list" }, three("list")),
];

/** A page of Pricing sections with their plans' options (#1589 to #1593). */
export const PRICING_SITE: FixtureSite = {
  title: "export a page of prices, with their plans' options (#1589 to #1593)",
  dir: siteDir("pricing"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const pages = await exportThroughPipeline(
      {
        ...sample,
        theme: {
          ...sample.theme,
          ownColors: [{ id: "sky", name: "Sky", color: { l: 0.7, c: 0.12, h: 230 } }],
        },
        media: [{ id: "photo", name: "photo", mimeType: "image/png", data: blackPng(1600, 1200) }],
        documents: [],
        pages: [{ ...home, doc: { root: { props: {} }, content: [...CONTENT] } }],
      },
      dir,
    );
    expect(pages).toContain("index.html");
  },
};
