import type { CodeLanguage } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  type AllowedFiles,
  canKeepCopy,
  cssResources,
  htmlResources,
  isAllowed,
  refusedFiles,
  scriptResources,
} from "./external.js";

describe("canKeepCopy (#1223)", () => {
  const url = "https://cdn.example.com/a";
  it.each([
    [url, "script", "html", true],
    [url, "font", "css", true],
    ["//cdn.example.com/a", "image", "html", true],
    // A whole page, an address that isn't secure, and one a script names, which stays as written.
    [url, "frame", "html", false],
    ["http://cdn.example.com/a", "image", "html", false],
    [url, "script", "javascript", false],
  ] as const)("%s, a %s in %s: %s", (address, kind, language, can) => {
    expect(canKeepCopy(address, kind, language)).toBe(can);
  });
});

describe("htmlResources (C8, 3.9)", () => {
  it("finds what the HTML loads from other websites, however it's quoted", () => {
    const html = `
      <script src="https://cdn.example.com/lib.js"></script>
      <link rel='stylesheet' href=https://fonts.example.com/css?family=Inter>
      <link rel="icon" href="//img.example.com/icon.png">
      <link rel="preload" as="font" href="https://fonts.example.com/inter.woff2">
      <img src="https://img.example.com/a.jpg" srcset="https://img.example.com/a-2x.jpg 2x, local.jpg 1x">
      <video src="https://media.example.com/clip.mp4" poster="https://img.example.com/poster.jpg"></video>
      <iframe src="https://maps.example.com/embed"></iframe>
      <div style="background: url('https://img.example.com/bg.png')"></div>
      <style>@import url("https://cdn.example.com/theme.css");</style>
      <script>loadScript("https://cdn.example.com/widget.js");</script>`;

    expect(htmlResources(html)).toEqual([
      { url: "https://cdn.example.com/lib.js", kind: "script" },
      { url: "https://fonts.example.com/css?family=Inter", kind: "style" },
      { url: "//img.example.com/icon.png", kind: "image" },
      { url: "https://fonts.example.com/inter.woff2", kind: "font" },
      { url: "https://img.example.com/a.jpg", kind: "image" },
      { url: "https://img.example.com/a-2x.jpg", kind: "image" },
      { url: "https://media.example.com/clip.mp4", kind: "media" },
      { url: "https://img.example.com/poster.jpg", kind: "image" },
      { url: "https://maps.example.com/embed", kind: "frame" },
      { url: "https://img.example.com/bg.png", kind: "image" },
      { url: "https://cdn.example.com/theme.css", kind: "style" },
      { url: "https://cdn.example.com/widget.js", kind: "script" },
    ]);
  });

  it("finds every kind of link and media element by what it loads", () => {
    const html = `
      <link rel="modulepreload" href="https://cdn.example.com/m.js">
      <link rel="prefetch" href="https://cdn.example.com/next.json">
      <link rel="preload" as="style" href="https://cdn.example.com/s.css">
      <link rel="apple-touch-icon" href="https://img.example.com/touch.png">
      <link rel="manifest" href="https://cdn.example.com/site.webmanifest">
      <link rel="alternate" href="https://example.com/feed.xml">
      <input type="image" src="https://img.example.com/go.png">
      <picture><source srcset="https://img.example.com/b.webp 1x"></picture>
      <audio><source src="https://media.example.com/song.mp3"><track src="https://media.example.com/t.vtt"></audio>
      <embed src="https://media.example.com/doc.pdf"><object data="https://media.example.com/o.swf"></object>
      <frame src="https://frames.example.com/f.html">`;

    expect(htmlResources(html)).toEqual([
      { url: "https://cdn.example.com/m.js", kind: "script" },
      { url: "https://cdn.example.com/next.json", kind: "other" },
      { url: "https://cdn.example.com/s.css", kind: "style" },
      { url: "https://img.example.com/touch.png", kind: "image" },
      { url: "https://cdn.example.com/site.webmanifest", kind: "other" },
      { url: "https://img.example.com/go.png", kind: "image" },
      { url: "https://img.example.com/b.webp", kind: "image" },
      { url: "https://media.example.com/song.mp3", kind: "media" },
      { url: "https://media.example.com/t.vtt", kind: "media" },
      { url: "https://media.example.com/doc.pdf", kind: "media" },
      { url: "https://media.example.com/o.swf", kind: "media" },
      { url: "https://frames.example.com/f.html", kind: "frame" },
    ]);
  });

  it("reads a tag to its end past a > in a quoted value", () => {
    const html = `<img alt="Price > £5" title='a > b' src="https://img.example.com/cake.jpg">`;

    expect(htmlResources(html)).toEqual([
      { url: "https://img.example.com/cake.jpg", kind: "image" },
    ]);
  });

  it("leaves out links, the site's own files, data and what's in comments", () => {
    const html = `
      <a href="https://example.com/about">About us</a>
      <form action="https://forms.example.com/in"></form>
      <img src="assets/img/local.jpg"><img src="data:image/png;base64,AAAA">
      <!-- <script src="https://cdn.example.com/old.js"></script> -->`;

    expect(htmlResources(html)).toEqual([]);
  });
});

describe("cssResources (C8, 3.9)", () => {
  it("finds imported stylesheets, and fonts and images in url()", () => {
    const css = `
      /* url(https://cdn.example.com/commented.png) */
      @import "https://cdn.example.com/base.css";
      @font-face { font-family: Inter; src: url(https://fonts.example.com/inter) format("woff2"); }
      .hero { background-image: url("//img.example.com/hero.jpg"); }
      .logo { background: url(assets/img/logo.png); }`;

    expect(cssResources(css)).toEqual([
      { url: "https://cdn.example.com/base.css", kind: "style" },
      { url: "https://fonts.example.com/inter", kind: "font" },
      { url: "//img.example.com/hero.jpg", kind: "image" },
    ]);
  });

  it("finds addresses in image-set(), src() and escaped url(), as a browser reads them (#975)", () => {
    const css = String.raw`
      body { background: image-set("https://tracker.example/p.png" 1x, 'https://tracker.example/p2.png' 2x); }
      .a { background: -webkit-image-set(url(https://cdn.example/w.png) 1x); }
      .b { background: \75rl(https://tracker.example/escaped.gif); }
      .c { background: url("\68ttps://tracker.example/hex-in-string.png"); }
      .d { background: url( "https:\2f\2ftracker.example/slashes.png" ); }
      @\69mport "https://cdn.example/imported.css";
      @font-face { font-family: X; src: src("https://fonts.example/x.woff2"); }
      .e { cursor: URL(https://cdn.example/cursor.cur), auto; }`;

    expect(cssResources(css)).toEqual([
      { url: "https://tracker.example/p.png", kind: "image" },
      { url: "https://tracker.example/p2.png", kind: "image" },
      { url: "https://cdn.example/w.png", kind: "image" },
      { url: "https://tracker.example/escaped.gif", kind: "image" },
      { url: "https://tracker.example/hex-in-string.png", kind: "image" },
      { url: "https://tracker.example/slashes.png", kind: "image" },
      { url: "https://cdn.example/imported.css", kind: "style" },
      { url: "https://fonts.example/x.woff2", kind: "font" },
      { url: "https://cdn.example/cursor.cur", kind: "image" },
    ]);
  });

  it("takes a string outside a function, a selector's or a comment's, as text (#975)", () => {
    const css = String.raw`
      a[href^="https://"]::after { content: "https://example.com"; }
      :is([href="//example.com"]) { font-family: "//Not a font"; }
      /* image-set("https://cdn.example/commented.png") */
      .local { background: url(media/photo.jpg); }
      @supports (background: image-set("https://cdn.example/supported.png" 1x)) {
        .s { color: red; }
      }`;

    expect(cssResources(css)).toEqual([
      { url: "https://cdn.example/supported.png", kind: "image" },
    ]);
  });

  it("reads strings and addresses left open to their line's or the text's end", () => {
    expect(cssResources("a { background: url(https://x.example/a.png")).toEqual([
      { url: "https://x.example/a.png", kind: "image" },
    ]);
    expect(cssResources('a { background: image-set("https://x.example/b.png\n}')).toEqual([
      { url: "https://x.example/b.png", kind: "image" },
    ]);
    expect(cssResources('a { content: "\\')).toEqual([]);
  });
});

describe("scriptResources (C8, 3.9)", () => {
  it("finds every address a script names: the files it loads, and where it sends or goes (#649)", () => {
    const js = `
      const s = document.createElement("script");
      s.src = 'https://cdn.example.com/chat.js';
      new Image().src = \`https://img.example.com/pixel.gif\`;
      location.href = "https://example.com/thanks";
      fetch("https://api.example.com/hours");`;

    expect(scriptResources(js)).toEqual([
      { url: "https://cdn.example.com/chat.js", kind: "script" },
      { url: "https://img.example.com/pixel.gif", kind: "image" },
      { url: "https://example.com/thanks", kind: "other" },
      { url: "https://api.example.com/hours", kind: "other" },
    ]);
  });

  it("knows each kind of file by its name, whatever follows it", () => {
    const js = `[
      "https://cdn.example.com/a.mjs?v=2", "https://cdn.example.com/b.css#x",
      "https://fonts.example.com/c.woff2", "https://media.example.com/d.webm",
      "https://cdn.example.com/a.mjs?v=2"
    ]`;

    expect(scriptResources(js).map((resource) => resource.kind)).toEqual([
      "script",
      "style",
      "font",
      "media",
    ]);
  });
});

describe("scriptResources and apostrophes (3.9)", () => {
  it("reads a string after a comment with an apostrophe in it, which ends with its line", () => {
    const js = `// it's the chat\nload("https://cdn.example.com/chat.js"); // that's all`;

    expect(scriptResources(js)).toEqual([
      { url: "https://cdn.example.com/chat.js", kind: "script" },
    ]);
  });
});

describe("isAllowed (C8)", () => {
  const allowed = ["https://cdn.example.com/lib.js", "https://fonts.example.com/"];

  it("allows an address on the list, or under a folder on it", () => {
    expect(isAllowed("https://cdn.example.com/lib.js", allowed)).toBe(true);
    expect(isAllowed("//cdn.example.com/lib.js", allowed)).toBe(true);
    expect(isAllowed("https://fonts.example.com/css?family=Inter", allowed)).toBe(true);
  });

  it("allows nothing else: another file, another site, or a folder without its slash", () => {
    expect(isAllowed("https://cdn.example.com/lib2.js", allowed)).toBe(false);
    expect(isAllowed("https://fonts.example.com.evil.test/x.css", allowed)).toBe(false);
    expect(isAllowed("https://cdn.example.com/lib.js/x", ["https://cdn.example.com/lib.js"])).toBe(
      false,
    );
  });
});

describe("refusedFiles (#1223)", () => {
  const none: AllowedFiles = { allowed: [], kept: [] };
  /** What `code` has at each place a file is refused. */
  const written = (code: string, language: CodeLanguage, allow = none) =>
    refusedFiles(code, language, allow).map(({ from, to }) => code.slice(from, to));

  it("says where each address is written, every time it is", () => {
    const html = `<!-- https://a.example/1.png --><img alt="https://a.example/1.png"
      src=" https://a.example/1.png " srcset="b.png 1x,  https://a.example/2.png 2x">
      <p style="color: red; background: url( 'https://a.example/3.png' )">
      <!-- x --><style>/* https://a.example/4.png */ .a { src: url(https://a.example/4.png ) }</style>
      <script>go('https://a.example/5.js'); go("https://a.example/5.js")</script><img src=//a.example/1.png>`;

    const found = refusedFiles(html, "html", none);

    for (const { url, from, to } of found) expect(html.slice(from, to)).toBe(url);
    expect(found.map((each) => each.url)).toEqual([
      "https://a.example/1.png",
      "https://a.example/2.png",
      "https://a.example/3.png",
      "//a.example/1.png",
      "https://a.example/4.png",
      "https://a.example/5.js",
      "https://a.example/5.js",
    ]);
    // The one the image loads, not the same address in the comment or the words before it.
    expect(found[0]?.from).toBe(html.indexOf('src=" https') + 'src=" '.length);
  });

  it("reads what's in quotes as text: no tag, and no string of its own", () => {
    expect(written('<a title="<img src=//a.example/1.png>">', "html")).toEqual([]);
    expect(written("say(\"see 'https://a.example/1.js' there\")", "javascript")).toEqual([]);
  });

  it("gives an address written with escapes the place it's written", () => {
    const css = String.raw`/* https://a.example/x.png */ .a { background: url("https:\2f\2f a.example/x.png"); }`;

    expect(written(css, "css")).toEqual([String.raw`https:\2f\2f a.example/x.png`]);
    expect(refusedFiles(css, "css", none)[0]?.url).toBe("https://a.example/x.png");
  });

  it("gives a place to one with a comment taken out before it, or in it", () => {
    const html = "<!-- a --><!-- b --><img src=https://a.example/<!-- c -->x.png>";

    expect(written(html, "html")).toEqual(["https://a.example/<!-- c -->x.png"]);
  });

  it("allows what Settings do, and a file kept with the site but in a script", () => {
    const code = { html: "<img src=//a.example/k.png>", javascript: "go('//a.example/k.png')" };
    const allowed = { allowed: ["https://a.example/"], kept: [] };
    const kept = { allowed: [], kept: ["https://a.example/k.png"] };

    expect(written(code.html, "html", allowed)).toEqual([]);
    expect(written(code.javascript, "javascript", allowed)).toEqual([]);
    expect(written(code.html, "html", kept)).toEqual([]);
    expect(written(code.javascript, "javascript", kept)).toEqual(["//a.example/k.png"]);
  });
});

describe("code made of what never ends (#3232)", () => {
  // Most of these took the square of their length: 100 KB took 1.2 to 25 s, so 1 MB two minutes or
  // more. Read once, it takes about a second, so the limit holds on a slow machine and a fast one.
  const LENGTH = 1_000_000;
  const MOST_MS = 30_000;

  it.each([
    ["html", "<a "],
    ["html", '<a b="'],
    ["html", "<a b='"],
    ["html", "<!--"],
    ["html", "<style>"],
    ["html", "<style "],
    ["html", "<script>"],
    ["html", "<script "],
    ["javascript", '\\"'],
    ["javascript", "\\'"],
    ["javascript", "\\`"],
    ["css", "/*"],
    ["css", "url("],
  ] as const)("reads %s of nothing but %s in one pass", (language, unended) => {
    const code = unended.repeat(LENGTH / unended.length);
    const started = Date.now();

    refusedFiles(code, language, { allowed: [], kept: [] });

    expect(Date.now() - started).toBeLessThan(MOST_MS);
  });

  it("places as many addresses as comments in one pass", () => {
    const code = '<!----><img src="//a.example/1.png">'.repeat(LENGTH / 40);
    const started = Date.now();

    const found = refusedFiles(code, "html", { allowed: [], kept: [] });

    expect(Date.now() - started).toBeLessThan(MOST_MS);
    expect(found).toHaveLength(LENGTH / 40);
    expect(code.slice(found.at(-1)?.from, found.at(-1)?.to)).toBe("//a.example/1.png");
  });

  it.each([
    ["a style", "<style>", "a{b:url(//a)}", "</style>"],
    ["a script", "<script>", "'//a',", "</script>"],
    ["an element's style", '<p style="', "b:url(//a);", '">'],
    ["a srcset", '<img srcset="', "//a,", '">'],
  ])("finds one address however many times %s has it", (_, before, each, after) => {
    const code = `${before}${each.repeat(200_000)}${after}`;

    expect(refusedFiles(code, "html", { allowed: [], kept: [] })).toHaveLength(200_000);
    expect(htmlResources(code)).toHaveLength(1);
  });

  it("still finds what comes before and after it", () => {
    const image = '<img src="https://a.example/1.png">';
    const urls = (html: string) => htmlResources(html).map((each) => each.url);

    expect(urls(`${image}<style>`)).toHaveLength(1);
    expect(urls(`<!-- ${image}`)).toHaveLength(1);
    expect(urls(`<a ' ${image}`)).toHaveLength(1);
    expect(urls(`<script><style>a{b:url(//a.example/2.png)}</style>`)).toHaveLength(1);
    expect(scriptResources('`\\` it\'s "https://a.example/3.js"')).toHaveLength(1);
  });
});
