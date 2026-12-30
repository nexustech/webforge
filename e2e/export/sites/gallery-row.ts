import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { blackPng } from "@webforge/test-utils";
import { exportPages, type FixtureSite, siteDir } from "./site.js";

/** The most pictures a page's Gallery has: one more than the most that go across. */
const PICTURES = 7;

let ids = 0;
const node = (type: string, props: Readonly<Record<string, unknown>>) =>
  testNode(type, `gallery-row-${++ids}`, props);

/** `count` pictures with captions; the third with a link of its own. */
const images = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    node("GalleryImage", {
      image: { mediaId: `photo-${index}`, alt: `Picture ${index + 1}` },
      caption: `Caption ${index + 1}`,
      ...(index === 2 ? { link: { kind: "email", address: "shop@example.com" } } : {}),
    }),
  );

const row = (count: number, props: Readonly<Record<string, unknown>> = {}) =>
  node("Gallery", { title: "Our work", variant: "row", images: images(count), ...props });

const logos = (count: number) =>
  node("Carousel", {
    label: `Logos ${count}`,
    variant: "logos",
    slides: Array.from({ length: count }, (_, index) =>
      node("CarouselSlide", {
        image: { mediaId: `photo-${index}`, alt: `Logo ${index + 1}` },
      }),
    ),
  });

/** Each page's file, without `.html`, and what's on it. The first is the site's home page. */
const PAGES: Readonly<Record<string, NodeDoc[]>> = {
  index: [row(6, { showText: true, text: "<p>From the last year.</p>" })],
  two: [row(7, { across: "2", contentWidth: "narrow" })],
  three: [row(7, { across: "3", contentWidth: "medium", gap: "medium" })],
  five: [row(7, { across: "5", contentWidth: "full", gap: "none" })],
  six: [row(7, { across: "6", gap: "medium" })],
  // As many as go across on a wide page: more than do on a phone or a tablet.
  four: [row(4)],
  // As many as go across at every width.
  pair: [row(2)],
  // One more than goes across a phone.
  trio: [row(3, { gap: "medium" })],
  "right-to-left": [row(6, { advanced: { attributes: { dir: "rtl" } } })],
  "closed-tab": [
    node("Section", {
      contentWidth: "wide",
      content: [
        node("Tabs", {
          tabs: [
            node("Tab", { label: "First", content: [node("Text", { text: "<p>Words</p>" })] }),
            node("Tab", { label: "Logos", content: [logos(4), logos(5)] }),
          ],
        }),
      ],
    }),
  ],
};

/** A page for each way a Gallery's Row can be laid out (#1667). */
export const GALLERY_ROW_SITE: FixtureSite = {
  title: "export a page for each way a Gallery's Row can be laid out (#1667)",
  dir: siteDir("gallery-row"),
  build: (dir) =>
    exportPages(
      PAGES,
      // Each a different size, as the same bytes would be one file.
      Array.from({ length: PICTURES }, (_, index) => ({
        id: `photo-${index}`,
        name: `photo-${index}`,
        mimeType: "image/png" as const,
        data: blackPng(800 + index, 600),
      })),
      dir,
    ),
};
