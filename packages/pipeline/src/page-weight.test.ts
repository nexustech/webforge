import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { DEFAULT_THEME, type PageWeight, siteWeightsSchema, type Theme } from "@webforge/model";
import { describe, expect, it } from "vitest";
import type { BuildWarning } from "./export-context.js";
import { siteWeights } from "./page-weight.js";

const text = new TextEncoder();
const bytes = (count: number) => new Uint8Array(randomBytes(count));

const LATIN = "U+0000-00FF, U+2019";
const LATIN_EXT = "U+0100-02BA, U+1E??";

/** An `@font-face` as the site's stylesheet has it. */
const face = (file: string, family: string, range: string, style = "normal") => `@font-face {
  font-family: "${family}";
  font-style: ${style};
  font-weight: 400 700;
  font-display: swap;
  src: url("../fonts/${file}") format("woff2");
  unicode-range: ${range};
}`;

const SITE_CSS = [
  face("lora-latin.woff2", "Lora", LATIN),
  face("lora-ext.woff2", "Lora", LATIN_EXT),
  face("lora-italic.woff2", "Lora", LATIN, "italic"),
  face("inter-latin.woff2", "Inter", LATIN),
  face("inter-italic.woff2", "Inter", LATIN, "italic"),
  face("pacifico-italic.woff2", "Pacifico", LATIN, "italic"),
].join("\n");

const FONTS = {
  "assets/fonts/lora-latin.woff2": bytes(1000),
  "assets/fonts/lora-ext.woff2": bytes(2000),
  "assets/fonts/lora-italic.woff2": bytes(4000),
  "assets/fonts/inter-latin.woff2": bytes(8000),
  "assets/fonts/inter-italic.woff2": bytes(16_000),
  "assets/fonts/pacifico-italic.woff2": bytes(32_000),
};

const theme: Theme = {
  ...DEFAULT_THEME,
  fonts: {
    heading: { family: "Lora", fallback: "serif" },
    body: { family: "Inter", fallback: "sans-serif" },
    accent: { family: "Pacifico", fallback: "serif" },
  },
};
const MEDIA = [
  { id: "m1", name: "cakes" },
  { id: "m2", name: "shop-front" },
];

/** A page with the site's stylesheet and `body`. */
const pageOf = (body: string, { head = "", prefix = "" } = {}) =>
  `<!doctype html><html><head><title>Ż</title><link rel="stylesheet" href="${prefix}assets/css/site.1.css">${head}</head><body>${body}</body></html>`;

/** A picture as the export writes one: React's names, WebP first, then JPEG. */
const picture = (name: string, image = 'loading="lazy"', sizes = "100vw", prefix = "") =>
  `<picture><source type="image/webp" srcSet="${prefix}assets/img/${name}-640.webp 640w, ${prefix}assets/img/${name}-1280.webp 1280w" sizes="${sizes}" /><img src="${prefix}assets/img/${name}-1280.jpg" srcSet="${prefix}assets/img/${name}-640.jpg 640w" sizes="${sizes}" ${image} /></picture>`;

const PICTURES = Object.fromEntries(
  MEDIA.flatMap(({ name }, at) =>
    [640, 1280].flatMap((width) => [
      [`assets/img/${name}-${width}.webp`, bytes(width * 10 * (at + 1))],
      [`assets/img/${name}-${width}.jpg`, bytes(width * 50)],
    ]),
  ),
);

/** What a site of `files`, with its stylesheet, fonts and pictures, weighs. */
function weigh(files: Record<string, string | Uint8Array>, warnings: readonly BuildWarning[] = []) {
  const all = { "assets/css/site.1.css": SITE_CSS, ...FONTS, ...PICTURES, ...files };
  return siteWeights(
    {
      files: new Map(
        Object.entries(all).map(([path, data]) => [
          path,
          typeof data === "string" ? text.encode(data) : data,
        ]),
      ),
      shareImages: new Map(),
      icons: [],
      report: { pages: 1, files: 1, bytes: 1, warnings },
    },
    { media: MEDIA, theme },
  );
}

/** What one page with `body` weighs. */
function weighPage(
  body: string,
  {
    head,
    files = {},
  }: {
    head?: string | undefined;
    files?: Record<string, string | Uint8Array>;
  } = {},
): PageWeight {
  const [page] = weigh({ "index.html": pageOf(body, { head }), ...files }).pages;
  if (page === undefined) throw new Error("No page");
  return page;
}

/** The bytes `body` adds to a page with the same text and none of it, its HTML's own aside. */
function added(body: string, options: Parameters<typeof weighPage>[1] = {}): number {
  const htmlOf = (content: string) => gzipSync(pageOf(content, { head: options.head })).byteLength;
  const plain = weighPage("");
  return (
    weighPage(body, options).total - htmlOf(body) - (plain.total - gzipSync(pageOf("")).byteLength)
  );
}

describe("siteWeights (SEO-13, #2286)", () => {
  it("counts a page's HTML, stylesheets and scripts gzipped, each once", () => {
    const css = "p { color: red }\n".repeat(200);
    const script = "console.log('hello');\n".repeat(200);
    const html = pageOf("", {
      head: '<link rel="stylesheet" href="assets/css/custom.1.css"><script defer src="assets/js/webforge.1.js"></script><script defer src="assets/js/webforge.1.js"></script>',
    });
    const [page] = weigh({
      "index.html": html,
      "assets/css/custom.1.css": css,
      "assets/js/webforge.1.js": script,
    }).pages;
    const sent = [html, SITE_CSS, css, script].map((each) => gzipSync(each).byteLength);

    expect(page?.total).toBe(sent.reduce((sum, each) => sum + each, 0));
    // A deferred script doesn't hold up the first view.
    expect(page?.firstView.bytes).toBe((page?.total ?? 0) - (sent[3] ?? 0));
  });

  it("answers what its schema says, for each page by its path, an old address's left out", () => {
    const weights = weigh({
      "index.html": pageOf("Hello"),
      "blog/first.html": pageOf(picture("cakes", "", "100vw", "../"), { prefix: "../" }),
      "404.html": pageOf(picture("cakes", "", "100vw", "/"), { prefix: "/" }),
      "old.html": '<meta http-equiv="refresh" content="0; url=index.html">',
    });

    expect(siteWeightsSchema.parse(weights)).toEqual(weights);
    expect(weights.pages.map(({ path }) => path)).toEqual(["index", "blog/first", "404"]);
    for (const { path, largest } of weights.pages.slice(1)) {
      expect(largest, path).toEqual({ kind: "picture", bytes: 12_800, mediaId: "m1" });
    }
  });

  describe("fonts", () => {
    const fontsOf = (body: string) =>
      Object.fromEntries(weighPage(body).fonts.map(({ family, bytes: size }) => [family, size]));

    it("counts each file with a character the page shows, heaviest family first", () => {
      expect(weighPage("Hello").fonts).toEqual([
        { family: "Inter", bytes: 8000 },
        { family: "Lora", bytes: 1000 },
      ]);
      expect(fontsOf("Łódź")).toEqual({ Inter: 8000, Lora: 3000 });
      // A range with wildcards.
      expect(fontsOf("Ẁ")).toEqual({ Lora: 2000 });
    });

    it("leaves out what isn't drawn: a title, a script, a template", () => {
      // The page's title has a Ż.
      expect(fontsOf("<script>Ż</script><template>Ż</template><noscript>Ż</noscript>")).toEqual({});
    });

    it("reads a field's example text", () => {
      expect(fontsOf('<input placeholder="Żaneta">')).toEqual({ Inter: 8000, Lora: 3000 });
    });

    it("counts italics only where there are some, in the font of what they're in", () => {
      // The accent font has only italics here, and either can be in it.
      expect(fontsOf("Hello <em>there</em>")).toEqual({
        Inter: 24_000,
        Lora: 1000,
        Pacifico: 32_000,
      });
      expect(fontsOf("<h2>Hello <em>there</em></h2>")).toEqual({
        Inter: 8000,
        Lora: 5000,
        Pacifico: 32_000,
      });
    });

    it("counts no upright file for a letter that's only in italics (#2286)", () => {
      expect(fontsOf("Hello <h2>there <em>Ł</em></h2>")).toEqual({ Inter: 8000, Lora: 1000 });
      expect(fontsOf("Hello <h2>there Ł</h2>")).toEqual({ Inter: 8000, Lora: 3000 });
    });

    it("counts the upright file for italics in a font that has none of its own", () => {
      const css =
        face("lora-latin.woff2", "Lora", LATIN) + face("lora-ext.woff2", "Lora", LATIN_EXT);
      const slanted = weighPage("<h2><em>Ł</em></h2>", { files: { "assets/css/site.1.css": css } });
      expect(slanted.fonts).toEqual([{ family: "Lora", bytes: 2000 }]);
    });

    it("leaves italics out of the first view", () => {
      const upright = weighPage("Hello there");
      const italic = weighPage("Hello <em>there</em>");
      expect(Math.abs(italic.firstView.bytes - upright.firstView.bytes)).toBeLessThan(50);
      expect(italic.total - upright.total).toBeGreaterThan(40_000);
    });
  });

  describe("pictures", () => {
    it("counts the one WebP a phone picks, further down as later", () => {
      const page = weighPage(picture("cakes"));
      expect(added(picture("cakes"))).toBe(12_800);
      expect(page.later).toBe(12_800);
      expect(added(picture("cakes", "", "50vw"))).toBe(6400);
      expect(weighPage(picture("cakes", "")).later).toBe(0);
    });

    it("counts one shown twice once, and not as later when it loads at once too", () => {
      const twice = picture("cakes") + picture("cakes", 'loading="eager"');
      expect(added(twice)).toBe(12_800);
      expect(weighPage(twice).later).toBe(0);
    });

    it("counts both logos of a Header that swaps them", () => {
      expect(added(picture("cakes", "") + picture("shop-front", ""))).toBe(12_800 + 25_600);
    });

    it("counts a custom component's as any: by its sizes, or the full width without", () => {
      const own = (sizes: string) =>
        `<img srcset="assets/img/cakes-640.webp 640w, assets/img/cakes-1280.webp 1280w" ${sizes}>`;
      expect(added(own('sizes="10vw"'))).toBe(6400);
      expect(added(own(""))).toBe(12_800);
    });

    it("skips a source this phone can't show or isn't meant for", () => {
      const sources = (first: string) =>
        `<picture><source ${first} srcset="assets/img/cakes-640.jpg"><img src="assets/img/cakes-640.webp"></picture>`;
      expect(added(sources('type="image/jxl"'))).toBe(6400);
      expect(added(sources('media="(min-width: 768px)"'))).toBe(6400);
      expect(added(sources('media="(max-width: 767px)"'))).toBe(32_000);
    });

    it("counts a picture after a picture by its own file, not the one before's", () => {
      expect(added(`${picture("cakes", "")}<img src="assets/img/shop-front-640.webp">`)).toBe(
        12_800 + 12_800,
      );
    });

    it("has the first picture in the first view", () => {
      const early = picture("cakes", 'loading="eager" fetchPriority="high"');
      const plain = weighPage(`<section>${early}</section>${picture("shop-front")}`);
      expect(plain.firstView.largest).toEqual({ kind: "picture", bytes: 12_800, mediaId: "m1" });
      expect(plain.largest.mediaId).toBe("m2");
    });
  });

  describe("files kept with the site for its own code", () => {
    const kept = {
      "assets/vendor/dance.gif": bytes(700),
      "assets/vendor/film.mp4": bytes(9000),
      "assets/vendor/cover.jpg": bytes(300),
      "assets/vendor/hand.woff2": bytes(500),
    };
    const withKept = (body: string, head?: string) => added(body, { head, files: kept });

    it("counts a GIF whole, and one in a style", () => {
      expect(withKept('<img src="assets/vendor/dance.gif">')).toBe(700);
      expect(withKept(`<p style="background: url('assets/vendor/dance.gif')"></p>`)).toBe(700);
      expect(withKept("<style>p { background: url(assets/vendor/dance.gif) }</style>")).toBe(700);
    });

    it("counts a film only when it plays by itself, and its cover either way", () => {
      const film = (attributes: string) =>
        `<video ${attributes} poster="assets/vendor/cover.jpg"><source src="assets/vendor/film.mp4"><source src="assets/vendor/dance.gif"></video>`;
      expect(withKept(film("controls"))).toBe(300);
      expect(withKept(film("autoplay muted"))).toBe(9300);
      expect(withKept('<video autoplay src="assets/vendor/film.mp4"></video>')).toBe(9000);
      expect(withKept('<audio src="assets/vendor/film.mp4"></audio>')).toBe(0);
    });

    it("counts each file custom.css names once, whole", () => {
      const css =
        "@font-face { font-family: Hand; src: url(../vendor/hand.woff2) } p, b { background: url('../vendor/dance.gif') } i { background: url('../vendor/dance.gif') }";
      const page = weighPage("", {
        head: '<link rel="stylesheet" href="assets/css/custom.1.css">',
        files: { ...kept, "assets/css/custom.1.css": css },
      });
      const bare = weighPage("", {
        head: '<link rel="stylesheet" href="assets/css/custom.1.css">',
        files: { ...kept, "assets/css/custom.1.css": "" },
      });
      const code = gzipSync(css).byteLength - gzipSync("").byteLength;
      expect(page.total - bare.total - code).toBe(1200);
    });
  });

  it("counts nothing for a download, another website's file or a picture held in the page", () => {
    expect(
      added(
        '<a href="assets/img/cakes-1280.jpg" download></a><img src="https://example.com/a.png"><img src="//example.com/a.png"><img src="data:image/gif;base64,AA=="><iframe src="https://example.com/"></iframe>',
      ),
    ).toBe(0);
  });

  it("says how many items the build left out, those waiting for the owner apart", () => {
    const warning = (code: BuildWarning["code"]) => ({ code, page: "index", detail: "Rota" });
    const { leftOut } = weigh({ "index.html": pageOf("") }, [
      warning("item-untrusted"),
      warning("item-untrusted"),
      warning("item-faulty"),
      warning("broken-link"),
    ]);
    expect(leftOut).toEqual({ untrusted: 2, other: 1 });
  });
});
