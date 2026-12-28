import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

const SHORT = "Friendly and quick.";
const LONG =
  "They came out on a Sunday when nobody else would, had the boiler going again within the hour, and rang on the Monday to see that it was still warm. I've told the whole street about them, and I'll be calling them first from now on.";
const MIDDLING =
  "The best sourdough in town, and they always remember our order, even in the week before Christmas.";
/** Quotes for testimonials in turn, so no two neighbours are as tall. */
const quote = (index: number) => [SHORT, LONG, MIDDLING][index % 3] ?? SHORT;

/** `count` testimonials, the first in turn rated 5, 4, 3… and every sixth not at all. */
const items = (id: string, count: number) =>
  Array.from({ length: count }, (_, index) =>
    testNode("Testimonial", `${id}-${index + 1}`, {
      quote: quote(index),
      name: `Customer ${index + 1}`,
      role: "Hightown",
      ...(index % 4 !== 3 ? { photo: { mediaId: "photo" } } : {}),
      rating: String(5 - (index % 6)).replace("0", "none"),
    }),
  );

/** A Testimonials section titled `title`, of `count` testimonials. */
const section = (
  title: string,
  count: number,
  props: Readonly<Record<string, unknown>>,
): NodeDoc => {
  const id = title.replace(/\W+/g, "-").toLowerCase();
  return testNode("Testimonials", id, {
    title,
    contentWidth: "wide",
    items: items(id, count),
    ...props,
  });
};

/** The most testimonials a wall of the walls' page has: one of each number up to it. */
export const MOST_IN_WALL = 9;

const single = (props: Readonly<Record<string, unknown>> = {}, count = 4) => [
  section("What people say", count, { variant: "single", ...props }),
  testNode("Section", "after", {
    content: [testNode("Text", "after-text", { text: "<p>After the testimonials</p>" })],
  }),
];

/** People with a photo beside a long text (#3034). */
const TEAM = testNode("Team", "team", {
  title: "Our people",
  variant: "list",
  contentWidth: "wide",
  items: Array.from({ length: 2 }, (_, index) =>
    testNode("TeamMember", `person-${index + 1}`, {
      name: `Person ${index + 1}`,
      role: "Baker",
      text: `<p>${LONG}</p>`,
      photo: { mediaId: "photo" },
    }),
  ),
});

/** Each page's file, without `.html`, and what's on it. The first is the site's home page. */
const PAGES: Readonly<Record<string, NodeDoc[]>> = {
  index: Array.from({ length: MOST_IN_WALL }, (_, index) =>
    section(`Wall of ${index + 1}`, index + 1, { variant: "wall", hover: "liftShadow" }),
  ),
  single: single(),
  "single-under": single({ dots: "under" }),
  "single-one": single({}, 1),
  team: [TEAM],
  // Every kind of thing a rating can be on.
  ratings: ["cards", "large", "photos", "single", "wall"].flatMap((variant) => [
    section(`${variant} on the page`, 3, {
      variant,
      overallRating: "4.7",
      ratingLine: "from 120 reviews",
    }),
    section(`${variant} reversed`, 3, { variant, colors: "inverse", overallRating: "5" }),
  ]),
};

/** Testimonials one at a time, a wall of one to nine, and ratings in every layout (#1532, #1597, #1599, #1601). */
export const TESTIMONIALS_SITE: FixtureSite = {
  title: "export testimonials in every layout, with ratings (#1532, #1597, #1601)",
  dir: siteDir("testimonials"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [{ id: "photo", name: "photo", mimeType: "image/png", data: blackPng(160, 160) }],
        documents: [],
        pages: Object.entries(PAGES).map(([path, content], index) => ({
          ...home,
          ...(index === 0 ? {} : { id: path, path, title: path }),
          doc: { root: { props: {} }, content },
        })),
      },
      dir,
    );
    expect(pages).toHaveLength(Object.keys(PAGES).length);
  },
};
