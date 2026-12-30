import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { blackPng, sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/** The one photo every picture of the page shows: larger than any file made from it. */
export const PHOTO = { width: 3000, height: 2000 } as const;

/** A picture's place on the page, and whether it shows as wide as the window on Desktop (#2812). */
type Place = {
  readonly name: string;
  readonly wide: boolean;
  /** Behind a section's content, cut to the section's shape, however tall that is. */
  readonly behind?: boolean;
  /** Cut to a shape of its own, so the whole photo is wider than its place. */
  readonly cut?: boolean;
};

const wide = (name: string): Place => ({ name, wide: true });
const narrower = (name: string): Place => ({ name, wide: false });

/** Every picture the page has, by its alt text, which names its place. */
export const PLACES: readonly Place[] = [
  // The only one without alt text: a section's background is decorative.
  { ...wide(""), behind: true },
  { ...wide("Hero behind"), behind: true },
  wide("Hero centred, Full"),
  wide("Image, Full section"),
  wide("Image, no section"),
  wide("Carousel, Full section"),
  { ...wide("Gallery large, Full, first"), cut: true },
  narrower("Hero centred, Wide"),
  narrower("Hero beside, Wide"),
  narrower("Hero beside, Full"),
  narrower("Hero half"),
  narrower("Hero half, Whole screen"),
  { ...narrower("Hero inset"), behind: true },
  narrower("Hero beside, browser"),
  narrower("Hero beside, phone"),
  narrower("Hero centred, Full, phone"),
  narrower("Image, Wide section, browser"),
  narrower("Image, Wide section, phone"),
  narrower("Rows, Wide"),
  narrower("Rows, Wide, browser"),
  narrower("Rows, Full, phone"),
  narrower("Text and image, Narrow"),
  narrower("Text and image, Wide"),
  narrower("Text and image, Full"),
  narrower("Image, Wide section"),
  narrower("Image, columns, Full"),
  narrower("Image, medium, Full"),
  narrower("Carousel, Wide section"),
  narrower("Carousel, columns, Full"),
  narrower("Carousel testimonial"),
  narrower("Carousel logo"),
  narrower("Gallery, four, Wide, first"),
  narrower("Gallery, five, Full, first"),
  narrower("Gallery, portrait, Wide, first"),
  narrower("Gallery natural, Wide, first"),
  narrower("Gallery large, Wide, first"),
  narrower("Gallery large, Wide, second"),
  narrower("Gallery row, four, Wide, first"),
  narrower("Gallery row, two, Full, first"),
];

/** The photo, placed as the picture named `alt`. */
const photo = (alt: string) => ({ mediaId: "photo", alt });

let ids = 0;
const node = (type: string, props: Readonly<Record<string, unknown>>) =>
  testNode(type, `picture-${++ids}`, props);

const section = (contentWidth: string, ...content: NodeDoc[]) =>
  node("Section", { contentWidth, content });
const image = (alt: string, width = "full", frame = "none") =>
  node("Image", { image: photo(alt), width, frame });
/** Features in rows (#1635), of one feature with the image. */
const rows = (alt: string, contentWidth: string, frame: string) =>
  node("Features", {
    variant: "rows",
    contentWidth,
    frame,
    items: [node("Feature", { title: "Bread", image: photo(alt) })],
  });
const carousel = (variant: string, alt: string) =>
  node("Carousel", { variant, slides: [node("CarouselSlide", { image: photo(alt) })] });
const columns = (first: NodeDoc) =>
  node("Columns", {
    columns: [node("Column", { content: [first] }), node("Column", { content: [] })],
  });
const hero = (
  variant: string,
  contentWidth: string,
  alt: string,
  more: Readonly<Record<string, unknown>> = {},
) => node("Hero", { variant, contentWidth, image: photo(alt), ...more });
/** A Gallery of six, whose first two pictures are named after it. */
const gallery = (name: string, props: Readonly<Record<string, unknown>>) =>
  node("Gallery", {
    ...props,
    images: ["first", "second", "third", "fourth", "fifth", "sixth"].map((place) =>
      node("GalleryImage", { image: photo(`${name}, ${place}`) }),
    ),
  });

const CONTENT: readonly NodeDoc[] = [
  node("TextSection", { title: "Background", backgroundImage: { mediaId: "photo" } }),
  hero("background", "wide", "Hero behind"),
  hero("centred", "full", "Hero centred, Full"),
  hero("centred", "wide", "Hero centred, Wide"),
  hero("split", "wide", "Hero beside, Wide"),
  hero("split", "full", "Hero beside, Full"),
  hero("split", "wide", "Hero half", { imageFit: "half" }),
  hero("split", "wide", "Hero half, Whole screen", { imageFit: "half", height: "screen" }),
  hero("background", "wide", "Hero inset", { imageFit: "inset" }),
  hero("split", "wide", "Hero beside, browser", { frame: "browser" }),
  hero("split", "wide", "Hero beside, phone", { frame: "phone" }),
  hero("centred", "full", "Hero centred, Full, phone", { frame: "phone" }),
  image("Image, no section"),
  section("full", image("Image, Full section")),
  section("wide", image("Image, Wide section")),
  section("wide", image("Image, Wide section, browser", "full", "browser")),
  section("wide", image("Image, Wide section, phone", "full", "phone")),
  rows("Rows, Wide", "wide", "none"),
  rows("Rows, Wide, browser", "wide", "browser"),
  rows("Rows, Full, phone", "full", "phone"),
  section("full", columns(image("Image, columns, Full"))),
  section("full", image("Image, medium, Full", "medium")),
  section("full", carousel("images", "Carousel, Full section")),
  section("wide", carousel("images", "Carousel, Wide section")),
  section("full", columns(carousel("images", "Carousel, columns, Full"))),
  section("wide", carousel("testimonials", "Carousel testimonial")),
  section("wide", carousel("logos", "Carousel logo")),
  ...["narrow", "wide", "full"].map((contentWidth) =>
    node("TextImage", {
      contentWidth,
      image: photo(`Text and image, ${contentWidth[0]?.toUpperCase()}${contentWidth.slice(1)}`),
    }),
  ),
  gallery("Gallery, four, Wide", { variant: "grid", across: "4", contentWidth: "wide" }),
  gallery("Gallery, five, Full", {
    variant: "grid",
    across: "5",
    contentWidth: "full",
    gap: "none",
  }),
  gallery("Gallery, portrait, Wide", {
    variant: "grid",
    across: "3",
    contentWidth: "wide",
    shape: "portrait",
  }),
  gallery("Gallery natural, Wide", { variant: "masonry", across: "3", contentWidth: "wide" }),
  gallery("Gallery large, Wide", { variant: "featured", across: "3", contentWidth: "wide" }),
  gallery("Gallery row, four, Wide", { variant: "row", across: "4", contentWidth: "wide" }),
  gallery("Gallery row, two, Full", { variant: "row", across: "2", contentWidth: "full" }),
  gallery("Gallery large, Full", { variant: "featured", across: "2", contentWidth: "full" }),
];

/** A page with a large photo in every place that shows one differently (#2812, #2811). */
export const PICTURE_WIDTHS_SITE: FixtureSite = {
  title: "export a page with a large photo in every place it can show (#2812, #2811)",
  dir: siteDir("picture-widths"),
  async build(dir) {
    const sample = sampleSite();
    const [home] = sample.pages;
    if (home === undefined) throw new Error("The fixture site has no home");
    const pages = await exportThroughPipeline(
      {
        ...sample,
        media: [
          {
            id: "photo",
            name: "photo",
            mimeType: "image/png",
            data: blackPng(PHOTO.width, PHOTO.height),
          },
        ],
        documents: [],
        pages: [{ ...home, doc: { root: { props: {} }, content: [...CONTENT] } }],
      },
      dir,
    );
    expect(pages).toContain("index.html");
    // Each picture's files at addresses of their own (`photo-640.webp?3`): Chromium takes a larger
    // file it holds already over the one a picture needs, so one photo's pictures would each load
    // what the one before them did.
    const file = join(dir, "index.html");
    let pictures = 0;
    const html = readFileSync(file, "utf8").replace(/<picture.*?<\/picture>/gs, (picture) => {
      pictures += 1;
      return picture.replace(/(photo-\d+\.\w+)/g, `$1?${pictures}`);
    });
    writeFileSync(file, html);
  },
};
