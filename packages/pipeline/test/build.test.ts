import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { t } from "@webforge/i18n";
import type {
  CollectionId,
  MediaId,
  MenuItemId,
  NodeDoc,
  PageId,
  SharedSectionId,
  SiteSnapshot,
} from "@webforge/model";
import {
  createSite,
  DEFAULT_THEME,
  newSharedCopy,
  ownDrawingKey,
  siteToSnapshot,
  UNPUBLISHED_BADGE_CLASS,
} from "@webforge/model";
import {
  pngHeader,
  testComponent,
  testNode,
  withOrientation,
  withPngOrientation,
} from "@webforge/model/testing";
import {
  drawnForBuild,
  siteLibrary,
  siteSnapshotFor,
  starterLayout,
  withStoredComponents,
} from "@webforge/site-components";
import { sha256 } from "@webforge/storage/hash";
import {
  blackPng,
  heroPhoto,
  imagesWithoutSrc,
  sampleSite,
  withEntrancesOnly,
} from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { transform } from "lightningcss";
import { compile } from "tailwindcss";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { tailwindLoaders } from "../src/css.js";
import { memoryCache } from "../src/memory-cache.test-helper.js";
import { loadNodeResources } from "../src/node-resources.js";
import { createPipeline } from "../src/pipeline.js";
import type { PipelineResources } from "../src/resources.js";
import { buildEvents, buildSite } from "../src/site-build/run.js";
import type { BuildEvent, BuildMode, BuiltSite } from "../src/site-build/types.js";

// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).

const requireFrom = createRequire(import.meta.url);

/** What a build works with, its pictures' files kept from one to the next: making them was most of its time. */
let resources: PipelineResources;
/** The same with nothing kept, for a test of how pictures are read and made. */
let nothingKept: PipelineResources;
let built: BuiltSite;

beforeAll(async () => {
  nothingKept = await loadNodeResources();
  resources = { ...nothingKept, imageCache: memoryCache().cache };
  built = await buildSite(sampleSite(), siteLibrary, resources);
}, scaledTestTimeout(60_000));

const text = (site: BuiltSite, path: string) => new TextDecoder().decode(site.files.get(path));

/** The canvas's *Not published* badge (#1512), by its class and its words: never in a page built. */
const UNPUBLISHED_BADGE = [UNPUBLISHED_BADGE_CLASS, t("canvas.notPublished")] as const;
const fileNamed = (site: BuiltSite, pattern: RegExp) =>
  [...site.files.keys()].find((path) => pattern.test(path)) ?? "";

describe("buildSite: golden output (X4: byte-stable, readable)", () => {
  it("writes the expected files", () => {
    expect([...built.files.keys()]).toMatchSnapshot();
    expect({ ...built.report, bytes: undefined }).toEqual({
      pages: 3,
      // The price list the About page links to is one of them (files/price-list.pdf, 1.28), and
      // robots.txt (3.5).
      files: 17,
      bytes: undefined,
      // The second Newsletter has no form address (3.7).
      warnings: [{ code: "form-unset", page: "about", detail: "noAddress" }],
    });
  });

  it("produces the same HTML as the reviewed golden files", async () => {
    await expect(text(built, "index.html")).toMatchFileSnapshot("golden/index.html");
    await expect(text(built, "about.html")).toMatchFileSnapshot("golden/about.html");
    await expect(text(built, fileNamed(built, /^assets\/js\//))).toMatchFileSnapshot(
      "golden/webforge.js",
    );
  });

  it(
    "is byte-stable: building again gives identical files",
    async () => {
      const again = await buildSite(sampleSite(), siteLibrary, nothingKept);

      expect([...again.files.keys()]).toEqual([...built.files.keys()]);
      for (const [path, data] of built.files) {
        expect(again.files.get(path), path).toEqual(data);
      }
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: self-contained output (X1, C8)", () => {
  it("links pages, styles, scripts and images with relative URLs only", () => {
    const index = text(built, "index.html");

    expect(index).toMatch(/<link rel="stylesheet" href="assets\/css\/site\.[0-9a-f]{10}\.css">/);
    expect(index).toMatch(/<script defer src="assets\/js\/webforge\.[0-9a-f]{10}\.js"><\/script>/);
    expect(index).toContain('<a href="about.html">About us</a>');
    // The only absolute URLs are the user's own outbound links: in the menu (its row on wide
    // screens, its menu on small ones and the Footer's columns, 2.6) and in the text.
    expect(index.match(/(?:src|href|srcSet)="[a-z]+:/gi)).toEqual(Array(4).fill('href="https:'));
    expect(index).not.toContain('type="module"');
  });

  it("opens the menu and its dropdowns without the script: each a <details> (F-ED-17, 2.6)", () => {
    const index = text(built, "index.html");

    expect(index).toContain('<details class="site-menu md:hidden" data-wf-menu="">');
    expect(index).toContain('<details class="site-submenu" data-wf-dropdown="">');
    // No CSS fallback for focus is needed any more.
    expect(text(built, fileNamed(built, /^assets\/css\//))).not.toContain("data-wf-ready");
  });

  it("keeps the sticky header's anchors in view without the script too (F-DS-6)", () => {
    const css = text(built, fileNamed(built, /^assets\/css\//));

    expect(text(built, "index.html")).toContain('data-wf-sticky=""');
    // The header's own class sets the page's scroll padding: `:root:has(<that class>)`.
    expect(css).toMatch(/:root:has\(\.\S*scroll-pt-20\) \{\n\s*scroll-padding-top:/);
    expect(css).toContain("scroll-padding-top: calc(var(--spacing) * 20);");
    // The centred Header is taller on wide screens, its menu below the name: more padding there.
    expect(css).toMatch(
      /@media [^{]*\{\n\s*:root:has\(\.\S*scroll-pt-32\) \{\n\s*scroll-padding-top:/,
    );
    expect(css).toContain(".data-scrolled\\:shadow-md");
    expect(text(built, fileNamed(built, /^assets\/js\//))).toContain("Sticky header (F-DS-6)");
  });

  it(
    "shows the section in view for a menu linking to a section, a dropdown holding it too (5.10)",
    async () => {
      const css = text(built, fileNamed(built, /^assets\/css\//));

      // The sample's menu links to the home page's Questions, in its Visit us dropdown.
      expect(text(built, fileNamed(built, /^assets\/js\//))).toContain("Section in view (5.10");
      expect(css).toMatch(
        /details:has\(\[aria-current\]\) > \S+ \{\n\s*background-color: var\(--menu-active-bg\);/,
      );
      expect(css).toMatch(
        /details:has\(\[aria-current\]\) > \S+ \{\n\s*color: var\(--menu-active-fg\);/,
      );

      // Without one, the site's script has none of it.
      const base = sampleSite();
      const withoutSections = await buildSite(
        {
          ...base,
          menu: {
            follows: "custom",
            items: (base.menu?.items ?? []).filter((item) => item.kind !== "group"),
          },
        },
        siteLibrary,
        resources,
      );
      const script = [...withoutSections.files.keys()].find((path) =>
        path.startsWith("assets/js/"),
      );
      expect(script === undefined ? "" : text(withoutSections, script)).not.toContain(
        "Section in view",
      );
    },
    scaledTestTimeout(60_000),
  );

  it(
    "leaves the section in view out when the Header turns it off (5.10b, GA10-1)",
    async () => {
      const base = sampleSite();
      const off = await buildSite(
        {
          ...base,
          layout: {
            ...base.layout,
            header: base.layout.header.map((node) =>
              node.type === "Header"
                ? { ...node, props: { ...node.props, sectionHighlight: false } }
                : node,
            ),
          },
        },
        siteLibrary,
        resources,
      );

      // The menu still links to Questions; the sticky Header keeps the script.
      const script = text(off, fileNamed(off, /^assets\/js\//));
      expect(script).toContain("Sticky header (F-DS-6)");
      expect(script).not.toContain("Section in view");
      // On, as the sample's Header leaves it, it's there (the test above).
      expect(base.layout.header.find((node) => node.type === "Header")?.props).not.toHaveProperty(
        "sectionHighlight",
      );
    },
    scaledTestTimeout(60_000),
  );

  it("compiles readable CSS with daisyUI, the site theme, the fonts and only the classes used", () => {
    const css = text(built, fileNamed(built, /^assets\/css\//));

    expect(css).toContain("/*! tailwindcss v4");
    expect(css).toContain('[data-theme="cupcake"]');
    expect(css).toContain('src: url("../fonts/inter-latin-wght-normal.woff2") format("woff2");');
    expect(css).toContain(".menu-horizontal");
    expect(css).toContain(".md\\:hidden");
    expect(css).toContain(".collapse-arrow");
    expect(css).not.toContain(".carousel");
    expect(css).not.toContain('[data-theme="dracula"]');
    expect(css.split("\n").length).toBeGreaterThan(500);
  });

  it("links each gallery image to a file the export writes, which opens without the script (2.7a)", () => {
    const about = text(built, "about.html");
    const links = [...about.matchAll(/<a href="([^"]+)"[^>]*data-wf-lightbox-item=""/g)].map(
      (match) => match[1] ?? "",
    );

    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(built.files.has(link), link).toBe(true);
    }
  });

  it("exports each image as WebP plus a JPEG fallback, never wider than the original", () => {
    const images = [...built.files.keys()].filter((path) => path.startsWith("assets/img/"));

    expect(images).toEqual([
      "assets/img/hero-1280.jpg",
      "assets/img/hero-1280.webp",
      "assets/img/hero-1600.jpg",
      "assets/img/hero-1600.webp",
      "assets/img/hero-640.jpg",
      "assets/img/hero-640.webp",
    ]);
    const webp = built.files.get("assets/img/hero-640.webp");
    // RIFF....WEBP
    expect(new TextDecoder().decode(webp?.slice(8, 12))).toBe("WEBP");
    expect(text(built, "index.html")).toContain('width="1600" height="1000"');
  });
});

/** `snapshot` built as a preview builds a picture of `page` (#2129). */
async function pictureOf(snapshot: SiteSnapshot, page: string): Promise<BuiltSite> {
  const events = buildEvents(snapshot, siteLibrary, resources, {
    mode: "preview",
    pictureOnly: { page },
  });
  for (;;) {
    const next = await events.next();
    if (next.done === true) return next.value;
  }
}

describe("buildEvents: a picture's build (#2129)", () => {
  it(
    "writes the page drawn alone, its images as Media keeps them and none made into WebP",
    async () => {
      const site = sampleSite();
      const picture = await pictureOf(site, "index");
      const pages = [...picture.files.keys()].filter((path) => path.endsWith(".html"));
      const images = [...picture.files.keys()].filter((path) => path.startsWith("assets/img/"));

      expect(pages).toEqual(["index.html"]);
      expect(images).toEqual(["assets/img/hero-1600.jpg"]);
      // The original's bytes, not encoded again.
      expect(picture.files.get("assets/img/hero-1600.jpg")).toEqual(
        site.media.find((item) => item.id === "hero-photo")?.data,
      );
      expect(text(picture, "index.html")).toContain('src="assets/img/hero-1600.jpg"');
      expect(text(picture, "index.html")).toContain('width="1600" height="1000"');
      // The Header still links to the pages not written.
      expect(text(picture, "index.html")).toContain('href="about.html"');
    },
    scaledTestTimeout(60_000),
  );

  it(
    "leaves out a Don't publish element, with no badge, as the export does (#2592)",
    async () => {
      const site = sampleSite();
      const [home, ...rest] = site.pages;
      if (home === undefined) throw new Error("no home page");
      const secret = {
        type: "Heading",
        props: { id: "secret", text: "Not yet announced", hidden: true },
      };
      const withSecret: SiteSnapshot = {
        ...site,
        pages: [{ ...home, doc: { ...home.doc, content: [...home.doc.content, secret] } }, ...rest],
      };

      const drawn = text(await pictureOf(withSecret, home.path), "index.html");

      expect(drawn).not.toContain("Not yet announced");
      for (const badge of UNPUBLISHED_BADGE) expect(drawn).not.toContain(badge);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "cuts a cropped image once, at its cropped size, and pictures no page the site lacks",
    async () => {
      const site = sampleSite();
      const cropped: SiteSnapshot = {
        ...site,
        media: site.media.map((item) =>
          item.id === "hero-photo"
            ? { ...item, crop: { x: 0, y: 0, width: 0.5, height: 0.5 } }
            : item,
        ),
      };
      const picture = await pictureOf(cropped, "index");
      const images = [...picture.files.keys()].filter((path) => path.startsWith("assets/img/"));

      expect(images).toEqual(["assets/img/hero-800.jpg"]);
      // A JPEG of its own, not the original's bytes.
      expect(picture.files.get("assets/img/hero-800.jpg")?.subarray(0, 2)).toEqual(
        new Uint8Array([0xff, 0xd8]),
      );
      expect(text(picture, "index.html")).toContain('width="800" height="500"');
      // A page the site doesn't have, such as a draft left out: no picture of nothing.
      await expect(pictureOf(site, "drafts/unseen")).rejects.toMatchObject({
        code: "invalid-site",
      });
    },
    scaledTestTimeout(60_000),
  );

  it.each([
    ["a photo (#2597)", "image/jpeg", "jpg", () => withOrientation(heroPhoto(), 6)],
    ["a PNG (#2792)", "image/png", "png", () => withPngOrientation(blackPng(1600, 1000), 6)],
  ] as const)(
    "sizes %s stored turned as it's shown, its bytes as they are",
    async (_name, mimeType, extension, photo) => {
      const site = sampleSite();
      const data = photo();
      const media = site.media.map((item) =>
        item.id === "hero-photo" ? { ...item, data, mimeType } : item,
      );
      const picture = await pictureOf({ ...site, media }, "index");

      // Its orientation too, which the browser turns it by.
      expect(picture.files.get(`assets/img/hero-1000.${extension}`)).toEqual(data);
      expect(text(picture, "index.html")).toContain('width="1000" height="1600"');
    },
    scaledTestTimeout(60_000),
  );

  it(
    "is never an export's or a publish's, which make each image WebP and a fallback",
    async () => {
      for (const mode of ["export", "publish"] as const) {
        const events = buildEvents(sampleSite(), siteLibrary, resources, {
          mode,
          pictureOnly: { page: "index" },
        });
        await expect(events.next()).rejects.toMatchObject({ code: "invalid-site" });
      }
      // An export with no such option writes every size of each, as WebP and as JPEG.
      expect(built.files.has("assets/img/hero-640.webp")).toBe(true);
      expect(built.files.has("assets/img/hero-640.jpg")).toBe(true);
      expect(built.files.has("about.html")).toBe(true);
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: pages in folders", () => {
  it(
    "prefixes every relative URL with ../ for each folder level",
    async () => {
      const base = sampleSite();
      const site: SiteSnapshot = {
        ...base,
        pages: [
          ...base.pages,
          {
            id: "cakes",
            path: "services/cakes",
            title: "Cakes",
            doc: { root: { props: {} }, content: base.pages[0]?.doc.content.slice(0, 1) ?? [] },
          },
        ],
        // Added to the (edited) menu, as the Pages panel adds a new page.
        menu: {
          follows: "custom",
          items: [
            ...(base.menu?.items ?? []),
            { id: "cakes" as MenuItemId, kind: "page", pageId: "cakes" as PageId, hidden: false },
          ],
        },
      };

      const nested = await buildSite(site, siteLibrary, resources);
      const html = text(nested, "services/cakes.html");

      expect(html).toMatch(/href="\.\.\/assets\/css\/site\.[0-9a-f]{10}\.css"/);
      expect(html).toContain('<a href="../index.html">Home</a>');
      expect(html).toContain('<a href="../services/cakes.html" aria-current="page">Cakes</a>');
      expect(html).toContain('srcSet="../assets/img/hero-640.webp 640w');
      expect(html).toContain('src="../assets/img/hero-1600.jpg"');
      expect(html).toContain('<a class="btn btn-primary" href="../about.html">About us</a>');
      expect(html).toContain("<title>Cakes | Rosa's Bakery</title>");
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: Custom Code (2.11, F-ED-15)", () => {
  it(
    "writes Custom Code into the page as it is, its classes in the site's CSS",
    async () => {
      const base = sampleSite();
      const script =
        "<script>\nconst note = `Sale\n  today`;   if (note) window.sold = true;\n</script>";
      const code = `<div class="rounded-full bg-accent">Sale</div>${script}<style>.sale{color:red}</style>`;
      const [home, ...rest] = base.pages;
      if (home === undefined) throw new Error("no home page");
      const custom: NodeDoc = { type: "CustomCode", props: { id: "custom", code } };
      const site: SiteSnapshot = {
        ...base,
        pages: [{ ...home, doc: { ...home.doc, content: [...home.doc.content, custom] } }, ...rest],
      };

      const exported = await buildSite(site, siteLibrary, resources);

      // As written: its markup laid out as the rest of the readable HTML is (X4), and what's in its
      // script and style exactly as typed, not reformatted.
      const page = text(exported, "index.html");
      expect(page.replace(/\s+/g, " ")).toContain(
        '<div class="site-custom-code"> <div class="rounded-full bg-accent">Sale</div> <script>',
      );
      expect(page).toContain(script);
      expect(page).toContain("<style>.sale{color:red}</style>");
      expect(text(exported, fileNamed(exported, /site\.[0-9a-f]+\.css$/))).toContain(
        ".rounded-full",
      );
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: the site's own code (F-ED-15, 3.9)", () => {
  /** The sample site with `code`, and a page in a folder to check the paths from. */
  const withCode = (code: SiteSnapshot["code"]): SiteSnapshot => {
    const base = sampleSite();
    return {
      ...base,
      pages: [
        ...base.pages,
        {
          id: "cakes",
          path: "services/cakes",
          title: "Cakes",
          doc: { root: { props: {} }, content: [] },
        },
      ],
      code,
    };
  };

  it(
    "adds custom.css after the stylesheet, custom.js after webforge.js, and the HTML for every page's head and body",
    async () => {
      const css = ".sale {\n  color: red;\n}";
      const js = "window.sold = true;";
      const exported = await buildSite(
        withCode({
          css,
          js,
          head: '<meta name="verify" content="abc">',
          bodyEnd: "<p>Thanks for visiting</p>",
        }),
        siteLibrary,
        resources,
      );

      const cssPath = fileNamed(exported, /^assets\/css\/custom\.[0-9a-f]{10}\.css$/);
      const jsPath = fileNamed(exported, /^assets\/js\/custom\.[0-9a-f]{10}\.js$/);
      // As written: readable, never compiled or minified.
      expect(text(exported, cssPath)).toBe(`${css}\n`);
      expect(text(exported, jsPath)).toBe(`${js}\n`);
      for (const [path, prefix] of [
        ["index.html", ""],
        ["services/cakes.html", "../"],
      ] as const) {
        const html = text(exported, path);
        const head = html.slice(0, html.indexOf("</head>"));
        const site = head.search(/assets\/css\/site\./);
        const own = head.indexOf(`<link rel="stylesheet" href="${prefix}${cssPath}">`);
        expect(site).toBeGreaterThan(-1);
        expect(own).toBeGreaterThan(site);
        const behaviours = head.search(/assets\/js\/webforge\./);
        const script = head.indexOf(`<script defer src="${prefix}${jsPath}"></script>`);
        expect(script).toBeGreaterThan(behaviours);
        // The page's own HTML last in its head, and at the end of its body.
        expect(head.trimEnd().endsWith('<meta name="verify" content="abc">')).toBe(true);
        expect(html).toMatch(/<p>Thanks for visiting<\/p>\s*<\/body>/);
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "compiles the classes used only in the site's own code, however they're written",
    async () => {
      const base = withCode({
        css: "",
        js: 'document.body.classList.add("tracking-widest");',
        head: "",
        bodyEnd: "<p class=italic>Bye</p>",
      });
      const [home, ...rest] = base.pages;
      if (home === undefined) throw new Error("no home page");
      const custom: NodeDoc = {
        type: "CustomCode",
        props: { id: "custom", code: "<div class='underline decoration-wavy'>Sale</div>" },
      };
      const site: SiteSnapshot = {
        ...base,
        pages: [{ ...home, doc: { ...home.doc, content: [...home.doc.content, custom] } }, ...rest],
      };

      const exported = await buildSite(site, siteLibrary, resources);

      const css = text(exported, fileNamed(exported, /site\.[0-9a-f]+\.css$/));
      for (const name of ["underline", "decoration-wavy", "italic", "tracking-widest"]) {
        expect(css, name).toContain(`.${name}`);
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "says on which line custom.js has a mistake, and saves it as written",
    async () => {
      const js = "const sale = true;\nif (sale {\n  window.sold = true;\n}";

      const exported = await buildSite(
        withCode({ css: "", js, head: "", bodyEnd: "" }),
        siteLibrary,
        resources,
      );

      expect(exported.report.warnings).toContainEqual({
        code: "custom-script",
        page: "",
        detail: "2",
      });
      expect(text(exported, fileNamed(exported, /^assets\/js\/custom\./))).toBe(`${js}\n`);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes no files of the site's own when its code is empty",
    async () => {
      const exported = await buildSite(
        withCode({ css: " \n", js: "", head: "", bodyEnd: "" }),
        siteLibrary,
        resources,
      );

      expect([...exported.files.keys()].filter((path) => path.includes("custom."))).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "keeps the address of a kept file whose bytes are missing, and says so (3.9)",
    async () => {
      const exported = await buildSite(
        withCode({
          css: "",
          js: "",
          head: '<script src="https://cdn.example.com/w.js"></script>',
          bodyEnd: "",
          bundled: [
            {
              url: "https://cdn.example.com/w.js",
              file: "w-11111111.js",
              hash: "e".repeat(64),
              mime: "text/javascript",
            },
          ],
        }),
        siteLibrary,
        { ...resources, readMedia: async () => undefined },
      );

      expect(exported.report.warnings).toContainEqual({
        code: "missing-kept-file",
        page: "",
        detail: "w-11111111.js",
      });
      expect(text(exported, "index.html")).toContain(
        '<script src="https://cdn.example.com/w.js"></script>',
      );
      expect([...exported.files.keys()].some((path) => path.startsWith("assets/vendor/"))).toBe(
        false,
      );
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes the files kept with the site to assets/vendor/ and points HTML and CSS at them, but not custom.js (3.9)",
    async () => {
      const kept = new Map([
        [
          "e".repeat(64),
          { data: new TextEncoder().encode("window.w = 1;"), mime: "text/javascript" },
        ],
        ["f".repeat(64), { data: new TextEncoder().encode("PNGDATA"), mime: "image/png" }],
      ]);
      const base = withCode({
        css: ".hero { background: url(//img.example.com/hero.png); }",
        js: 'load("https://cdn.example.com/w.js");',
        head: '<script src="https://cdn.example.com/w.js"></script>',
        bodyEnd: "",
        bundled: [
          {
            url: "https://cdn.example.com/w.js",
            file: "w-11111111.js",
            hash: "e".repeat(64),
            mime: "text/javascript",
          },
          {
            url: "https://img.example.com/hero.png",
            file: "hero-22222222.png",
            hash: "f".repeat(64),
            mime: "image/png",
          },
        ],
      });
      const custom: NodeDoc = {
        type: "CustomCode",
        // A longer address that starts with a kept one stays as it is.
        props: {
          id: "custom",
          code: '<img src="https://img.example.com/hero.png"><a href="https://cdn.example.com/w.js.map">map</a>',
        },
      };
      const site: SiteSnapshot = {
        ...base,
        pages: base.pages.map((page) =>
          page.path === "services/cakes"
            ? { ...page, doc: { ...page.doc, content: [custom] } }
            : page,
        ),
      };

      const exported = await buildSite(site, siteLibrary, {
        ...resources,
        readMedia: async (hash) => kept.get(hash),
      });

      expect(text(exported, "assets/vendor/w-11111111.js")).toBe("window.w = 1;");
      expect(text(exported, "assets/vendor/hero-22222222.png")).toBe("PNGDATA");
      const page = text(exported, "services/cakes.html");
      expect(page).toContain('<script src="../assets/vendor/w-11111111.js"></script>');
      expect(page).toContain('<img src="../assets/vendor/hero-22222222.png">');
      expect(page).toContain("https://cdn.example.com/w.js.map");
      expect(text(exported, "index.html")).toContain(
        '<script src="assets/vendor/w-11111111.js"></script>',
      );
      // custom.css is in assets/css/; custom.js stays as written.
      expect(text(exported, fileNamed(exported, /^assets\/css\/custom\./))).toContain(
        "url(../../assets/vendor/hero-22222222.png)",
      );
      expect(text(exported, fileNamed(exported, /^assets\/js\/custom\./))).toContain(
        'load("https://cdn.example.com/w.js");',
      );
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: page settings", () => {
  it(
    "uses navigation labels, leaves hidden pages out of the menu and hides Header or Footer",
    async () => {
      const base = sampleSite();
      const [home, about] = base.pages;
      if (home === undefined || about === undefined) throw new Error("sample site changed");
      const site: SiteSnapshot = {
        ...base,
        pages: [
          { ...home, navLabel: "Start" },
          { ...about, hideHeader: true, hideFooter: true },
          {
            ...about,
            id: "not-found",
            path: "404",
            title: "Page not found",
            hideFromNavigation: true,
          },
        ],
      };

      const output = await buildSite(site, siteLibrary, resources);
      const homeHtml = text(output, "index.html");
      const aboutHtml = text(output, "about.html");

      expect(homeHtml).toContain('<a href="index.html" aria-current="page">Start</a>');
      expect(homeHtml).toContain('<a href="about.html">About us</a>');
      expect(homeHtml).not.toContain("404.html");
      expect(homeHtml).toContain('class="site-footer');
      expect(aboutHtml).not.toContain("<nav");
      expect(aboutHtml).not.toContain('class="site-footer');
      expect(output.files.has("404.html")).toBe(true);
    },
    scaledTestTimeout(60_000),
  );
});

function siteWith(content: NodeDoc[], overrides: Partial<SiteSnapshot> = {}): SiteSnapshot {
  return {
    name: "Test",
    language: "en",
    theme: { ...DEFAULT_THEME, preset: "light" },
    layout: { header: [], footer: [] },
    pages: [{ id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content } }],
    media: [],
    ...overrides,
  };
}

describe("buildSite: the theme's Animations (5.44, MO-1)", () => {
  it(
    "moves sections that follow the theme in, with animate in webforge.js, only when it's on",
    async () => {
      // The sample site with no entrance of its own anywhere, so only the theme's can move it.
      const still = withEntrancesOnly(sampleSite());
      const withTheme = (animations: "off" | "lively" | undefined): SiteSnapshot => ({
        ...still,
        theme: { ...still.theme, ...(animations === undefined ? {} : { animations }) },
      });

      for (const animations of [undefined, "off"] as const) {
        const output = await buildSite(withTheme(animations), siteLibrary, resources);
        expect(text(output, "index.html")).not.toContain("data-wf-entrance");
        expect(text(output, fileNamed(output, /^assets\/js\//))).not.toContain("data-wf-animate");
      }
      const lively = await buildSite(withTheme("lively"), siteLibrary, resources);
      expect(text(lively, "index.html")).toContain('data-wf-entrance="slideUp"');
      expect(text(lively, fileNamed(lively, /^assets\/js\//))).toContain("data-wf-animate");
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: Images that open larger (3.20, #646)", () => {
  it("adds one single-picture lightbox to a page with several, and none to a page without", async () => {
    const base = sampleSite();
    const mediaId = base.media[0]?.id ?? "";
    const enlarged = (id: string) => ({
      type: "Image",
      props: { id, image: { mediaId }, enlarge: true, caption: `Picture ${id}` },
    });
    const site: SiteSnapshot = {
      ...base,
      pages: base.pages.map((page, index) =>
        index === 0
          ? {
              ...page,
              doc: {
                ...page.doc,
                content: [...page.doc.content, enlarged("one"), enlarged("two"), enlarged("three")],
              },
            }
          : page,
      ),
    };

    const output = await buildSite(site, siteLibrary, resources);
    const home = text(output, "index.html");
    const about = text(output, "about.html");

    expect(home.match(/data-wf-enlarge=""/g)).toHaveLength(3);
    expect(home.match(/<dialog/g)).toHaveLength(1);
    expect(home).toContain("data-wf-lightbox-single");
    // At the end of the page with the other things it adds, not in a figure.
    expect(home.indexOf("data-wf-lightbox-single")).toBeGreaterThan(home.indexOf("</footer>"));
    // A page without one has no shared lightbox (a Gallery keeps its own).
    expect(about).not.toContain("data-wf-lightbox-single");
  });

  it(
    "writes no <img> without a src on any page, its lightboxes' included (#1924)",
    async () => {
      const base = sampleSite();
      const mediaId = base.media[0]?.id ?? "";
      const enlarged = (id: string, bindings?: Record<string, string>) => ({
        type: "Image",
        props: { id, image: { mediaId }, enlarge: true, ...(bindings ? { bindings } : {}) },
      });
      const gallery = {
        type: "Gallery",
        props: {
          id: "gallery",
          images: ["g1", "g2"].map((id) => ({
            type: "GalleryImage",
            props: { id, image: { mediaId } },
          })),
        },
      };
      const site: SiteSnapshot = {
        ...base,
        pages: [
          ...base.pages.map((page, index) =>
            index === 0
              ? {
                  ...page,
                  doc: { ...page.doc, content: [...page.doc.content, gallery, enlarged("one")] },
                }
              : page,
          ),
          // A Blog's post, whose design can have an Image that opens larger too.
          {
            id: "spring",
            path: "blog/spring-opening",
            title: "Spring opening",
            item: {
              values: {
                title: { kind: "text", text: "Spring opening" },
                picture: { kind: "image", mediaId: mediaId as MediaId },
              },
            },
            doc: {
              root: { props: {} },
              content: [enlarged("post-picture", { image: "item.picture" }), gallery],
            },
          },
        ],
      };

      const output = await buildSite(site, siteLibrary, resources);

      // Each kind of lightbox is written: a Gallery's, and the one its Images share.
      for (const path of ["index.html", "blog/spring-opening.html"]) {
        expect(text(output, path), path).toContain("data-wf-lightbox-single");
        expect(text(output, path), path).toContain("data-wf-gallery");
      }
      for (const [path, data] of output.files) {
        if (!path.endsWith(".html")) continue;
        expect(imagesWithoutSrc(new TextDecoder().decode(data)), path).toEqual([]);
      }
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: Site Settings values (1.17)", () => {
  it("shows bound values from Site Settings and leaves empty ones out", async () => {
    const site = siteWith([], {
      layout: {
        header: [
          {
            type: "Header",
            props: { id: "h", siteName: "Typed", bindings: { siteName: "general.name" } },
          },
        ],
        footer: [
          {
            type: "Footer",
            props: { id: "f", text: "Typed", bindings: { text: "contact.phone" } },
          },
        ],
      },
      settings: { "general.name": "Rosa's Bakery" },
    });

    const built = await buildSite(site, siteLibrary, resources);
    const index = new TextDecoder().decode(built.files.get("index.html"));

    expect(index).toContain(">Rosa&#x27;s Bakery</a>");
    expect(index).not.toContain("Typed");
  });
});

describe("buildSite: a value bound on several pages (1.17 acceptance)", () => {
  it("shows the same Site Settings value on every page, and a new one everywhere at once", async () => {
    const heading = (id: string) => ({
      type: "Heading",
      props: { id, text: "Typed", bindings: { text: "contact.phone" } },
    });
    const base = siteWith([], {
      pages: ["index", "about", "contact"].map((path) => ({
        id: path,
        path,
        title: path,
        doc: { root: { props: {} }, content: [heading(`h-${path}`)] },
      })),
    });
    const html = async (phone: string) => {
      const built = await buildSite(
        { ...base, settings: { "contact.phone": phone } },
        siteLibrary,
        resources,
      );
      return ["index", "about", "contact"].map((path) =>
        new TextDecoder().decode(built.files.get(`${path}.html`)),
      );
    };

    for (const page of await html("+44 1234 567890")) expect(page).toContain("+44 1234 567890");
    for (const page of await html("+44 9876 543210")) {
      expect(page).toContain("+44 9876 543210");
      expect(page).not.toContain("+44 1234 567890");
    }
  });
});

describe("buildSite: checks (X5)", () => {
  it("warns about links to pages that do not exist and keeps building", async () => {
    const site = siteWith([
      { type: "Hero", props: { id: "h", title: "Hi", buttonLabel: "Go", buttonLink: "contact" } },
    ]);

    const result = await buildSite(site, siteLibrary, resources);

    expect(result.report.warnings).toEqual([
      { code: "broken-link", page: "index", detail: "contact" },
    ]);
    expect(text(result, "index.html")).toContain('<a class="btn btn-primary" href="#">Go</a>');
  });

  it("points links in rich text at pages by relative path, ../ in a folder, # for a deleted page", async () => {
    const richText = (id: string) => ({
      type: "Text",
      props: {
        id,
        text:
          '<p><a href="webforge:page/home">Home</a> <a href="webforge:page/menu#cakes">Cakes</a> ' +
          '<a href="webforge:page/gone">Old</a></p>',
      },
    });
    const site = siteWith([richText("t")], {
      pages: [
        {
          id: "home",
          path: "index",
          title: "Home",
          doc: { root: { props: {} }, content: [richText("t")] },
        },
        { id: "menu", path: "menu", title: "Menu", doc: { root: { props: {} }, content: [] } },
        {
          id: "cakes",
          path: "services/cakes",
          title: "Cakes",
          doc: { root: { props: {} }, content: [richText("c")] },
        },
      ],
    });

    const result = await buildSite(site, siteLibrary, resources);

    expect(text(result, "index.html")).toContain(
      '<a href="index.html">Home</a> <a href="menu.html#cakes">Cakes</a> <a href="#">Old</a>',
    );
    expect(text(result, "services/cakes.html")).toContain(
      '<a href="../index.html">Home</a> <a href="../menu.html#cakes">Cakes</a> <a href="#">Old</a>',
    );
    expect(result.report.warnings).toEqual([
      { code: "broken-link", page: "index", detail: "gone" },
      { code: "broken-link", page: "services/cakes", detail: "gone" },
    ]);
  });

  it("passes external links through unchanged", async () => {
    const site = siteWith([
      {
        type: "Hero",
        props: { id: "h", title: "Hi", buttonLabel: "Mail", buttonLink: "mailto:rosa@example.com" },
      },
    ]);

    const result = await buildSite(site, siteLibrary, resources);

    expect(text(result, "index.html")).toContain('href="mailto:rosa@example.com"');
  });

  it("adds no script when no component needs one", async () => {
    const result = await buildSite(siteWith([]), siteLibrary, resources);

    expect([...result.files.keys()].some((path) => path.startsWith("assets/js/"))).toBe(false);
    // Nothing that runs: the structured data is data (3.15, SEO-1).
    expect(
      text(result, "index.html").replace(
        /<script type="application\/ld\+json">[\s\S]*?<\/script>/g,
        "",
      ),
    ).not.toContain("<script");
  });

  it("refuses a page or folder named after a Windows device, naming the page (R16)", async () => {
    const page = (path: string, title: string) => ({
      id: path.replaceAll("/", "-"),
      path,
      title,
      doc: { root: { props: {} }, content: [] },
    });
    for (const [path, title] of [
      ["con", "Contact us"],
      ["aux/team", "Our team"],
      ["company/lpt1", "Printing"],
    ] as const) {
      const site = siteWith([], { pages: [page("index", "Home"), page(path, title)] });

      await expect(buildSite(site, siteLibrary, resources)).rejects.toMatchObject({
        name: "BuildError",
        code: "reserved-name",
        page: title,
      });
    }
  });

  it("fails for an invalid site", async () => {
    const site = siteWith([], { pages: [] });

    await expect(buildSite(site, siteLibrary, resources)).rejects.toMatchObject({
      name: "BuildError",
      code: "invalid-site",
    });
  });

  it("leaves out a component type the list lacks, saying so once on its page (#2158)", async () => {
    const site = siteWith([
      {
        type: "NoSuchComponent",
        props: { id: "c", image: { mediaId: "held" }, content: [] },
      },
      { type: "Heading", props: { id: "h", text: "Still here" } },
      // An Object method's name is a type the list lacks too, never one it has.
      { type: "constructor", props: { id: "o" } },
    ]);

    const result = await buildSite(site, siteLibrary, resources);

    expect(result.report.warnings).toEqual([{ code: "item-left-out", page: "index", detail: "" }]);
    expect(text(result, "index.html")).toContain("Still here");
    expect(text(result, "index.html")).not.toContain("NoSuchComponent");
  });

  it("shows what a site's own component drew, cleaned, and names once a page each left out, with why (C5)", async () => {
    const card = testComponent("pricecard0000000", { label: "Price card" });
    const badge = testComponent("badge00000000000", { label: "Badge" });
    const library = withStoredComponents(
      siteLibrary,
      [card, badge],
      drawnForBuild({
        [ownDrawingKey(card, { text: "Cakes" })]: {
          html: '<p class="text-[1.37rem]" onclick="x()">Fresh cakes</p><script>x()</script>',
        },
        [ownDrawingKey(badge, { text: "New" })]: { problem: "untrusted" },
      }),
    );
    const site = siteWith([
      { type: "custom:pricecard0000000", props: { id: "shown", text: "Cakes" } },
      { type: "custom:pricecard0000000", props: { id: "p1" } },
      { type: "custom:pricecard0000000", props: { id: "p2" } },
      { type: "custom:badge00000000000", props: { id: "b", text: "New" } },
      { type: "NoSuchComponent", props: { id: "n" } },
      { type: "Heading", props: { id: "h", text: "Still here" } },
    ]);

    const result = await buildSite(site, library, resources);

    expect(result.report.warnings).toEqual([
      { code: "item-left-out", page: "index", detail: "" },
      { code: "item-nothing-shown", page: "index", detail: "Price card" },
      { code: "item-untrusted", page: "index", detail: "Badge" },
    ]);
    const page = text(result, "index.html");
    expect(page).toContain("Still here");
    expect(page).toContain('<p class="text-[1.37rem]">Fresh cakes</p>');
    expect(page).not.toMatch(/onclick|x\(\)/);
    // Its classes are compiled into the site's stylesheet, as the page's own are.
    const sheet = [...result.files.keys()].find((path) => /^assets\/css\/site\./.test(path));
    expect(text(result, sheet ?? "")).toContain("font-size: 1.37rem");
    // And those that keep what it draws to its own place, as on the canvas.
    expect(text(result, sheet ?? "")).toMatch(/contain: [^;]*layout|--tw-contain-layout: layout/);
    expect(text(result, sheet ?? "")).toContain("overflow: clip");
    expect(text(result, sheet ?? "")).toContain("overflow-clip-margin: 40px");
  });

  it("ships the script and the dialog a component's picture opens larger with, once, if any does (#2164)", async () => {
    const card = testComponent("pricecard0000000", {
      fields: { photo: { kind: "media", label: "Picture" } },
      defaults: {},
    });
    /** A site with two of it, drawn with the place `place` for its picture. */
    const built = async (props: Readonly<Record<string, unknown>>, place: string) => {
      const html = `<p>Hi</p><img data-wf-field="${place}" data-wf-behaviour="lightbox">`;
      const drawings = drawnForBuild({ [ownDrawingKey(card, props)]: { html } });
      const library = withStoredComponents(siteLibrary, [card], drawings);
      const nodes = ["one", "two"].map((id) => ({ type: card.type, props: { id, ...props } }));
      const media = [
        { id: "hero", name: "hero", mimeType: "image/png", data: blackPng(1200, 800) },
      ] as const;
      return buildSite(siteWith(nodes, { media }), library, resources);
    };

    const scriptOf = (result: Awaited<ReturnType<typeof built>>) =>
      [...result.files.keys()].filter((path) => path.startsWith("assets/js/"));

    const page = await built({ photo: { mediaId: "hero" } }, "photo");
    expect(text(page, "index.html").match(/data-wf-lightbox-item/g)).toHaveLength(2);
    expect(text(page, "index.html").match(/<dialog/g)).toHaveLength(1);
    expect(scriptOf(page)).toHaveLength(1);
    expect(text(page, scriptOf(page)[0] ?? "")).toContain("dialog[data-wf-lightbox-single]");
    // With none chosen, nothing opens, so there's nothing to load for it.
    const none = await built({}, "-");
    expect(scriptOf(none)).toEqual([]);
    expect(text(none, "index.html")).not.toMatch(/<dialog|data-wf-/);
  });

  it("ships a carousel's script and the tabs' only for a component that draws them (#2164)", async () => {
    const card = testComponent("pricecard0000000", { fields: {}, defaults: {} });
    const scriptFor = async (html: string) => {
      const drawings = drawnForBuild({ [ownDrawingKey(card, {})]: { html } });
      const library = withStoredComponents(siteLibrary, [card], drawings);
      const site = siteWith([{ type: card.type, props: { id: "one" } }]);
      const result = await buildSite(site, library, resources);
      expect(text(result, "index.html")).not.toContain("data-wf-behaviour");
      const path = [...result.files.keys()].find((each) => each.startsWith("assets/js/"));
      return path === undefined ? "" : text(result, path);
    };
    const slides =
      '<div data-wf-behaviour="carousel" aria-label="A"><div data-wf-behaviour="slide">One</div></div>';
    const tabs =
      '<div data-wf-behaviour="tabs"><div data-wf-behaviour="tab"><p data-wf-behaviour="tab-label">A</p>One</div></div>';
    const has = (script: string) =>
      ["[data-wf-carousel]", "[data-wf-tabs]"].map((selector) => script.includes(selector));
    expect(has(await scriptFor(slides))).toEqual([true, false]);
    expect(has(await scriptFor(tabs))).toEqual([false, true]);
    expect(has(await scriptFor(slides + tabs))).toEqual([true, true]);
    expect(await scriptFor("<p>Hi</p>")).toBe("");
  });

  it("writes no address for a component's empty link, and nothing for its deleted picture (#2163)", async () => {
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      fields: {
        photo: { kind: "media", label: "Picture" },
        more: { kind: "link", label: "Link" },
      },
      defaults: {},
    });
    const props = { photo: { mediaId: "gone", alt: "Our shop" } };
    const library = withStoredComponents(
      siteLibrary,
      [card],
      drawnForBuild(
        // Drawn as it is with nothing chosen, which leaves no place for the picture.
        { [ownDrawingKey(card, {})]: { html: "<p>Cakes</p><a>More</a>" } },
        () => false,
      ),
    );
    const site = siteWith([{ type: card.type, props: { id: "card", ...props } }]);

    const result = await buildSite(site, library, resources);

    expect(text(result, "index.html")).toContain("<p>Cakes</p><a>More</a>");
    expect(result.report.warnings).toContainEqual(
      expect.objectContaining({ code: "missing-image", page: "index" }),
    );
  });

  it("names a deleted picture that was all a component showed, on its page or in the Footer (#2163)", async () => {
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      fields: { photo: { kind: "media", label: "Picture" } },
      defaults: {},
    });
    const empty = drawnForBuild({ [ownDrawingKey(card, {})]: { html: "<p></p>" } }, () => false);
    const library = withStoredComponents(siteLibrary, [card], empty);
    const node = (id: string) =>
      testNode(card.type, id, { photo: { mediaId: "gone", alt: "Our shop" } });
    const site = siteWith([node("a"), node("b")]);

    const { report } = await buildSite(
      { ...site, layout: { ...site.layout, footer: [node("c")] } },
      library,
      resources,
    );

    const said = report.warnings.filter(({ code }) => /^(item|missing-image)/.test(code));
    expect(said).toEqual([
      { code: "item-nothing-shown", page: "index", detail: "Price card" },
      { code: "missing-image", page: "index", detail: "gone" },
      { code: "item-nothing-shown", page: "", place: "footer", detail: "Price card" },
      { code: "missing-image", page: "", place: "footer", detail: "gone" },
    ]);
  });

  it(
    "gives its stylesheet and its developer files no class of a component's that reaches past it (#2163)",
    async () => {
      // As the build would have it if nothing had checked the drawing before.
      const card = testComponent("pricecard0000000", { label: "Price card" });
      const named = "[a:1/theme(--zz,*)]";
      const library = withStoredComponents(
        siteLibrary,
        [card],
        drawnForBuild({
          [ownDrawingKey(card, { text: "Cakes" })]: {
            html: `<section class="pt-[13px]"><section class="pt-[14px] menu-open modal-open">In</section></section><p class="pt-[15px]">${named} mt-[16px]</p>`,
          },
        }),
      );
      const site = siteWith([
        { type: "custom:pricecard0000000", props: { id: "shown", text: "Cakes" } },
        { type: "CustomCode", props: { id: "code", code: '<p class="pt-[17px]">After</p>' } },
      ]);

      const result = await buildSite(site, library, resources, {
        output: { developerFiles: true },
      });

      const sheet = [...result.files.keys()].find((path) => /^assets\/css\/site\./.test(path));
      const css = text(result, sheet ?? "");
      for (const size of [13, 14, 15, 17]) expect(css).toContain(`padding-top: ${size}px`);
      expect(css).not.toContain("modal-open");
      const input = text(result, "developer/input.css");
      for (const size of [13, 14, 15, 17]) {
        expect(input).toContain(`@source inline("pt-[${size}px]");`);
      }
      // Its words are never read as classes, which Tailwind does with a page's.
      expect(input).not.toContain('@source "../**/*.html"');
      for (const name of [named, "modal-open"]) expect(input).not.toContain(name);
      expect(text(result, "developer/README.md")).toContain("doesn't read the pages");
    },
    scaledTestTimeout(60_000),
  );

  it("fails, naming it, for an image over 50 megapixels that came in a site file (S12)", async () => {
    // A PNG's first bytes claiming 30,000 × 30,000 pixels: the decoder never gets it.
    const claim = pngHeader(30_000, 30_000, 29);
    const site = siteWith(
      [{ type: "Hero", props: { id: "h", title: "Huge", image: { mediaId: "huge" } } }],
      { media: [{ id: "huge", name: "huge-photo", mimeType: "image/png", data: claim }] },
    );

    await expect(buildSite(site, siteLibrary, resources)).rejects.toMatchObject({
      name: "BuildError",
      code: "unreadable-image",
      image: "huge",
    });
  });

  it.each(["export", "preview", "publish"] as const)(
    "fails a build for %s, naming it, for an image too tall to export (#2851)",
    async (mode) => {
      const tall = {
        id: "menu",
        name: "menu",
        mimeType: "image/png" as const,
        data: blackPng(640, 20_000),
      };
      const hero = { type: "Hero", props: { id: "h", title: "Menu", image: { mediaId: "menu" } } };

      await expect(
        (async () => {
          const site = siteWith([hero], { media: [tall] });
          for await (const _event of buildEvents(site, siteLibrary, resources, { mode })) {
            // Only how it ends matters.
          }
        })(),
      ).rejects.toMatchObject({ name: "BuildError", code: "image-too-tall", image: "menu" });
    },
    scaledTestTimeout(60_000),
  );

  it(
    "makes the site icon and a share picture from an image too tall to export (#2851)",
    async () => {
      const base = siteWith([]);
      const site: SiteSnapshot = {
        ...base,
        media: [{ id: "menu", name: "menu", mimeType: "image/png", data: blackPng(640, 20_000) }],
        icon: "menu",
        pages: base.pages.map((page) => ({ ...page, shareImage: "menu" })),
      };

      const { files } = await buildSite(site, siteLibrary, resources);

      expect([...files.keys()]).toEqual(
        expect.arrayContaining(["favicon.ico", "assets/img/menu-share.jpg"]),
      );
    },
    scaledTestTimeout(60_000),
  );

  it("fails, naming it, for an image whose header is fine but whose file is damaged (#2851)", async () => {
    const data = blackPng(640, 400);
    const site = siteWith(
      [{ type: "Hero", props: { id: "h", title: "Broken", image: { mediaId: "broken" } } }],
      {
        media: [{ id: "broken", name: "broken", mimeType: "image/png", data: data.slice(0, 60) }],
      },
    );

    await expect(buildSite(site, siteLibrary, resources)).rejects.toMatchObject({
      name: "BuildError",
      code: "unreadable-image",
      image: "broken",
    });
  });

  it("leaves out an image deleted from Media, with a warning, instead of failing (1.16)", async () => {
    const site = siteWith([
      { type: "Hero", props: { id: "h", title: "Fresh bread", image: { mediaId: "gone" } } },
    ]);

    const built = await buildSite(site, siteLibrary, resources);

    expect(built.report.warnings).toContainEqual({
      code: "missing-image",
      page: "index",
      detail: "gone",
    });
    const index = new TextDecoder().decode(built.files.get("index.html"));
    expect(index).toContain("Fresh bread");
    expect(index).not.toContain("<img");
    expect([...built.files.keys()].some((path) => path.startsWith("assets/img/"))).toBe(false);
  });

  it("warns once for each picture deleted from Media, however its component draws it (#1642)", async () => {
    // A component may ask whether it has a picture before drawing it (a Buy button, for its link's
    // description; Image & text, for its grid): the report lists one gone from Media once.
    const site = siteWith([
      {
        type: "BuyButton",
        props: {
          id: "b",
          label: "Loaf",
          link: "https://pay.example.com/loaf",
          image: { mediaId: "gone-buy" },
        },
      },
      {
        type: "TextImage",
        props: { id: "t", title: "Our bread", image: { mediaId: "gone-text" } },
      },
    ]);

    const built = await buildSite(site, siteLibrary, resources);

    expect(built.report.warnings.filter((warning) => warning.code === "missing-image")).toEqual([
      { code: "missing-image", page: "index", detail: "gone-buy" },
      { code: "missing-image", page: "index", detail: "gone-text" },
    ]);
  });

  it("warns once on each page for a picture deleted from Media, however often it's asked for (#2561)", async () => {
    // A Gallery with its first image large asks for its images to find the first it can show, then
    // draws each.
    const gallery: NodeDoc = {
      type: "Gallery",
      props: {
        ...siteLibrary.components.Gallery?.defaults,
        id: "g",
        variant: "featured",
        images: ["gone-1", "gone-2"].map((mediaId) => ({
          type: "GalleryImage",
          props: { id: `image-${mediaId}`, image: { mediaId } },
        })),
      },
    };
    const again: NodeDoc = { type: "Image", props: { id: "i", image: { mediaId: "gone-1" } } };
    const page = (path: string, content: NodeDoc[]) => ({
      id: path,
      path,
      title: path,
      doc: { root: { props: {} }, content },
    });
    const site = siteWith([], {
      // In the shared Header too, above the same picture on the page.
      layout: {
        ...starterLayout("Bakery"),
        header: [{ type: "Image", props: { id: "h", image: { mediaId: "gone-1" } } }],
      },
      pages: [page("index", [gallery, again]), page("about", [again])],
    });

    const built = await buildSite(site, siteLibrary, resources);

    const missing = built.report.warnings.filter((warning) => warning.code === "missing-image");
    // The Header's once for both pages (#2791), then the Gallery's; the other page has its own.
    expect(missing).toEqual([
      { code: "missing-image", page: "", place: "header", detail: "gone-1" },
      { code: "missing-image", page: "index", detail: "gone-1" },
      { code: "missing-image", page: "index", detail: "gone-2" },
      { code: "missing-image", page: "about", detail: "gone-1" },
    ]);
  });
});

describe("buildSite: documents (1.28)", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7\nprice list");
  const sheet = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
  const documents = [
    { id: "prices", name: "price-list", mimeType: "application/pdf" as const, data: pdf },
    {
      id: "stock",
      name: "stock",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" as const,
      data: sheet,
    },
  ];
  const heroLinkingTo = (mediaId: string, extra: Record<string, boolean> = {}): NodeDoc => ({
    type: "Hero",
    props: {
      id: "h",
      title: "Our prices",
      buttonLabel: "Price list",
      buttonLink: { kind: "file", mediaId, ...extra },
    },
  });

  it("copies linked documents unchanged to files/, and only those, with relative links", async () => {
    const site = siteWith([heroLinkingTo("prices", { newTab: true })], {
      documents,
      pages: [
        {
          id: "home",
          path: "index",
          title: "Home",
          doc: { root: { props: {} }, content: [heroLinkingTo("prices", { newTab: true })] },
        },
        {
          id: "menu",
          path: "shop/menu",
          title: "Menu",
          doc: { root: { props: {} }, content: [heroLinkingTo("prices", { download: true })] },
        },
      ],
    });

    const output = await buildSite(site, siteLibrary, resources);

    expect([...(output.files.get("files/price-list.pdf") ?? [])]).toEqual([...pdf]);
    // The spreadsheet is in Media but nothing links to it.
    expect([...output.files.keys()].filter((path) => path.startsWith("files/"))).toEqual([
      "files/price-list.pdf",
    ]);
    expect(text(output, "index.html")).toContain(
      'href="files/price-list.pdf" target="_blank" rel="noopener"',
    );
    expect(text(output, "shop/menu.html")).toContain('href="../files/price-list.pdf" download=""');
    expect(output.report.warnings).toEqual([]);
  });

  it("styles a margin set for one device on that device only (1.32)", async () => {
    const heading: NodeDoc = {
      type: "Heading",
      props: {
        id: "h",
        text: "Prices",
        margin: { $responsive: { desktop: { top: "l" }, mobile: { top: "s" } } },
      },
    };
    const output = await buildSite(siteWith([heading]), siteLibrary, resources);
    const css = text(output, fileNamed(output, /^assets\/css\//));

    expect(text(output, "index.html")).toContain("max-md:mt-4 md:mt-16");
    expect(css).toMatch(/@media \(width < 48rem\) \{\s*\.max-md\\:mt-4 \{/);
    expect(css).toMatch(/@media \(width >= 48rem\) \{\s*\.md\\:mt-16 \{/);
  });

  it("writes a side set in px as its own readable rule, on its device too (C4a, #1830)", async () => {
    const heading: NodeDoc = {
      type: "Heading",
      props: {
        id: "h",
        text: "Prices",
        margin: { $responsive: { desktop: { top: 13 }, mobile: { top: "s" } } },
      },
    };
    const section: NodeDoc = {
      type: "Section",
      props: { id: "s", padding: { top: 13, bottom: "m" }, content: [heading] },
    };
    const output = await buildSite(siteWith([section]), siteLibrary, resources);
    const css = text(output, fileNamed(output, /^assets\/css\//));
    const html = text(output, "index.html");

    expect(html).toContain("pt-[13px]");
    expect(html).toContain("max-md:mt-4 md:mt-[13px]");
    expect(css).toMatch(/\.pt-\\\[13px\\\] \{\n\s*padding-top: 13px;\n\s*\}/);
    expect(css).toMatch(
      /@media \(width >= 48rem\) \{\s*\.md\\:mt-\\\[13px\\\] \{\s*margin-top: 13px;/,
    );
  });

  it("styles an element's own hex colours, as Tailwind arbitrary classes (2.1)", async () => {
    const heading: NodeDoc = {
      type: "Heading",
      props: {
        id: "h",
        text: "Prices",
        advanced: { className: "bg-[#1f6feb] text-[#abcdef]/50" },
      },
    };
    const output = await buildSite(siteWith([heading]), siteLibrary, resources);
    const css = text(output, fileNamed(output, /^assets\/css\//));

    expect(text(output, "index.html")).toContain("bg-[#1f6feb] text-[#abcdef]/50");
    expect(css).toMatch(/\.bg-\\\[\\#1f6feb\\\] \{\s*background-color: #1f6feb;/);
    expect(css).toMatch(/\.text-\\\[\\#abcdef\\\]\\\/50 \{[^}]*#abcdef/);
  });

  it("warns about a link to a document deleted from Media, and keeps building", async () => {
    const output = await buildSite(
      siteWith([heroLinkingTo("gone", { download: true })], { documents }),
      siteLibrary,
      resources,
    );

    expect(output.report.warnings).toEqual([
      { code: "broken-link", page: "index", detail: "gone" },
    ]);
    // Not `download`: that would save this page instead.
    expect(text(output, "index.html")).toContain('<a class="btn btn-primary" href="#">');
    expect([...output.files.keys()].some((path) => path.startsWith("files/"))).toBe(false);
  });

  it("points rich text's document links at files/ from a page in a folder", async () => {
    const text_: NodeDoc = {
      type: "Text",
      props: {
        id: "t",
        text:
          '<p>See <a href="webforge:file/prices?download">our prices</a> or ' +
          '<a target="_blank" href="webforge:file/prices">open them</a>.</p>',
      },
    };
    const site = siteWith([], {
      documents,
      pages: [
        { id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content: [] } },
        {
          id: "cakes",
          path: "shop/cakes",
          title: "Cakes",
          doc: { root: { props: {} }, content: [text_] },
        },
      ],
    });

    const output = await buildSite(site, siteLibrary, resources);

    expect(text(output, "shop/cakes.html")).toContain(
      '<a href="../files/price-list.pdf" download>our prices</a> or ' +
        '<a href="../files/price-list.pdf" target="_blank" rel="noopener">open them</a>',
    );
    expect([...(output.files.get("files/price-list.pdf") ?? [])]).toEqual([...pdf]);
    expect(output.report.warnings).toEqual([]);
  });

  it("copies a document the navigation menu links to, and links to it from the Header", async () => {
    const site = siteWith([], {
      documents,
      layout: {
        header: [{ type: "Header", props: { id: "header", siteName: "Test" } }],
        footer: [],
      },
      menu: {
        follows: "custom",
        items: [
          {
            id: "m" as MenuItemId,
            kind: "link",
            label: "Stock list",
            link: { kind: "file", mediaId: "stock" as MediaId, download: true },
            hidden: false,
          },
        ],
      },
    });

    const output = await buildSite(site, siteLibrary, resources);

    expect([...(output.files.get("files/stock.xlsx") ?? [])]).toEqual([...sheet]);
    expect(text(output, "index.html")).toContain(
      '<a href="files/stock.xlsx" download="">Stock list</a>',
    );
    expect(output.report.warnings).toEqual([]);
  });
});

describe("buildSite: the theme's typography (#419)", () => {
  it(
    "sets titles in the heading font and text at the type scale's sizes, the page title smaller on phones",
    async () => {
      const site: SiteSnapshot = {
        ...sampleSite(),
        theme: {
          ...DEFAULT_THEME,
          preset: "typography",
          fonts: {
            heading: { family: "Lora", fallback: "serif" },
            body: { family: "Work Sans", fallback: "sans-serif" },
            accent: { family: "Lora", fallback: "serif" },
          },
          typeScale: {
            ...DEFAULT_THEME.typeScale,
            h1: { size: "6xl", weight: 600, leading: "tight" },
            body: { size: "base", weight: 400, leading: "normal" },
          },
        },
      };

      const exported = await buildSite(site, siteLibrary, resources);

      const page = text(exported, "index.html");
      expect(page).toContain('<h1 class="font-heading text-h1">');
      expect(page).toContain("text-body");
      const css = text(exported, fileNamed(exported, /^assets\/css\//)).replace(/\s+/g, " ");
      expect(css).toContain('--font-heading: "Lora", ui-serif, Georgia, serif;');
      expect(css).toContain("font-family: var(--font-heading);");
      expect(css).toContain("--text-h1: 3.75rem;");
      expect(css).toContain("--text-h1--font-weight: 600;");
      expect(css).toContain("font-size: var(--text-h1);");
      expect(css).toContain("--text-body: 1rem;");
      // A 6xl title is 4xl on phones (capped, so it fits).
      expect(css).toContain("@media (width < 48rem) { :root { --text-h1: 2.25rem; } }");
      // The heading font's files are part of the site.
      expect([...exported.files.keys()].some((path) => /lora/i.test(path))).toBe(true);
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: the theme's buttons, shadows and links (#423)", () => {
  it(
    "draws buttons, shadows and links in running text as the theme says",
    async () => {
      const site: SiteSnapshot = {
        ...sampleSite(),
        theme: {
          ...DEFAULT_THEME,
          preset: "outline",
          buttons: { shape: "square", size: "l", style: "outline" },
          shadow: "none",
          links: { underline: "hover" },
        },
      };

      const exported = await buildSite(site, siteLibrary, resources);

      const css = text(exported, fileNamed(exported, /^assets\/css\//)).replace(/\s+/g, " ");
      // Every button's corners and the default size's height; the main buttons drawn outline.
      expect(css).toContain("--wf-button-radius: 0rem; --wf-button-height: 3rem;");
      expect(css).toContain(
        ".btn:not(.btn-circle, .btn-square) { --radius-field: var(--wf-button-radius); }",
      );
      expect(css).toContain("--size: var(--wf-button-height);");
      expect(css).toMatch(
        /\.btn-primary:not\(\.btn-outline, \.btn-ghost, \.btn-link, \.wf-filled\) \{ --btn-bg: #0000;/,
      );
      // No shadows: Tailwind writes the theme's shadow scale into the classes that use it.
      expect(css).toContain(".shadow-md { --tw-shadow: 0 0 var(--tw-shadow-color, #0000);");
      // Links in running text not underlined until hovered or focused.
      expect(css).toContain("--wf-link-decoration: none;");
      expect(css).toContain("text-decoration-line: var(--wf-link-decoration,underline);");
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: the theme's style (2.13d)", () => {
  it(
    "draws headings, cards, photos and the sections' rhythm as the theme says",
    async () => {
      const site: SiteSnapshot = {
        ...sampleSite(),
        theme: {
          ...DEFAULT_THEME,
          preset: "styled",
          headings: { case: "uppercase", tracking: "wide" },
          cards: { style: "outlined" },
          images: { corners: "square" },
          sections: { rhythm: "alternating" },
        },
      };

      const exported = await buildSite(site, siteLibrary, resources);

      const css = text(exported, fileNamed(exported, /^assets\/css\//)).replace(/\s+/g, " ");
      expect(css).toContain(
        ":is(h1, h2, h3, h4, h5, h6).font-heading { text-transform: uppercase; letter-spacing: 0.1em; }",
      );
      expect(css).toContain(
        "section .wf-card { background-color: var(--color-base-100); border: var(--border) solid var(--color-base-300); }",
      );
      expect(css).toContain("img.rounded-box { border-radius: 0; }");
      // The exported page's sections only: the canvas's rules, for Puck's DOM, are the canvas's
      // CSS's alone (A19).
      const onPage = "#main > section:nth-child(even of section):not([data-theme])";
      const rhythm = css.indexOf(`${onPage} { background-color: var(--color-base-200); }`);
      expect(rhythm).toBeGreaterThan(-1);
      expect(css).not.toContain("wf-sections");
      // In the components layer, under the classes of sections with colours of their own, which
      // are utilities.
      expect(
        css
          .slice(0, rhythm)
          .match(/@layer (\w+) \{/g)
          ?.at(-1),
      ).toBe("@layer components {");
      expect(css).toContain("@layer theme, base, components, utilities;");
      // And over the page's surface that any section framed on it sets by its class.
      expect(css).toContain(`${onPage}.bg-base-100 { background-color: var(--color-base-200); }`);
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: cancelled, followed, and reading bytes when needed (R15)", () => {
  /** sampleSite with its files named by hash, their bytes served by `readMedia` and counted. */
  function byHash() {
    const site = sampleSite();
    const stored = new Map<string, { data: Uint8Array; mime: string }>();
    const reads: string[] = [];
    const named = <T extends { readonly data?: Uint8Array | undefined; readonly mimeType: string }>(
      item: T,
    ) => {
      const data = item.data ?? new Uint8Array();
      const hash = sha256(data);
      stored.set(hash, { data, mime: item.mimeType });
      const { data: _bytes, ...rest } = item;
      return { ...rest, hash };
    };
    const snapshot: SiteSnapshot = {
      ...site,
      media: site.media.map(named),
      documents: (site.documents ?? []).map(named),
    };
    const readMedia: PipelineResources["readMedia"] = async (hash) => {
      reads.push(hash);
      return stored.get(hash);
    };
    return { snapshot, readMedia, reads, stored };
  }

  it(
    "builds the same site from hashes, reading each file once, one at a time",
    async () => {
      const { snapshot, readMedia, reads, stored } = byHash();

      const fromHashes = await buildSite(snapshot, siteLibrary, { ...nothingKept, readMedia });

      expect([...fromHashes.files.keys()]).toEqual([...built.files.keys()]);
      for (const [path, data] of built.files)
        expect(fromHashes.files.get(path), path).toEqual(data);
      expect(reads.sort()).toEqual([...stored.keys()].sort());
    },
    scaledTestTimeout(60_000),
  );

  it(
    "reads nothing and encodes nothing for images the cache has (a second export)",
    async () => {
      const { snapshot, readMedia, reads } = byHash();
      const { cache: imageCache, entries } = memoryCache();
      const first = await buildSite(snapshot, siteLibrary, {
        ...nothingKept,
        readMedia,
        imageCache,
      });
      const kept = entries.size;
      reads.length = 0;

      const second = await buildSite(snapshot, siteLibrary, {
        ...nothingKept,
        readMedia,
        imageCache,
      });

      // Only the document is read again: images come from the cache, as they were encoded.
      expect(reads).toHaveLength(snapshot.documents?.length ?? 0);
      expect(entries.size).toBe(kept);
      for (const [path, data] of first.files) expect(second.files.get(path), path).toEqual(data);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "leaves out an image or document the site no longer stores, with a warning",
    async () => {
      const { snapshot, readMedia } = byHash();

      const result = await buildSite(snapshot, siteLibrary, {
        ...nothingKept,
        readMedia: async (hash) =>
          hash === snapshot.media[0]?.hash ? undefined : readMedia?.(hash),
      });

      expect(result.report.warnings).toContainEqual(
        expect.objectContaining({ code: "missing-image", detail: snapshot.media[0]?.id }),
      );
    },
    scaledTestTimeout(60_000),
  );

  it(
    "refuses a document stored as another type than the snapshot says",
    async () => {
      const { snapshot, readMedia } = byHash();
      const document = snapshot.documents?.[0];

      const result = await buildSite(snapshot, siteLibrary, {
        ...nothingKept,
        readMedia: async (hash) => {
          const stored = await readMedia?.(hash);
          return hash === document?.hash && stored !== undefined
            ? { ...stored, mime: "text/html" }
            : stored;
        },
      });

      expect([...result.files.keys()].some((path) => path.startsWith("files/"))).toBe(false);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "tells its progress: each image and page, then the styles and the fonts",
    async () => {
      const events: BuildEvent[] = [];

      await buildSite(sampleSite(), siteLibrary, nothingKept, {
        onProgress: (event) => events.push(event),
      });

      const stages = events.map((event) => event.stage);
      expect(stages.indexOf("pages")).toBeGreaterThan(stages.lastIndexOf("images"));
      expect(stages.slice(-2)).toEqual(["styles", "fonts"]);
      expect(events.filter((event) => event.stage === "pages")).toEqual(
        sampleSite().pages.map((_page, done) => ({ stage: "pages", done, total: 3 })),
      );
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes its files, and tells its events and warnings, in its stages' order (#1996)",
    async () => {
      // A site through every stage: an icon, a logo gone from Media, a share picture and one gone,
      // the site's own CSS and a script with a mistake, a kept file whose bytes are missing and one
      // whose bytes are there.
      const base = sampleSite();
      const site: SiteSnapshot = {
        ...base,
        icon: "hero-photo",
        logo: "gone-logo",
        pages: base.pages.map((page, index) =>
          index === 0 ? { ...page, shareImage: "hero-photo" } : { ...page, shareImage: "gone" },
        ),
        code: {
          css: ".promo { color: red; }",
          js: "let x = ;",
          head: "",
          bodyEnd: "",
          bundled: [
            {
              url: "https://cdn.example.com/w.js",
              file: "w-11111111.js",
              hash: "e".repeat(64),
              mime: "text/javascript",
            },
            {
              url: "https://cdn.example.com/kept.js",
              file: "kept-22222222.js",
              hash: "f".repeat(64),
              mime: "text/javascript",
            },
          ],
        },
      };
      const keptBytes = {
        data: new TextEncoder().encode("window.kept = 1;"),
        mime: "text/javascript",
      };
      const withKept = {
        ...nothingKept,
        readMedia: async (hash: string) => (hash === "f".repeat(64) ? keptBytes : undefined),
      };
      const events: BuildEvent[] = [];
      // The order the build writes its files in: `BuiltSite.files` comes sorted, so a stage that
      // tells no event or warning (the documents, the extras) would move unseen without it. The spy
      // sees every Map's writes in the build, each with its Map. Only the build's own files are
      // kept, in the Map that got every path of `BuiltSite.files`: a kept file's bytes go into
      // another Map at the code stage first (PR 2510's review). Each path's first write, its
      // content hash taken out, so a change to a stylesheet doesn't count. It's restored in
      // `finally`, even if the build throws.
      const writes = new Map<Map<unknown, unknown>, Set<string>>();
      const setOf = Map.prototype.set;
      const set = vi.spyOn(Map.prototype, "set").mockImplementation(function (
        this: Map<unknown, unknown>,
        key: unknown,
        value: unknown,
      ) {
        if (typeof key === "string") {
          const keys = writes.get(this) ?? new Set<string>();
          keys.add(key);
          // With the real `set`, so the record isn't itself recorded.
          setOf.call(writes, this, keys);
        }
        return setOf.call(this, key, value);
      });

      const built = await buildSite(site, siteLibrary, withKept, {
        onProgress: (event) => events.push(event),
      }).finally(() => set.mockRestore());
      const own = [...writes.values()].find((keys) =>
        [...built.files.keys()].every((path) => keys.has(path)),
      );
      if (own === undefined) throw new Error("No Map got every one of the build's files");

      // Pinned before the build's stages were split out (#1996): a stage moved out of order fails.
      expect({
        events,
        writes: [...own].map((path) => path.replace(/\.[0-9a-f]{10}\./, ".#.")),
        warnings: built.report.warnings,
      }).toMatchSnapshot();
    },
    scaledTestTimeout(60_000),
  );

  it(
    "stops at the next image or page once cancelled",
    async () => {
      const controller = new AbortController();
      const events: BuildEvent[] = [];

      const building = buildSite(sampleSite(), siteLibrary, nothingKept, {
        signal: controller.signal,
        onProgress: (event) => {
          events.push(event);
          if (event.stage === "images" && event.done === 0) controller.abort();
        },
      });

      await expect(building).rejects.toMatchObject({ name: "BuildError", code: "cancelled" });
      // The first image was under way when it was cancelled; nothing after it started.
      expect(events).toEqual([expect.objectContaining({ stage: "images", done: 0 })]);
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: what the export writes (3.3)", () => {
  const css = (site: BuiltSite) =>
    text(site, fileNamed(site, /^assets\/css\/site\.[0-9a-f]{10}\.css$/));

  it(
    "writes the same site minified: CSS that means the same, HTML without comments, a shorter script",
    async () => {
      const small = await buildSite(sampleSite(), siteLibrary, resources, {
        output: { minify: true },
      });

      // The same files, the CSS and script under the names of their minified content.
      const named = (site: BuiltSite) =>
        [...site.files.keys()].map((path) => path.replace(/\.[0-9a-f]{10}\./, ".#."));
      expect(named(small)).toEqual(named(built));
      // Parsed and minified again, both stylesheets are the same CSS. lightningcss keeps what it
      // doesn't parse fully (`color-mix(in lab, red, red)` in `@supports`) as written, so whitespace
      // beside commas and brackets, which never matters there, is left out of the comparison.
      const normalised = (code: string) =>
        new TextDecoder()
          .decode(
            transform({ filename: "site.css", code: new TextEncoder().encode(code), minify: true })
              .code,
          )
          .replace(/\s*([,()])\s*/g, "$1");
      expect(normalised(css(small))).toBe(normalised(css(built)));
      expect(css(small).length).toBeLessThan(css(built).length * 0.85);
      const home = text(small, "index.html");
      expect(home).not.toContain("<!--");
      expect(home.length).toBeLessThan(text(built, "index.html").length);
      expect(home).toContain(`href="${fileNamed(small, /^assets\/css\//)}"`);
      expect(home).toContain(`src="${fileNamed(small, /^assets\/js\//)}"`);
      expect(text(small, fileNamed(small, /^assets\/js\//)).length).toBeLessThan(
        text(built, fileNamed(built, /^assets\/js\//)).length,
      );
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes a page it can't minify readable, with a warning naming it",
    async () => {
      const base = sampleSite();
      const [home, ...rest] = base.pages;
      if (home === undefined) throw new Error("no home page");
      // A tag the person's Custom Code left broken.
      const broken: NodeDoc = {
        type: "CustomCode",
        props: { id: "custom", code: "<a <b>Sale</b>" },
      };
      const site: SiteSnapshot = {
        ...base,
        pages: [{ ...home, doc: { ...home.doc, content: [...home.doc.content, broken] } }, ...rest],
      };

      const small = await buildSite(site, siteLibrary, resources, { output: { minify: true } });

      expect(small.report.warnings).toEqual([
        // The sample's second Newsletter has no form address (3.7).
        { code: "form-unset", page: "about", detail: "noAddress" },
        { code: "not-minified", page: "index", detail: "" },
      ]);
      expect(text(small, "index.html")).toContain("<!-- Header (shared) -->");
      // The other pages are minified as asked.
      expect(text(small, "about.html")).not.toContain("<!--");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "adds developer files only when asked: the stylesheet's source, the theme, the settings, a README",
    async () => {
      expect([...built.files.keys()].some((path) => path.startsWith("developer/"))).toBe(false);

      const withFiles = await buildSite(sampleSite(), siteLibrary, resources, {
        output: { developerFiles: true },
      });

      expect([...withFiles.files.keys()].filter((path) => path.startsWith("developer/"))).toEqual([
        "developer/README.md",
        "developer/design-tokens.json",
        "developer/input.css",
        "developer/package.json",
        "developer/site.json",
      ]);
      // Everything else is as without them.
      for (const [path, data] of built.files) expect(withFiles.files.get(path), path).toEqual(data);
      const input = text(withFiles, "developer/input.css");
      expect(
        input.startsWith('@import "tailwindcss" source(none);\n@source "../**/*.html";\n'),
      ).toBe(true);
      expect(input).toContain('@plugin "daisyui"');
      expect(JSON.parse(text(withFiles, "developer/design-tokens.json"))).toEqual(
        sampleSite().theme,
      );
      expect(JSON.parse(text(withFiles, "developer/site.json"))).toMatchObject({
        name: "Rosa's Bakery",
        settings: { "contact.phone": "+44 1234 567890" },
      });
      // The versions this export used, and a script that writes the file the pages link to.
      expect(JSON.parse(text(withFiles, "developer/package.json"))).toEqual({
        private: true,
        description: expect.stringContaining("Rosa's Bakery"),
        scripts: {
          "build-css": `tailwindcss -i input.css -o ../${fileNamed(withFiles, /^assets\/css\//)}`,
        },
        devDependencies: {
          "@tailwindcss/cli": requireFrom("tailwindcss/package.json").version,
          daisyui: requireFrom("daisyui/package.json").version,
          tailwindcss: requireFrom("tailwindcss/package.json").version,
        },
      });
      expect(text(withFiles, "developer/README.md")).toContain("npm run build-css");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "rebuilds, as Tailwind's CLI would from input.css, the very stylesheet the pages link to",
    async () => {
      const withFiles = await buildSite(sampleSite(), siteLibrary, resources, {
        output: { developerFiles: true },
      });
      // The `tailwindcss` package's stylesheet and the files it imports, as the CLI loads them.
      const loaders = tailwindLoaders(resources);
      const packaged = {
        ...loaders,
        loadStylesheet: async (id: string, base: string) =>
          id === "tailwindcss"
            ? {
                path: id,
                base,
                content: readFileSync(requireFrom.resolve("tailwindcss/index.css"), "utf8"),
              }
            : loaders.loadStylesheet(id, base),
      };

      // No pages read: the classes `input.css` lists are the stylesheet's, escaped ones included.
      const compiler = await compile(text(withFiles, "developer/input.css"), packaged);

      // Tailwind's package writes its own defaults' strings in double quotes, the files the app
      // bundles in single: the same CSS.
      const same = (code: string) => code.replaceAll("'", '"').replace(/\s+/g, " ").trim();
      expect(same(compiler.build([]))).toBe(same(css(withFiles)));
      expect(text(withFiles, "developer/input.css")).toContain(
        '@source inline("[&::-webkit-details-marker]:hidden");',
      );
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: shared sections (F-ED-23, 3.3)", () => {
  it(
    "writes each copy inline, as its section, a second copy on a page with anchors of its own",
    async () => {
      const site = createSite({
        name: "Bakery",
        language: "en",
        homeTitle: "Home",
        notFoundTitle: "Page not found",
      });
      const hoursId = "shared-hours" as SharedSectionId;
      const shared = {
        [hoursId]: {
          id: hoursId,
          name: "Opening hours",
          section: {
            type: "Section",
            props: {
              id: "hours",
              contentWidth: "medium",
              advanced: { anchorId: "opening-hours" },
              content: [{ type: "Heading", props: { id: "title", text: "Open every day" } }],
            },
          },
        },
      };
      const [home, notFound] = Object.values(site.pages);
      if (home === undefined || notFound === undefined) throw new Error("No pages");
      const copies = (count: number) => {
        const content: NodeDoc[] = [];
        for (let made = 0; made < count; made++) {
          content.push(newSharedCopy(content, hoursId, shared, site.layout) as NodeDoc);
        }
        return content;
      };
      const withCopies = {
        ...site,
        sharedSections: shared,
        pages: {
          [home.id]: { ...home, doc: { ...home.doc, content: copies(2) } },
          [notFound.id]: { ...notFound, doc: { ...notFound.doc, content: copies(1) } },
        },
      };

      const exported = await buildSite(
        siteToSnapshot(withCopies, new Map()),
        siteLibrary,
        resources,
      );

      await expect(text(exported, "index.html")).toMatchFileSnapshot(
        "golden/shared-sections/index.html",
      );
      await expect(text(exported, "404.html")).toMatchFileSnapshot(
        "golden/shared-sections/404.html",
      );
      expect(text(exported, "index.html")).toContain('id="opening-hours"');
      expect(text(exported, "index.html")).toContain('id="opening-hours-2"');
      expect(text(exported, "index.html")).not.toContain("SharedSectionCopy");
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: section backgrounds (2.26)", () => {
  it(
    "draws a section's background image as a responsive picture, its classes in the stylesheet",
    async () => {
      const base = sampleSite();
      const [home, ...rest] = base.pages;
      if (home === undefined) throw new Error("no home page");
      const story: NodeDoc = {
        type: "TextSection",
        props: {
          id: "story",
          title: "Our story",
          backgroundImage: { mediaId: "hero-photo" },
          overlay: "60",
          overlayColor: "neutral",
        },
      };
      const site: SiteSnapshot = {
        ...base,
        pages: [{ ...home, doc: { ...home.doc, content: [...home.doc.content, story] } }, ...rest],
      };

      const exported = await buildSite(site, siteLibrary, resources);

      const page = text(exported, "index.html");
      expect(page).toContain('sizes="100vw"');
      expect(page).toContain(
        '<source type="image/webp" srcSet="assets/img/hero-640.webp 640w, assets/img/hero-1280.webp 1280w, assets/img/hero-1600.webp 1600w" sizes="100vw" />',
      );
      expect(page).toContain("bg-neutral/60");
      expect(page).not.toContain("background-image");
      const css = text(exported, fileNamed(exported, /^assets\/css\//));
      for (const name of ["isolate", "-z-10", "text-neutral-content", String.raw`bg-neutral\/60`]) {
        expect(css, name).toContain(`.${name}`);
      }
      // Only the sample's Newsletter without its form address (3.7).
      expect(exported.report.warnings).toEqual([
        { code: "form-unset", page: "about", detail: "noAddress" },
      ]);
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: pictures across the window at 2560 px (#2812)", () => {
  // Low, so its files are quick to make.
  const photo = (width: number) => ({
    id: "banner",
    name: "banner",
    mimeType: "image/png" as const,
    data: blackPng(width, 200),
  });
  const across: NodeDoc = {
    type: "TextSection",
    props: { id: "across", title: "Our story", backgroundImage: { mediaId: "banner" } },
  };
  const beside: NodeDoc = {
    type: "TextImage",
    props: { id: "beside", title: "Our shop", image: { mediaId: "banner" } },
  };
  /** A site with `content` on its home page, on one in a folder and on the "Page not found" page. */
  const threePagesOf = (content: readonly NodeDoc[], width = 3000): SiteSnapshot => {
    const base = sampleSite();
    const [home] = base.pages;
    if (home === undefined) throw new Error("no home page");
    const page = (path: string) => ({
      ...home,
      id: path.replace("/", "-"),
      path,
      doc: { root: { props: {} }, content: content.map((node) => ({ ...node })) },
    });
    return {
      ...base,
      media: [photo(width)],
      documents: [],
      pages: ["index", "news/first", "404"].map(page),
    };
  };
  const picturesOf = (site: BuiltSite) =>
    [...site.files.keys()].filter((path) => path.startsWith("assets/img/"));
  /** Every picture file `path`'s HTML names, from the site's root. */
  const namedBy = (site: BuiltSite, path: string, notFoundRoot = "/") =>
    [...text(site, path).matchAll(/(?:\.\.\/|\/)*(assets\/img\/[^\s"',]+)/g)].map(([url, file]) => {
      // As a browser resolves it: up a folder from a page in one, from the root on the 404 page.
      expect(url, path).toBe(
        `${path === "404.html" ? notFoundRoot : path.includes("/") ? "../" : ""}${file}`,
      );
      return file ?? "";
    });

  it(
    "makes the wider file for the picture across the window, which only that picture offers",
    async () => {
      const site = await buildSite(threePagesOf([across, beside]), siteLibrary, nothingKept);

      expect(picturesOf(site)).toEqual(
        [1280, 1920, 2560, 640].flatMap((width) =>
          ["jpg", "webp"].map((extension) => `assets/img/banner-${width}.${extension}`),
        ),
      );
      for (const path of ["index.html", "news/first.html", "404.html"]) {
        const named = namedBy(site, path);
        for (const file of named) expect(site.files.has(file), `${path}: ${file}`).toBe(true);
        expect(named).toContain("assets/img/banner-2560.webp");
        const [, beside] = text(site, path).match(/<picture>.*?<\/picture>/gs) ?? [];
        expect(beside).toContain("banner-1920.webp");
        expect(beside).not.toContain("banner-2560");
      }
    },
    scaledTestTimeout(60_000),
  );

  it.each([
    ["shown only beside text", [beside], 3000],
    ["no wider than 1920 px", [across], 1920],
  ] as const)(
    "makes no wider file for a picture %s",
    async (_name, content, width) => {
      const site = await buildSite(threePagesOf(content, width), siteLibrary, nothingKept);

      expect(Math.max(...picturesOf(site).map((path) => Number(/-(\d+)\./.exec(path)?.[1])))).toBe(
        1920,
      );
    },
    scaledTestTimeout(60_000),
  );

  it.each([
    ["an export after a preview", ["preview", "export", "export"]],
    ["a preview after an export", ["export", "preview", "export"]],
    ["a publish after a preview", ["preview", "publish"]],
  ] as const)(
    "leaves the file out of a preview, its page and its files, and never out of %s",
    async (_name, modes) => {
      const { data, ...named } = photo(3000);
      const hash = sha256(data);
      const site = { ...threePagesOf([across]), media: [{ ...named, hash }] };
      const reads: string[] = [];
      let mode: BuildMode = "export";
      const stored: PipelineResources = {
        ...nothingKept,
        readMedia: async (asked) => {
          reads.push(mode);
          return asked === hash ? { data, mime: "image/png" } : undefined;
        },
      };
      // One pipeline for all of them, as an open site has: its caches are what could mix them up.
      const pipeline = createPipeline();
      const alone = await buildSite(site, siteLibrary, stored);
      reads.length = 0;

      for (mode of modes) {
        let built: BuiltSite | undefined;
        for await (const event of pipeline.build(site, siteLibrary, stored, { mode })) {
          if (event.stage === "done") built = event.site;
        }
        if (built === undefined) throw new Error("The build didn't finish");
        const files = picturesOf(built);
        for (const path of ["index.html", "news/first.html", "404.html"]) {
          // What a page offers is what the site has: neither without the other.
          // A preview is served below a path of its own, so its "Page not found" page starts there.
          const named = namedBy(built, path, mode === "preview" ? "" : "/");
          expect(new Set(named), `${mode}: ${path}`).toEqual(new Set(files));
        }
        expect(files, mode).toEqual(
          mode === "preview"
            ? picturesOf(alone).filter((path) => !path.includes("-2560."))
            : picturesOf(alone),
        );
        for (const path of files)
          expect(built.files.get(path), path).toEqual(alone.files.get(path));
      }
      // Its other widths are made once, whichever build is first, and this one once more after.
      const [first, ...others] = modes;
      expect(reads).toEqual(first === "preview" ? [first, others[0]] : [first, first]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "comes once the pages are drawn and before the site's other files, and can be cancelled there",
    async () => {
      const site = threePagesOf([across]);
      const events: BuildEvent[] = [];
      await buildSite(site, siteLibrary, nothingKept, {
        onProgress: (event) => events.push(event),
      });
      expect(events.map(({ stage }) => stage)).toEqual([
        "images",
        "pages",
        "pages",
        "pages",
        "images",
        "styles",
        "fonts",
      ]);
      expect(events[4]).toEqual({ stage: "images", done: 0, total: 1 });

      const stop = new AbortController();
      const seen: BuildEvent[] = [];
      const cancelled = buildSite(site, siteLibrary, nothingKept, {
        signal: stop.signal,
        onProgress: (event) => {
          seen.push(event);
          if (event.stage === "pages" && event.done === 2) stop.abort();
        },
      });
      await expect(cancelled).rejects.toMatchObject({ code: "cancelled" });
      expect(seen.at(-1)?.stage).toBe("pages");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "fails, naming the picture, when its original has gone since its other files were kept",
    async () => {
      const { data, ...named } = photo(3000);
      const site = { ...threePagesOf([across]), media: [{ ...named, hash: sha256(data) }] };
      const { cache: imageCache, entries } = memoryCache();
      const readMedia = async () => ({ data, mime: "image/png" });
      await buildSite(site, siteLibrary, { ...nothingKept, readMedia, imageCache });
      for (const key of entries.keys()) if (key.includes("/2560.")) entries.delete(key);

      const gone = { ...nothingKept, readMedia: async () => undefined, imageCache };

      await expect(buildSite(site, siteLibrary, gone)).rejects.toMatchObject({
        code: "unreadable-image",
        image: "banner",
      });

      // Cancelled as it reads the picture: cancelled, not a picture to mend.
      const stop = new AbortController();
      const stopping = {
        ...gone,
        readMedia: async () => {
          stop.abort();
          return undefined;
        },
      };
      await expect(
        buildSite(site, siteLibrary, stopping, { signal: stop.signal }),
      ).rejects.toMatchObject({ code: "cancelled" });
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: a page shorter than the window (#2809)", () => {
  const section = (id: string, props: Record<string, unknown> = {}) => ({
    type: "TextSection",
    props: { id, title: "Our story", text: "<p>Since 1998.</p>", ...props },
  });
  /** sampleSite's home page alone, holding `content`, with a centred Header, no `flex-1` in it. */
  const siteOf = (content: NodeDoc[], striped = false): SiteSnapshot => {
    const base = sampleSite();
    const [home] = base.pages;
    if (home === undefined) throw new Error("No home page");
    return {
      ...base,
      theme: {
        ...DEFAULT_THEME,
        preset: "styled",
        sections: { rhythm: striped ? "alternating" : "plain" },
      },
      layout: {
        header: [{ type: "Header", props: { id: "header", siteName: "Rosa", variant: "centred" } }],
        footer: base.layout.footer,
      },
      pages: [{ ...home, doc: { root: { props: {} }, content } }],
    };
  };
  const PLAIN = '<main id="main" class="flex-1">';
  const COLUMN = '<main id="main" class="flex flex-1 flex-col">';

  it(
    "makes main a column only for a page that ends in a coloured or a striped section",
    async () => {
      const [a, b] = [section("a"), section("b")];
      const built = async (site: SiteSnapshot) => {
        const exported = await buildSite(site, siteLibrary, resources);
        return {
          html: text(exported, "index.html"),
          css: text(exported, fileNamed(exported, /^assets\/css\//)),
        };
      };
      const plain = await built(siteOf([a, b]));
      expect(plain.html).toContain(PLAIN);
      expect(plain.html).not.toContain("mt-auto");
      // The page template's own class, whatever the page's Header uses.
      expect(plain.css).toMatch(/\.flex-1 \{/);
      expect(plain.css).not.toMatch(/\.mt-auto \{/);

      const coloured = await built(siteOf([a, section("b", { colors: "inverse" })]));
      expect(coloured.html).toContain(COLUMN);
      expect(coloured.css).toMatch(/\.mt-auto \{/);

      const striped = await built(siteOf([a, b], true));
      expect(striped.html).toContain(COLUMN);
      expect(striped.html.match(/mt-auto/g)).toHaveLength(1);

      // The person's own margins, which a column changes: the page as it was.
      const css = "section { max-width: 60rem; margin: 0 auto; }";
      const style = `<style>${css}</style>`;
      const none = { css: "", js: "", head: "", bodyEnd: "" };
      const last = section("b", { colors: "inverse" });
      const holding: NodeDoc = {
        type: "Section",
        props: {
          id: "holding",
          content: [{ type: "CustomCode", props: { id: "own", code: style } }],
        },
      };
      const sites = [
        ...[{ css }, { head: style }, { bodyEnd: style }].map((code) => ({
          ...siteOf([a, last]),
          code: { ...none, ...code },
        })),
        siteOf([holding, last]),
      ];
      for (const site of sites) {
        const centred = await built(site);
        expect(centred.html).toContain(PLAIN);
        expect(centred.html).not.toContain("mt-auto");
      }
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: site files (3.5)", () => {
  const ADDRESS = "https://rosas.example";
  /** sampleSite with a "Page not found" page holding the home page's Hero, and `settings`. */
  function withNotFound(settings: SiteSnapshot["settings"] = {}): SiteSnapshot {
    const base = sampleSite();
    return {
      ...base,
      settings: { ...base.settings, ...settings },
      pages: [
        ...base.pages,
        {
          id: "lost",
          path: "404",
          title: "Page not found",
          hideFromNavigation: true,
          doc: { root: { props: {} }, content: base.pages[0]?.doc.content.slice(0, 1) ?? [] },
        },
      ],
    };
  }
  /** `snapshot` built as a preview builds it (3.2). */
  async function preview(snapshot: SiteSnapshot): Promise<BuiltSite> {
    const events = buildEvents(snapshot, siteLibrary, resources, { mode: "preview" });
    for (;;) {
      const next = await events.next();
      if (next.done === true) return next.value;
    }
  }

  it(
    "roots the 'Page not found' page's links and files at /, even with a web address (F-ED-20)",
    async () => {
      const result = await buildSite(
        withNotFound({ "address.url": `${ADDRESS}/` }),
        siteLibrary,
        resources,
      );
      const lost = text(result, "404.html");

      // At the site's root on whatever host serves it, as the web address may not point there yet.
      expect(lost).toMatch(/<link rel="stylesheet" href="\/assets\/css\/site\.[0-9a-f]{10}\.css">/);
      expect(lost).toContain('<a href="/index.html">Home</a>');
      expect(lost).toContain('src="/assets/img/hero-1600.jpg"');
      expect(lost).toContain('srcSet="/assets/img/hero-640.webp 640w');
      expect(lost).toContain('href="/about.html">About us</a>');
      expect(lost).not.toContain(`="${ADDRESS}`);
      expect(lost).toContain('<meta name="robots" content="noindex">');
      // Other pages keep relative links (X1), and the web address only in their canonical and og:url.
      const about = text(result, "about.html");
      expect(about).toContain('<a href="index.html">Home</a>');
      expect(about).toContain(`<link rel="canonical" href="${ADDRESS}/about.html">`);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "roots them at / without a web address too, and leaves them relative in a preview",
    async () => {
      const exported = text(await buildSite(withNotFound(), siteLibrary, resources), "404.html");
      const previewed = text(await preview(withNotFound()), "404.html");

      expect(exported).toMatch(
        /<link rel="stylesheet" href="\/assets\/css\/site\.[0-9a-f]{10}\.css">/,
      );
      expect(exported).toContain('<a href="/index.html">Home</a>');
      expect(exported).toContain('src="/assets/img/hero-1600.jpg"');
      expect(previewed).toContain('<a href="index.html">Home</a>');
      expect(previewed).toContain('src="assets/img/hero-1600.jpg"');
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes robots.txt, the sitemap with a web address, the manifest with icons, and the share tags",
    async () => {
      const base = withNotFound({ "address.url": ADDRESS });
      const site: SiteSnapshot = {
        ...base,
        icon: "hero-photo",
        search: {
          allowIndexing: true,
          includeSitemap: true,
          readableByAi: false,
          xHandle: "@rosasbakery",
        },
      };

      const result = await buildSite(site, siteLibrary, resources);

      expect(text(result, "robots.txt")).toContain(`Sitemap: ${ADDRESS}/sitemap.xml`);
      expect(text(result, "sitemap.xml")).toContain(`<loc>${ADDRESS}/about.html</loc>`);
      expect(text(result, "sitemap.xml")).not.toContain("404");
      expect(JSON.parse(text(result, "site.webmanifest")).icons).toHaveLength(3);
      const about = text(result, "about.html");
      expect(about).toContain(`<link rel="canonical" href="${ADDRESS}/about.html">`);
      expect(about).toContain('<meta name="twitter:site" content="@rosasbakery">');
      // After the favicon set's links (3.4).
      expect(about.indexOf('rel="apple-touch-icon"')).toBeLessThan(
        about.indexOf('rel="canonical"'),
      );
      expect(about).toContain('<link rel="manifest" href="site.webmanifest">');
    },
    scaledTestTimeout(60_000),
  );

  it(
    "keeps a page's old addresses working, out of the sitemap and never in a preview (#862)",
    async () => {
      const site: SiteSnapshot = {
        ...withNotFound({ "address.url": ADDRESS }),
        // A service that sends visitors to a thank-you page, which the export makes (3.7).
        formService: { kind: "formsubmit", email: "rosa@rosas.example" },
        redirects: [
          { from: "about-us.html", to: "about" },
          // The thank-you page the export adds (3.7) keeps its place.
          { from: "thank-you.html", to: "index" },
        ],
      };

      const result = await buildSite(site, siteLibrary, resources);

      expect(text(result, "about-us.html")).toContain('content="0; url=about.html"');
      expect(text(result, "_redirects")).toContain("/about-us.html /about.html 301!");
      expect(text(result, "sitemap.xml")).not.toContain("about-us");
      expect(text(result, "thank-you.html")).toContain("Thank you");
      // Named by its title wherever its path would do (#2286).
      expect(result.titles.get("thank-you")).toBe("Thank you");
      expect(text(result, "thank-you.html")).not.toContain("http-equiv");
      // No rule for it either: Netlify would send every form's visitors away from it.
      expect(text(result, "_redirects")).not.toContain("thank-you");

      const previewed = await preview(site);
      expect(previewed.files.has("about-us.html")).toBe(false);
      expect(previewed.files.has("_redirects")).toBe(false);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes no sitemap and no canonical address without a web address",
    async () => {
      const result = await buildSite(sampleSite(), siteLibrary, resources);

      expect(result.files.has("robots.txt")).toBe(true);
      expect(result.files.has("sitemap.xml")).toBe(false);
      expect(result.files.has("site.webmanifest")).toBe(false);
      expect(text(result, "index.html")).not.toContain("canonical");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "fills in {year} in every page's text, with no script (F-CM-8)",
    async () => {
      const base = sampleSite();
      const site: SiteSnapshot = {
        ...base,
        layout: {
          ...base.layout,
          footer: base.layout.footer.map((node) => ({
            ...node,
            props: { ...node.props, text: "© {year} Hightown" },
          })),
        },
      };

      const result = await buildSite(site, siteLibrary, resources, { year: 2031 });

      // The Thank you page hides the Footer.
      for (const page of ["index.html", "about.html"]) {
        expect(text(result, page)).toContain("© 2031 Hightown");
        expect(text(result, page)).not.toContain("{year}");
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "fills in {year} in what a component of the site's own draws from its text (#3137)",
    async () => {
      const card = testComponent("pricecard0000000");
      const props = { text: "© {year} Rosa's" };
      const drawings = drawnForBuild({
        [ownDrawingKey(card, props)]: { html: "<p>© {year} Rosa&#x27;s</p>" },
      });
      const site = siteWith([{ type: card.type, props: { id: "shown", ...props } }]);
      const library = withStoredComponents(siteLibrary, [card], drawings);

      const page = text(await buildSite(site, library, resources, { year: 2031 }), "index.html");
      expect(page).toMatch(/<p>© 2031 Rosa/);
      expect(page).not.toContain("{year}");
    },
    scaledTestTimeout(60_000),
  );

  describe("AI-readable copies (F-EX-5)", () => {
    const readable = (address?: string): SiteSnapshot => ({
      ...withNotFound(address === undefined ? {} : { "address.url": address }),
      search: {
        allowIndexing: true,
        includeSitemap: true,
        readableByAi: true,
        description: "Fresh bread and cakes in Hightown.",
      },
    });

    it(
      "writes llms.txt and a Markdown copy of each page, as the reviewed golden files",
      async () => {
        const result = await buildSite(readable(ADDRESS), siteLibrary, resources);

        await expect(text(result, "llms.txt")).toMatchFileSnapshot("golden/llms.txt");
        await expect(text(result, "index.md")).toMatchFileSnapshot("golden/index.md");
        await expect(text(result, "about.md")).toMatchFileSnapshot("golden/about.md");
        expect(result.files.has("thanks.md")).toBe(true);
        // Not the "Page not found" page.
        expect(result.files.has("404.md")).toBe(false);
      },
      scaledTestTimeout(60_000),
    );

    it(
      "links from the site's root without a web address",
      async () => {
        const result = await buildSite(readable(), siteLibrary, resources);

        expect(text(result, "llms.txt")).toContain("- [About us](/about.md)");
        expect(text(result, "index.md")).toContain("](/about.html)");
      },
      scaledTestTimeout(60_000),
    );

    it(
      "writes none when the setting is off, or in a preview",
      async () => {
        const off = await buildSite(
          {
            ...readable(ADDRESS),
            search: { allowIndexing: true, includeSitemap: true, readableByAi: false },
          },
          siteLibrary,
          resources,
        );
        const previewed = await preview(readable(ADDRESS));

        for (const result of [off, previewed]) {
          expect([...result.files.keys()].filter((path) => /\.md$|llms\.txt$/.test(path))).toEqual(
            [],
          );
        }
      },
      scaledTestTimeout(60_000),
    );
  });
});

describe("buildSite: draft pages and elements that aren't published (G37, UX-23, #864)", () => {
  it(
    "leaves out a draft page, its menu item, the links to it and a Don't publish element",
    async () => {
      const site = createSite({
        name: "Bakery",
        language: "en",
        homeTitle: "Home",
        notFoundTitle: "Page not found",
        layout: starterLayout("Bakery"),
        homeDoc: {
          root: { props: {} },
          content: [
            { type: "Heading", props: { id: "welcome", text: "Welcome in" } },
            { type: "Heading", props: { id: "secret", text: "Not yet announced", hidden: true } },
            {
              type: "Heading",
              props: { id: "banner", text: "Out of the way", editorHidden: true },
            },
            {
              type: "Button",
              props: {
                id: "to-winter",
                label: "Winter menu",
                link: { kind: "page", pageId: "winter" },
              },
            },
          ],
        },
      });
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("No home page");
      for (const [id, title, draft] of [
        ["about", "About us", false],
        ["winter", "Winter menu", true],
      ] as const) {
        site.pages[id as PageId] = {
          ...home,
          id: id as PageId,
          slug: id,
          title,
          settings: { ...home.settings, ...(draft ? { draft } : {}) },
          doc: {
            root: { props: {} },
            content: [{ type: "Heading", props: { id: `${id}-title`, text: title } }],
          },
        };
        site.pageOrder.push(id as PageId);
        site.menu.items.push({
          id: id as MenuItemId,
          kind: "page",
          pageId: id as PageId,
          hidden: false,
        });
      }
      const address = "https://rosas.example";
      site.settings.address.url = address;

      const exported = await buildSite(siteSnapshotFor(site, siteLibrary), siteLibrary, resources);
      const index = text(exported, "index.html");

      expect([...exported.files.keys()].filter((path) => path.endsWith(".html")).sort()).toEqual([
        "404.html",
        "about.html",
        "index.html",
      ]);
      expect(text(exported, "sitemap.xml")).toContain(`<loc>${address}/about.html</loc>`);
      expect(text(exported, "sitemap.xml")).not.toContain("winter");
      // Its menu item and the Button's link go, as a link to a page that isn't there does.
      expect(index).toContain('<a href="about.html">About us</a>');
      expect(index).not.toContain("winter");
      // Not published: left out, with no badge. Hidden while editing: on the canvas only, so
      // exported.
      expect(index).toContain("Welcome in");
      expect(index).not.toContain("Not yet announced");
      for (const badge of UNPUBLISHED_BADGE) expect(index).not.toContain(badge);
      expect(index).toContain("Out of the way");
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: notes on elements (UX-17, #868)", () => {
  it(
    "never writes a note, in any file it builds",
    async () => {
      const base = sampleSite();
      const [home, ...rest] = base.pages;
      if (home === undefined) throw new Error("no home page");
      const NOTE = "Swap this photo before launch, the client hates it";
      const noted = (nodes: readonly NodeDoc[]): NodeDoc[] =>
        nodes.map((node) => ({ ...node, props: { ...node.props, note: NOTE } }));
      const site: SiteSnapshot = {
        ...base,
        layout: { header: noted(base.layout.header), footer: noted(base.layout.footer) },
        pages: [{ ...home, doc: { ...home.doc, content: noted(home.doc.content) } }, ...rest],
      };

      const exported = await buildSite(site, siteLibrary, resources);

      for (const [path, bytes] of exported.files) {
        expect(new TextDecoder().decode(bytes), path).not.toContain("client hates it");
      }
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: a Blog's posts (6.10a, ADR 0025)", () => {
  it(
    "writes each post in the Blog's folder, inside its design, showing its fields",
    async () => {
      const base = sampleSite();
      const design: NodeDoc[] = [
        {
          type: "Heading",
          props: { id: "post-title", text: "Title", bindings: { text: "item.title" } },
        },
        { type: "Text", props: { id: "post-date", text: "Date", bindings: { text: "item.date" } } },
        { type: "Image", props: { id: "post-picture", bindings: { image: "item.picture" } } },
        {
          type: "Text",
          props: { id: "post-summary", text: "Summary", bindings: { text: "item.summary" } },
        },
      ];
      const site: SiteSnapshot = {
        ...base,
        pages: [
          ...base.pages,
          {
            id: "spring",
            path: "blog/spring-opening",
            title: "Spring opening",
            item: {
              values: {
                title: { kind: "text", text: "Spring opening" },
                date: { kind: "date", date: "2026-11-10" },
                picture: { kind: "image", mediaId: "hero-photo" as MediaId },
              },
            },
            doc: {
              root: { props: {} },
              content: [
                ...design,
                { type: "Text", props: { id: "post-body", text: "We open on Saturday." } },
              ],
            },
          },
        ],
      };

      const exported = await buildSite(site, siteLibrary, resources);
      const html = text(exported, "blog/spring-opening.html");

      expect(html).toContain("Spring opening</h2>");
      expect(html).toContain('<time dateTime="2026-11-10">10 November 2026</time>');
      expect(html).toContain('src="../assets/img/hero-1600.jpg"');
      expect(html).toContain("We open on Saturday.");
      // An empty field shows nothing: no own text in its place.
      expect(html).not.toContain("Summary");
      // Described to search engines as a post, from its fields, readable (5.14, CC-6).
      expect(html).toContain('<script type="application/ld+json">\n{\n  "@context"');
      expect(html).toContain('"@type": "BlogPosting",\n  "headline": "Spring opening"');
      expect(html).toContain('"datePublished": "2026-11-10"');
      // Out of a menu that doesn't list it: the Blog lists its posts.
      expect(text(exported, "index.html")).not.toContain("spring-opening");

      // Put in an edited menu by hand, the post is in the Header on every page (#935 review).
      const listed = await buildSite(
        {
          ...site,
          menu: {
            follows: "custom",
            items: [
              ...(base.menu?.items ?? []),
              {
                id: "spring-item" as MenuItemId,
                kind: "page",
                pageId: "spring" as PageId,
                hidden: false,
              },
            ],
          },
        },
        siteLibrary,
        resources,
      );
      expect(text(listed, "index.html")).toContain('href="blog/spring-opening.html"');
      expect(text(listed, "blog/spring-opening.html")).toContain(
        '<a href="../blog/spring-opening.html" aria-current="page">Spring opening</a>',
      );
    },
    scaledTestTimeout(60_000),
  );
});

describe("buildSite: a Blog's own pages and feed (6.10b)", () => {
  /** The sample site with a Blog of `count` posts, newest first, every other one tagged News. */
  function withBlog(count: number, address?: string): SiteSnapshot {
    const base = sampleSite();
    const items = Array.from({ length: count }, (_, index) => {
      const n = index + 1;
      return {
        pageId: `post-${n}`,
        path: `blog/post-${n}`,
        values: {
          title: { kind: "text" as const, text: `Post ${n} <news>` },
          date: { kind: "date" as const, date: `2026-01-${String(28 - n).padStart(2, "0")}` },
          summary: { kind: "text" as const, text: `About ${n}` },
          ...(n % 2 === 1
            ? {
                tags: {
                  kind: "tags" as const,
                  tags: [{ name: "News & views", path: "blog/tag/news-views" }],
                },
              }
            : {}),
        },
      };
    });
    return {
      ...base,
      ...(address === undefined ? {} : { settings: { ...base.settings, "address.url": address } }),
      pages: [
        ...base.pages,
        ...items.map((item) => ({
          id: item.pageId,
          path: item.path,
          title: item.values.title.text,
          item: { values: item.values },
          doc: { root: { props: {} }, content: [] },
        })),
      ],
      collections: [{ id: "blog", name: "Blog", folder: "blog", items }],
    };
  }

  it(
    "lists the posts ten a page, newest first, with pages for older ones and each tag",
    async () => {
      const exported = await buildSite(withBlog(23), siteLibrary, resources);
      const index = text(exported, "blog/index.html");
      const second = text(exported, "blog/page/2.html");

      expect([...exported.files.keys()]).toEqual(
        expect.arrayContaining(["blog/index.html", "blog/page/2.html", "blog/page/3.html"]),
      );
      expect(exported.files.has("blog/page/4.html")).toBe(false);
      expect(index).toContain("<title>Blog | Rosa's Bakery</title>");
      // Its pages' own titles, for what names them by path (#2286).
      expect(exported.titles.get("blog/page/2")).toBe("Blog, page 2");
      expect(exported.titles.get("blog/tag/news-views")).toBe("Posts tagged 'News & views'");
      expect(exported.titles.get("index")).toBe("Home");
      expect(index).toContain('href="../blog/post-1.html"');
      expect(index).toContain("Post 1 &lt;news&gt;");
      expect(index).not.toContain("Post 11 ");
      expect(index).toContain('href="../blog/page/2.html" class="link" rel="next"');
      expect(second).toContain("Post 11 &lt;news&gt;");
      expect(second).toContain('href="../../blog/index.html" class="link" rel="prev"');
      // The site's Header and Footer around it, as on every page.
      expect(index).toContain("site-header");

      const tag = text(exported, "blog/tag/news-views.html");
      expect(tag).toContain("Posts tagged &#x27;News &amp; views&#x27;");
      expect(tag).toContain("Post 23 &lt;news&gt;");
      expect(tag).not.toContain("Post 2 &lt;news&gt;");
      // Built without a web address: no feed, and no link to one.
      expect(exported.files.has("blog/feed.xml")).toBe(false);
      expect(index).not.toContain("application/rss+xml");
      expect(exported.report.warnings.filter((each) => each.code === "broken-link")).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "shares each post by its own whole address, and has no share buttons without a web address (6.17b)",
    async () => {
      /** The Blog's posts with Share buttons, as a new Blog's design has them. */
      const sharing = (site: SiteSnapshot): SiteSnapshot => ({
        ...site,
        pages: site.pages.map((page) =>
          page.item === undefined
            ? page
            : {
                ...page,
                doc: {
                  root: { props: {} },
                  content: [{ type: "ShareButtons", props: { id: `${page.id}-share` } }],
                },
              },
        ),
      });
      const withAddress = await buildSite(
        sharing(withBlog(2, "https://rosas.example")),
        siteLibrary,
        resources,
      );
      const without = await buildSite(sharing(withBlog(2)), siteLibrary, resources);

      expect(text(withAddress, "blog/post-1.html")).toContain(
        `href="https://wa.me/?text=${encodeURIComponent("https://rosas.example/blog/post-1.html")}"`,
      );
      expect(text(withAddress, "blog/post-2.html")).toContain(
        `href="mailto:?body=${encodeURIComponent("https://rosas.example/blog/post-2.html")}"`,
      );
      expect(text(without, "blog/post-1.html")).not.toContain("site-share-buttons");
      expect(text(without, "blog/post-1.html")).not.toContain("wa.me");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "exports each post's picture for Latest posts' cards, though no design shows it (#939 review)",
    async () => {
      const base = withBlog(2);
      const [blog] = base.collections ?? [];
      if (blog === undefined) throw new Error("no blog");
      // A picture of their own, which nothing but the cards shows.
      const picture = { kind: "image" as const, mediaId: "post-photo" as MediaId };
      const hero = base.media.find((item) => item.id === "hero-photo");
      if (hero === undefined) throw new Error("no photo");
      const site: SiteSnapshot = {
        ...base,
        media: [...base.media, { ...hero, id: "post-photo", name: "post-photo" }],
        // Only the home page shows anything of the pictures: Latest posts' cards.
        pages: base.pages.map((page) =>
          page.path === "index"
            ? {
                ...page,
                doc: {
                  ...page.doc,
                  content: [
                    {
                      type: "LatestPosts",
                      props: { ...siteLibrary.components.LatestPosts?.defaults, id: "latest" },
                    },
                  ],
                },
              }
            : page.item === undefined
              ? page
              : { ...page, item: { values: { ...page.item.values, picture } } },
        ),
        collections: [
          {
            ...blog,
            items: blog.items.map((item) => ({ ...item, values: { ...item.values, picture } })),
          },
        ],
      };

      const exported = await buildSite(site, siteLibrary, resources);

      expect(text(exported, "index.html")).toContain('src="assets/img/post-photo-1600.jpg"');
      expect(text(exported, "blog/index.html")).toContain(
        'src="../assets/img/post-photo-1600.jpg"',
      );
      // In WebP too, at the width it shows in a card, three across: 384 px, widened for its 16:10 (#2558).
      expect(text(exported, "index.html")).toMatch(
        /<source type="image\/webp" srcSet="assets\/img\/post-photo-640\.webp 640w, [^"]*" sizes="\(min-width: 1024px\) min\(410px, 36vw\), /,
      );
      expect(exported.report.warnings.filter((each) => each.code === "missing-image")).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "reads, for a page's picture, only the pictures of the posts it lists (#2129)",
    async () => {
      const base = withBlog(4);
      const [blog] = base.collections ?? [];
      const hero = base.media.find((item) => item.id === "hero-photo");
      if (blog === undefined || hero === undefined) throw new Error("no blog or photo");
      // Each post a picture of its own, which only Latest posts' cards show.
      const pictureOfPost = (pageId: string) => ({
        kind: "image" as const,
        mediaId: `photo-${pageId}` as MediaId,
      });
      const site: SiteSnapshot = {
        ...base,
        media: [
          ...base.media,
          ...blog.items.map((item) => ({
            ...hero,
            id: `photo-${item.pageId}`,
            name: `photo-${item.pageId}`,
          })),
        ],
        // The home page lists the newest three.
        pages: base.pages.map((page) =>
          page.path === "index"
            ? {
                ...page,
                doc: {
                  ...page.doc,
                  content: [
                    {
                      type: "LatestPosts",
                      props: { ...siteLibrary.components.LatestPosts?.defaults, id: "latest" },
                    },
                  ],
                },
              }
            : page,
        ),
        collections: [
          {
            ...blog,
            items: blog.items.map((item) => ({
              ...item,
              values: { ...item.values, picture: pictureOfPost(item.pageId) },
            })),
          },
        ],
      };
      const postPictures = (built: BuiltSite) =>
        [...built.files.keys()].filter((path) => path.startsWith("assets/img/photo-"));

      expect(postPictures(await pictureOf(site, "index"))).toEqual([
        "assets/img/photo-post-1-1600.jpg",
        "assets/img/photo-post-2-1600.jpg",
        "assets/img/photo-post-3-1600.jpg",
      ]);
      // A page that lists none reads none; the Blog's own first page, all four.
      expect(postPictures(await pictureOf(site, "about"))).toEqual([]);
      expect(postPictures(await pictureOf(site, "blog/index"))).toHaveLength(4);
      // The export still has every post's picture, for the Blog's own pages.
      const exported = await buildSite(site, siteLibrary, resources);
      expect(
        [...exported.files.keys()].filter((path) =>
          /^assets\/img\/photo-post-4-\d+\.jpg$/.test(path),
        ),
      ).not.toEqual([]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "links a menu item and a Button to the Blog's own page, from a page in a folder too (#940)",
    async () => {
      const base = withBlog(2);
      const list = { kind: "list" as const, collectionId: "blog" as CollectionId };
      const site: SiteSnapshot = {
        ...base,
        menu: {
          follows: "custom",
          items: [
            ...(base.menu?.items ?? []),
            {
              id: "blog-item" as MenuItemId,
              kind: "link",
              label: "News",
              link: list,
              hidden: false,
            },
          ],
        },
        pages: [
          ...base.pages,
          {
            id: "cakes",
            path: "services/cakes",
            title: "Cakes",
            doc: {
              root: { props: {} },
              content: [
                { type: "Button", props: { id: "to-blog", label: "Our news", link: list } },
              ],
            },
          },
        ],
      };

      const exported = await buildSite(site, siteLibrary, resources);
      const cakes = text(exported, "services/cakes.html");

      expect(text(exported, "index.html")).toContain('<a href="blog/index.html">News</a>');
      expect(cakes).toContain('href="../blog/index.html">Our news</a>');
      expect(cakes).toContain('<a href="../blog/index.html">News</a>');
      // On the Blog's own page, its menu item is the current page's.
      expect(text(exported, "blog/index.html")).toContain(
        '<a href="../blog/index.html" aria-current="page">News</a>',
      );
      expect(exported.report.warnings.filter((each) => each.code === "broken-link")).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes the feed with the web address, and links it from every page",
    async () => {
      const exported = await buildSite(
        withBlog(2, "https://rosas.example"),
        siteLibrary,
        resources,
      );
      const feed = text(exported, "blog/feed.xml");

      expect(feed).toContain('<rss version="2.0"');
      expect(feed).toContain("<title>Blog | Rosa's Bakery</title>");
      expect(feed).toContain("<link>https://rosas.example/blog/index.html</link>");
      expect(feed).toContain("<title>Post 1 &lt;news&gt;</title>");
      expect(feed).toContain("<link>https://rosas.example/blog/post-1.html</link>");
      expect(feed).toContain("<pubDate>Tue, 27 Jan 2026 00:00:00 GMT</pubDate>");
      expect(feed).toContain("<description>About 1</description>");
      expect(feed.indexOf("Post 1 ")).toBeLessThan(feed.indexOf("Post 2 "));
      expect(text(exported, "index.html")).toContain(
        '<link rel="alternate" type="application/rss+xml" title="Blog" href="blog/feed.xml">',
      );
      expect(text(exported, "blog/post-1.html")).toContain('href="../blog/feed.xml"');
    },
    scaledTestTimeout(60_000),
  );

  it(
    "sends a moved Blog's old list and tag addresses on to its own pages, never over a page (#942)",
    async () => {
      const base = withBlog(12);
      const [blog] = base.collections ?? [];
      if (blog === undefined) throw new Error("no blog");
      const home = base.pages.find((page) => page.path === "index");
      if (home === undefined) throw new Error("no home page");
      const site: SiteSnapshot = {
        ...base,
        // A page at one of the old addresses, which keeps it.
        pages: [...base.pages, { ...home, id: "journal-home", path: "journal/index" }],
        collections: [{ ...blog, formerFolders: ["journal", "news"] }],
      };

      const exported = await buildSite(site, siteLibrary, resources);

      const moved = text(exported, "news/page/2.html");
      expect(moved).toContain(
        '<meta http-equiv="refresh" content="0; url=../../blog/page/2.html">',
      );
      // Named by the page it goes to.
      expect(moved).toContain("<title>Blog");
      expect(text(exported, "news/index.html")).toContain("url=../blog/index.html");
      expect(text(exported, "news/tag/news-views.html")).toContain(
        "url=../../blog/tag/news-views.html",
      );
      expect(text(exported, "journal/page/2.html")).toContain("url=../../blog/page/2.html");
      expect(text(exported, "journal/index.html")).not.toContain("http-equiv");
      // No feed to send on, and Netlify's rules too.
      expect(exported.files.has("news/feed.xml")).toBe(false);
      const rules = text(exported, "_redirects");
      expect(rules).toContain("/news/index.html /blog/index.html 301!");
      expect(rules).not.toContain("/journal/index.html");
    },
    scaledTestTimeout(60_000),
  );
});
