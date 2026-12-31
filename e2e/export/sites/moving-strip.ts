import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { NodeDoc } from "@webforge/model";
import { blackPng } from "@webforge/test-utils";
import { exportPages, type FixtureSite, nodesOf, siteDir } from "./site.js";

const node = nodesOf("moving-strip");

/** Each logo's picture's width, all 96 px high and so shown at half that: narrow and wide ones. */
const WIDTHS = [80, 320, 180, 240, 120, 280];

/** `count` logos, each linked to a part of its own page: `#logo-1`. */
const logoNodes = (count: number) =>
  WIDTHS.slice(0, count).map((_, index) =>
    node("Logo", {
      image: { mediaId: `logo-${index}`, alt: `Logo ${index + 1}` },
      link: { kind: "url", href: `https://example.com/${index + 1}` },
      advanced: { anchorId: `the-logo-${index + 1}` },
    }),
  );

const logos = (count: number, props: Readonly<Record<string, unknown>> = {}) =>
  node("Logos", { title: "As seen in", variant: "strip", items: logoNodes(count), ...props });

const text = (phrases: readonly string[], props: Readonly<Record<string, unknown>> = {}) =>
  node("ScrollingText", {
    colors: "inverse",
    contentWidth: "full",
    padding: { top: "none", right: "none", bottom: "none", left: "none" },
    phrases: phrases.map((each, index) => ({ id: `phrase-${index}`, text: each })),
    ...props,
  });

export const PHRASES = ["Fresh every morning", "Open till late", "Free delivery"];
const LONG = "Everything we sell is made by hand in our own workshop by the people you see here";
const ARABIC = ["خبز طازج كل صباح", "مفتوح حتى وقت متأخر"];

/** A page's height of nothing, to put a strip out of view. */
const spacer = () => node("Section", { padding: { top: "4xl", bottom: "4xl" }, content: [] });

const PAGES: Readonly<Record<string, NodeDoc[]>> = {
  index: [logos(6), text(PHRASES)],
  backwards: [
    logos(6, { direction: "backwards" }),
    text(PHRASES, { direction: "backwards", speed: "medium" }),
  ],
  one: [logos(1), text(["Go"])],
  long: [text([LONG, "Short"])],
  arabic: [text(ARABIC), text(PHRASES)],
  below: [...Array.from({ length: 12 }, spacer), logos(6)],
  row: [logos(6, { variant: "row" })],
};

/** The page of {@link MOVING_STRIP_SITE} whose script can't be found. */
export const SCRIPT_MISSING = "script-missing.html";

const media = WIDTHS.map((width, index) => ({
  id: `logo-${index}`,
  name: `logo-${index}`,
  mimeType: "image/png" as const,
  data: blackPng(width, 96),
}));

/** Strips that run by themselves (#2093, #1573): Logos and Scrolling text. */
export const MOVING_STRIP_SITE: FixtureSite = {
  title: "export strips that run by themselves (#2093, #1573)",
  dir: siteDir("moving-strip"),
  async build(dir) {
    await exportPages(PAGES, media, dir);
    const html = await readFile(join(dir, "index.html"), "utf8");
    const without = html.replace(/webforge\.[\w.]*js/g, "not-there.js");
    if (without === html) throw new Error("The home page names no webforge.js");
    await writeFile(join(dir, SCRIPT_MISSING), without);
  },
};

/** The same logos on a site in Arabic, forwards and backwards. */
export const MOVING_STRIP_ARABIC_SITE: FixtureSite = {
  title: "export a strip of logos on a site in Arabic (#2093)",
  dir: siteDir("moving-strip-arabic"),
  build: (dir) =>
    exportPages({ index: [logos(6), logos(6, { direction: "backwards" })] }, media, dir, "ar"),
};
