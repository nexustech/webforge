import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { blackPng } from "@webforge/test-utils";
import { exportPages, type FixtureSite, siteDir } from "./site.js";

/** The pictures, one a slide, so a page's loaded ones can be told apart. */
const PICTURES = 10;

let ids = 0;
const node = (type: string, props: Readonly<Record<string, unknown>>) =>
  testNode(type, `carousel-${++ids}`, props);

/** A logo wide for its height, 4:1, and drawn at its full height in any section (#2981). */
const WIDE_LOGO = "wide-logo";

const picture = (id: string, width: number, height: number) => ({
  id,
  name: id,
  mimeType: "image/png" as const,
  data: blackPng(width, height),
});

/** `count` slides, each with the picture `mediaId`, or without one a picture of its own while there are any, a text and a name. */
const slides = (count: number, mediaId?: string) =>
  Array.from({ length: count }, (_, index) =>
    node("CarouselSlide", {
      image: { mediaId: mediaId ?? `photo-${index % PICTURES}`, alt: `Picture ${index + 1}` },
      text: `Slide ${index + 1}`,
      name: `Name ${index + 1}`,
      // For a link to go to.
      ...(index === 3 ? { advanced: { anchorId: "fourth" } } : {}),
    }),
  );

const text = (html: string) => node("Text", { text: html });

/** A page's content: a Carousel in a Section, with a paragraph straight after it. */
const page = (
  count: number,
  props: Readonly<Record<string, unknown>>,
  section: Readonly<Record<string, unknown>> = {},
): NodeDoc[] => [
  node("Section", {
    contentWidth: "wide",
    ...section,
    content: [
      node("Carousel", { label: "Our work", slides: slides(count), ...props }),
      text("<p>After the slides</p>"),
    ],
  }),
];

/** A page of `count` wide logos, with dots, in a Section as wide as `contentWidth`. */
const wideLogos = (count: number, contentWidth = "wide") =>
  page(
    count,
    { variant: "logos", dots: "above", slides: slides(count, WIDE_LOGO) },
    { contentWidth },
  );

/** Two Tabs, the second at #lunch. */
const tabs = (props: Readonly<Record<string, unknown>> = {}) =>
  node("Tabs", {
    tabs: [
      node("Tab", { label: "Breakfast", content: [text("<p>Eggs</p>")] }),
      node("Tab", {
        label: "Lunch",
        content: [text("<p>Soup</p>")],
        advanced: { anchorId: "lunch" },
      }),
    ],
    ...props,
  });

/** Each page's file, without `.html`, and what's on it. The first is the site's home page. */
const PAGES: Readonly<Record<string, NodeDoc[]>> = {
  index: page(5, { dots: "above" }),
  under: page(5, { dots: "under" }),
  off: page(5, {}),
  // In reversed colours, for axe.
  "fading-above": page(5, { dots: "above", change: "fade" }, { colors: "inverse" }),
  "fading-under": page(PICTURES, { dots: "under", change: "fade" }),
  playing: page(3, { dots: "under", change: "fade", autoplay: true, interval: "5" }),
  logos: page(10, { variant: "logos", dots: "above" }),
  "logos-off": page(10, { variant: "logos" }),
  // As many as fit, each wide enough to be cut if its slot ran past the strip (#2981).
  "logos-four": wideLogos(4),
  "logos-four-medium": wideLogos(4, "medium"),
  "logos-four-narrow": wideLogos(4, "narrow"),
  "logos-two": wideLogos(2),
  // From right to left, as a page in Arabic or Hebrew can be.
  "right-to-left": page(5, { advanced: { attributes: { dir: "rtl" } } }),
  "logos-right-to-left": page(10, {
    variant: "logos",
    dots: "above",
    advanced: { attributes: { dir: "rtl" } },
  }),
  // The next slide on the left, and one from left to right inside a section that isn't (#2984).
  "fading-right-to-left": page(5, {
    dots: "above",
    change: "fade",
    advanced: { attributes: { dir: "rtl" } },
  }),
  "left-to-right-inside": page(
    5,
    { dots: "above", change: "fade", advanced: { attributes: { dir: "ltr" } } },
    { advanced: { attributes: { dir: "rtl" } } },
  ),
  // Links to a slide of a Carousel that fades, and to something in a tab, on the page itself (#2984).
  "same-link": [
    text('<p><a href="#fourth">See the fourth</a> <a href="#lunch">See lunch</a></p>'),
    tabs(),
    ...page(5, { dots: "above", change: "fade" }),
  ],
  "others-right-to-left": [
    tabs({ advanced: { attributes: { dir: "rtl" } } }),
    node("Gallery", {
      images: Array.from({ length: 3 }, (_, index) =>
        node("GalleryImage", {
          image: { mediaId: `photo-${index}`, alt: `Picture ${index + 1}` },
        }),
      ),
      advanced: { attributes: { dir: "rtl" } },
    }),
  ],
  "many-above": page(12, { variant: "testimonials", dots: "above" }),
  "many-under": page(12, { variant: "testimonials", dots: "under" }),
  full: page(3, { dots: "above" }, { contentWidth: "full" }),
};

/** A page for each way a Carousel can have dots and change its slides (#1543, #1646). */
export const CAROUSEL_SITE: FixtureSite = {
  title: "export a page for each way a Carousel can have dots and change (#1543)",
  dir: siteDir("carousel"),
  build: (dir) =>
    exportPages(
      PAGES,
      [
        // Each a different size, as the same bytes would be one file; small, to export fast.
        ...Array.from({ length: PICTURES }, (_, index) =>
          picture(`photo-${index}`, 320 + index, 180),
        ),
        picture(WIDE_LOGO, 640, 160),
      ],
      dir,
    ),
};
