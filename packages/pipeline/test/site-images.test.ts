import decodeJpeg from "@jsquash/jpeg/decode.js";
import decodePng from "@jsquash/png/decode.js";
import { DEFAULT_THEME, type SiteSnapshot } from "@webforge/model";
import { withOrientation, withPngOrientation } from "@webforge/model/testing";
import { siteLibrary } from "@webforge/site-components";
import { sha256 } from "@webforge/storage/hash";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { beforeAll, describe, expect, it } from "vitest";
import {
  cornerPhoto,
  cornerPng,
  cornersOf,
  decoded,
  SHOWN,
} from "../src/corner-photo.test-helper.js";
import { createMemoryImageCache } from "../src/memory-image-cache.js";
import { loadNodeResources } from "../src/node-resources.js";
import type { PipelineResources } from "../src/resources.js";
import { buildSite } from "../src/site-build/run.js";
import type { BuildEvent, BuiltSite } from "../src/site-build/types.js";
import { headerOf } from "./built-header.js";

// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).

let resources: PipelineResources;
/** One build of the sample site with its site images, and the cache it filled, shared below. */
let built: BuiltSite;
const imageCache = createMemoryImageCache(64 * 1024 * 1024);

beforeAll(async () => {
  resources = await loadNodeResources();
  built = await buildSite(withSiteImages(), siteLibrary, { ...resources, imageCache });
}, scaledTestTimeout(120_000));

const text = (site: BuiltSite, path: string) => new TextDecoder().decode(site.files.get(path));

/** A PNG's width and height, from its header. */
function pngSize(data: Uint8Array | undefined): readonly [number, number] {
  if (data === undefined) throw new Error("No such file");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return [view.getUint32(16), view.getUint32(20)];
}

/** A JPEG's width and height, from its frame header. */
function jpegSize(data: Uint8Array | undefined): readonly [number, number] {
  if (data === undefined) throw new Error("No such file");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 2;
  while (at + 9 < data.length) {
    const marker = data[at + 1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [view.getUint16(at + 7), view.getUint16(at + 5)];
    }
    at += 2 + view.getUint16(at + 2);
  }
  throw new Error("No frame header");
}

/** The sizes an `.ico` holds, from its directory. */
function icoSizes(data: Uint8Array | undefined): number[] {
  if (data === undefined) throw new Error("No such file");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  expect([view.getUint16(0, true), view.getUint16(2, true)]).toEqual([0, 1]);
  return Array.from({ length: view.getUint16(4, true) }, (_, at) => view.getUint8(6 + 16 * at));
}

/** The sample site with its photo (1600 × 1000) as the icon, and the About page's share picture. */
function withSiteImages(change: Partial<SiteSnapshot["media"][number]> = {}): SiteSnapshot {
  const site = sampleSite();
  return {
    ...site,
    icon: "hero-photo",
    media: site.media.map((item) => ({ ...item, ...change })),
    pages: site.pages.map((page) =>
      page.path === "about" ? { ...page, shareImage: "hero-photo" } : page,
    ),
  };
}

describe("buildSite: the Header's logo (HF-1, 5.37)", () => {
  it(
    "writes Site Settings' logo as WebP with a fallback, though no page shows it, in every Header",
    async () => {
      const site = sampleSite();
      const logoOnly: SiteSnapshot = {
        ...site,
        logo: "hero-photo",
        settings: { ...site.settings, "address.url": "https://www.rosas.example" },
        pages: site.pages.map((page) => ({ ...page, doc: { ...page.doc, content: [] } })),
      };
      const out = await buildSite(logoOnly, siteLibrary, { ...resources, imageCache });

      const written = [...out.files.keys()].filter((path) => path.startsWith("assets/img/hero"));
      expect(written.some((path) => path.endsWith(".webp"))).toBe(true);
      expect(written.some((path) => /\.(jpg|png)$/.test(path))).toBe(true);
      for (const page of ["index.html", "about.html"]) {
        const header = headerOf(out, page) ?? "";
        expect(header).toContain('<source type="image/webp"');
        // In place of the name, by default: the name is its description.
        expect(header).toMatch(/<img [^>]*alt="[^"]+"/);
      }
      expect(out.report.warnings).toEqual([]);
      // And search engines' structured data names it, by its JPEG's or PNG's address.
      expect(text(out, "index.html")).toMatch(
        /"logo": "https:\/\/www\.rosas\.example\/assets\/img\/hero[^"]*\.(jpg|png)"/,
      );
    },
    scaledTestTimeout(120_000),
  );
});

describe("buildSite: a logo deleted from Media (HF-1)", () => {
  it(
    "warns once for the site, not once for every page's Header, which shows the name",
    async () => {
      const out = await buildSite({ ...sampleSite(), logo: "gone" }, siteLibrary, {
        ...resources,
        imageCache,
      });

      // The sample site's Newsletter has no form address on purpose: the rest are the logo's.
      expect(out.report.warnings.filter((each) => each.code !== "form-unset")).toEqual([
        { code: "missing-logo", page: "", detail: "gone" },
      ]);
      expect(headerOf(out, "index.html")).toContain("Rosa&#x27;s Bakery</a>");
    },
    scaledTestTimeout(120_000),
  );
});

describe("buildSite: the logo for dark backgrounds (HH-2)", () => {
  /** The sample site without its pages' content, its logo and `logoOnDark`, on a dark theme. */
  function onDarkTheme(logoOnDark: string): SiteSnapshot {
    const site = sampleSite();
    const [photo] = site.media;
    if (photo === undefined) throw new Error("The sample site has no photo");
    return {
      ...site,
      theme: { ...site.theme, colors: DEFAULT_THEME.inverse ?? site.theme.colors },
      media: [...site.media, { ...photo, id: "light-logo", name: "light" }],
      logo: "hero-photo",
      logoOnDark,
      pages: site.pages.map((page) => ({ ...page, doc: { ...page.doc, content: [] } })),
    };
  }

  it(
    "writes it as WebP with a fallback, and every Header on the dark page shows it",
    async () => {
      const out = await buildSite(onDarkTheme("light-logo"), siteLibrary, {
        ...resources,
        imageCache,
      });

      const written = [...out.files.keys()].filter((path) => path.startsWith("assets/img/light"));
      expect(written.some((path) => path.endsWith(".webp"))).toBe(true);
      expect(written.some((path) => /\.(jpg|png)$/.test(path))).toBe(true);
      for (const page of ["index.html", "about.html"]) {
        const header = headerOf(out, page) ?? "";
        expect(header).toMatch(/<source type="image\/webp" srcSet="assets\/img\/light/i);
        expect(header).toMatch(/<img [^>]*src="assets\/img\/light[^"]*\.(jpg|png)"/);
        expect(header).not.toContain("assets/img/hero");
      }
      expect(out.report.warnings.filter((each) => each.code !== "form-unset")).toEqual([]);
    },
    scaledTestTimeout(120_000),
  );

  it(
    "warns once for the site when it's gone from Media, the Header showing the logo",
    async () => {
      const out = await buildSite(onDarkTheme("gone"), siteLibrary, { ...resources, imageCache });

      expect(out.report.warnings.filter((each) => each.code !== "form-unset")).toEqual([
        { code: "missing-logo-on-dark", page: "", detail: "gone" },
      ]);
      expect(headerOf(out, "index.html")).toMatch(/<img [^>]*src="assets\/img\/hero/);
    },
    scaledTestTimeout(120_000),
  );
});

describe("buildSite: the favicon set and share pictures (3.4)", () => {
  it("makes the favicon set from Site Settings' icon, and links it from every page", () => {
    expect(icoSizes(built.files.get("favicon.ico"))).toEqual([16, 32, 48]);
    expect(pngSize(built.files.get("apple-touch-icon.png"))).toEqual([180, 180]);
    expect(pngSize(built.files.get("assets/icons/icon-192.png"))).toEqual([192, 192]);
    expect(pngSize(built.files.get("assets/icons/icon-512.png"))).toEqual([512, 512]);
    // Linked after the stylesheet, in the icon set's order.
    const head = text(built, "about.html");
    expect(head).toContain(
      [
        '<link rel="icon" href="favicon.ico" sizes="16x16 32x32 48x48">',
        '<link rel="apple-touch-icon" type="image/png" sizes="180x180" href="apple-touch-icon.png">',
        '<link rel="icon" type="image/png" sizes="192x192" href="assets/icons/icon-192.png">',
      ].join("\n  "),
    );
    expect(head).not.toContain("icon-512");
    // The whole set, for 3.5's web app manifest.
    expect(built.icons).toEqual([
      { path: "favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon", link: "icon" },
      {
        path: "apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
        link: "apple-touch-icon",
      },
      { path: "assets/icons/icon-192.png", sizes: "192x192", type: "image/png", link: "icon" },
      { path: "assets/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ]);
  });

  it("cuts each page's share picture to 1200 × 630, for 3.5's og:image", () => {
    expect(jpegSize(built.files.get("assets/img/hero-share.jpg"))).toEqual([1200, 630]);
    expect([...built.shareImages]).toEqual([["about", "assets/img/hero-share.jpg"]]);
  });

  it.each([
    ["a phone's photo (#2597)", "image/jpeg", cornerPhoto, withOrientation],
    ["a turned PNG (#2792)", "image/png", cornerPng, withPngOrientation],
  ] as const)(
    "makes both the way up %s is shown",
    async (_name, mimeType, corners, turn) => {
      const data = turn(await corners(400, 250), 6);
      const turned = await buildSite(withSiteImages({ data, mimeType }), siteLibrary, resources);

      expect(cornersOf(await decoded(turned.files.get("apple-touch-icon.png"), decodePng))).toEqual(
        SHOWN[6],
      );
      const share = await decoded(turned.files.get("assets/img/hero-share.jpg"), decodeJpeg);
      // Cut from the photo's 250 px across, where it was 400 px on its side.
      expect(share.width).toBe(250);
      expect(cornersOf(share)).toEqual(SHOWN[6]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "never makes an image larger: a small icon gives only the sizes it covers",
    async () => {
      // A 40 × 40 cut of the photo.
      const small = await buildSite(
        withSiteImages({ crop: { x: 0, y: 0, width: 0.025, height: 0.04 } }),
        siteLibrary,
        resources,
      );

      expect(icoSizes(small.files.get("favicon.ico"))).toEqual([16, 32]);
      expect(small.files.has("apple-touch-icon.png")).toBe(false);
      expect(small.files.has("assets/icons/icon-192.png")).toBe(false);
      expect(text(small, "index.html")).not.toContain("apple-touch-icon");
      expect(small.icons).toEqual([
        { path: "favicon.ico", sizes: "16x16 32x32", type: "image/x-icon", link: "icon" },
      ]);
      // The share picture is the cut's own size, at 1.91 : 1.
      expect(jpegSize(small.files.get("assets/img/hero-share.jpg"))).toEqual([40, 21]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "warns of an icon too small for a favicon, known from the cache without reading it again",
    async () => {
      // A 10 × 10 cut of the photo, named by its hash, its bytes read only when asked.
      const site = withSiteImages({ crop: { x: 0, y: 0, width: 0.00625, height: 0.01 } });
      const photo = site.media[0]?.data ?? new Uint8Array();
      const hash = sha256(photo);
      const byHash = {
        ...site,
        media: site.media.map(({ data: _data, ...item }) => ({ ...item, hash })),
      };
      const cache = createMemoryImageCache(16 * 1024 * 1024);
      let reads = 0;
      const counted = {
        ...resources,
        imageCache: cache,
        readMedia: async () => {
          reads += 1;
          return { data: photo, mime: "image/jpeg" as const };
        },
      };

      const first = await buildSite(byHash, siteLibrary, counted);
      const afterFirst = reads;
      const second = await buildSite(byHash, siteLibrary, counted);

      for (const tiny of [first, second]) {
        expect(tiny.files.has("favicon.ico")).toBe(false);
        expect(tiny.icons).toEqual([]);
        expect(text(tiny, "index.html")).not.toContain('rel="icon"');
        expect(tiny.report.warnings).toContainEqual({
          code: "small-icon",
          page: "",
          detail: "hero-photo",
        });
      }
      // The second build knew from the icon's empty plan that it makes nothing, and read nothing
      // (R15): the page images and share picture came from the cache too.
      expect(afterFirst).toBeGreaterThan(0);
      expect(reads).toBe(afterFirst);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "counts the favicon set and each share picture in the images stage's progress",
    async () => {
      const events: BuildEvent[] = [];

      await buildSite(
        withSiteImages(),
        siteLibrary,
        { ...resources, imageCache },
        {
          onProgress: (event) => events.push(event),
        },
      );

      // The photo the pages place, then the icon, then the About page's share picture.
      expect(events.filter((event) => event.stage === "images")).toEqual([
        { stage: "images", done: 0, total: 3 },
        { stage: "images", done: 1, total: 3 },
        { stage: "images", done: 2, total: 3 },
      ]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "reads and encodes nothing again with the image cache",
    async () => {
      const site = withSiteImages();
      let reads = 0;
      // The photo named by its hash, its bytes read only when asked: count the reads.
      const photo = site.media[0]?.data ?? new Uint8Array();
      const hash = sha256(photo);
      const byHash = {
        ...site,
        media: site.media.map(({ data: _data, ...item }) => ({ ...item, hash })),
      };
      const second = await buildSite(byHash, siteLibrary, {
        ...resources,
        imageCache,
        readMedia: async () => {
          reads += 1;
          return { data: photo, mime: "image/jpeg" };
        },
      });

      for (const path of ["favicon.ico", "apple-touch-icon.png", "assets/img/hero-share.jpg"]) {
        expect(second.files.get(path), path).toEqual(built.files.get(path));
      }
      // The icon set is known from the cache too.
      expect(second.icons).toEqual(built.icons);
      // Every icon, the share picture and the page images came from the cache.
      expect(reads).toBe(0);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "leaves out a share picture deleted from Media, with a warning, and needs nothing unset",
    async () => {
      const site = withSiteImages();
      const deleted = { ...site, media: [] };

      const without = await buildSite(deleted, siteLibrary, resources);

      expect(without.report.warnings).toContainEqual({
        code: "missing-image",
        page: "about",
        detail: "hero-photo",
      });
      expect(without.shareImages.size).toBe(0);
      expect(without.files.has("favicon.ico")).toBe(false);
      // The icon too: the site has no favicon, and the report says why.
      expect(without.report.warnings).toContainEqual({
        code: "missing-icon",
        page: "",
        detail: "hero-photo",
      });
      // Without an icon or a share picture, nothing changes (the golden files say so too).
      const plain = await buildSite(sampleSite(), siteLibrary, { ...resources, imageCache });
      expect(text(plain, "index.html")).not.toContain('rel="icon"');
      expect(plain.shareImages.size).toBe(0);
    },
    scaledTestTimeout(60_000),
  );
});
