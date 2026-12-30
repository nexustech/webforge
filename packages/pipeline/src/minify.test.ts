import { scaledTestTimeout, shortLimit } from "@webforge/test-utils/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readAsBrowser } from "../test/support/read-as-browser.js";
import { minifiedCss, minifiedHtml, minifiedJs } from "./minify.js";

describe("minifiedCss", () => {
  it("drops comments and the whitespace that changes nothing", () => {
    expect(
      minifiedCss(`/* theme */
.btn {
  color: red;
  margin: 0 auto !important;
}
.a > .b, .c {
  padding: calc(1rem + 2px);
}`),
    ).toBe(".btn{color:red;margin:0 auto!important}.a>.b,.c{padding:calc(1rem + 2px)}");
  });

  it("keeps the whitespace that does change something", () => {
    // A descendant pseudo-class, `and (…)` in a media query, and an empty custom property.
    expect(minifiedCss(".a :hover { x: y }")).toBe(".a :hover{x:y}");
    expect(minifiedCss("@media screen and (min-width: 40rem) { .a { b: c } }")).toBe(
      "@media screen and (min-width:40rem){.a{b:c}}",
    );
    expect(minifiedCss(".a { --tw-x: ; --y: ; }")).toBe(".a{--tw-x: ;--y: }");
  });

  it("keeps a custom property's value as written, but for its ends and runs of whitespace", () => {
    expect(minifiedCss(':root { --font: "Inter",  ui-sans-serif , serif ; --s: 0 0 #0000; }')).toBe(
      ':root{--font:"Inter", ui-sans-serif , serif;--s:0 0 #0000}',
    );
    // Its brackets don't end it, and a declaration after it is minified again.
    expect(minifiedCss(".a { --x: calc( 1px ; ); color : red , blue }")).toBe(
      ".a{--x:calc( 1px ; );color :red,blue}",
    );
  });

  it("keeps licence notices", () => {
    expect(minifiedCss("/*! tailwindcss v4 | MIT License */\n/* layer */\n.a { b: c }")).toBe(
      "/*! tailwindcss v4 | MIT License */.a{b:c}",
    );
  });

  it("keeps strings as written, comment markers and spaces in them included", () => {
    expect(minifiedCss(`.a { content: "a  /* b */ c"; font-family: 'Open  Sans'; }`)).toBe(
      `.a{content:"a  /* b */ c";font-family:'Open  Sans'}`,
    );
    expect(minifiedCss(`.a { content: "say \\"hi\\"  now" }`)).toBe(
      `.a{content:"say \\"hi\\"  now"}`,
    );
  });

  it("keeps nested rules nested, as Tailwind writes them", () => {
    expect(
      minifiedCss(".x {\n  &:hover {\n    @media (hover: hover) {\n      a: b;\n    }\n  }\n}"),
    ).toBe(".x{&:hover{@media (hover:hover){a:b}}}");
  });
});

describe("minifiedHtml", () => {
  it("drops comments and collapses whitespace to one space or line break, never removing it", async () => {
    expect(
      await minifiedHtml("<!-- Header (shared) -->\n<p>\n  Hello <b>you</b>  there\n</p>"),
    ).toBe("\n<p>\nHello <b>you</b> there\n</p>");
  });

  it("leaves scripts, styles and preformatted text as written", async () => {
    const html = "<pre>  a\n  b</pre><script>let  x = 1;\n</script><style>.a  { b: c }</style>";

    expect(await minifiedHtml(html)).toBe(html);
  });

  it("copies tags and attributes as they are", async () => {
    const html = `<p  class=" a  b "\n  title='x  y'>a</p ><br/><input disabled><time dateTime="09:00">`;

    expect(await minifiedHtml(html)).toBe(html);
  });

  it("collapses HTML's whitespace only: a non-breaking or thin space is text", async () => {
    expect(await minifiedHtml("<p>£5\u00a0\u00a0000 \u2009 a\t\t\fb</p>")).toBe(
      "<p>£5\u00a0\u00a0000 \u2009 a b</p>",
    );
  });

  it("makes a run with a line break one line feed, a Windows line break too", async () => {
    // After a character of two code units, so what's changed is where it says it is.
    expect(await minifiedHtml("<p>😀 a\r\n\r\n  b\r\n</p>\r\n<p>c  d</p>")).toBe(
      "<p>😀 a\nb\n</p>\n<p>c d</p>",
    );
  });

  it.each([
    ["a name in capitals", "<PRE>a\n  b</PRE><TextArea>a  b</TextArea><STYLE>a  b</STYLE>"],
    ["a pre in a pre", "<pre>a  <pre>b  c</pre>  d  </pre>"],
    ["a pre never closed", "<pre>a  b<p>c  d</p>  e"],
    ["a textarea in a pre", "<pre><textarea>a  b</textarea>  c  </pre>"],
    // The browser takes no notice of this `</pre>`: the cell is in the way.
    ["a pre with a table in it", "<pre><table><tr><td></pre>a  b</td></tr></table>  c</pre>"],
    ["a comment in a pre", "<pre>a  <!-- b -->  c</pre>"],
    ["an SVG's style and script", "<svg><style>a  b</style><script>a  b</script></svg>"],
    ["an SVG's kept text", '<svg><text xml:space="preserve">a  b<tspan>c  d</tspan></text></svg>'],
    ["a frame's and an example's text", "<iframe>a  b</iframe><xmp>a  b</xmp>"],
    ["a listing", "<listing>a  b</listing>"],
    ["what's for browsers with no embeds", "<noembed>a  b</noembed>"],
    ["what's for browsers with no frames", "<noframes>a  b</noframes>"],
    ["plain text to the end", "<plaintext>a  b"],
  ])("keeps %s as written", async (_name, html) => {
    expect(await minifiedHtml(html)).toBe(html);
  });

  it.each([
    ["another xml:space", 'xml:space="default"'],
    ["another xml attribute", 'xml:lang="preserve"'],
    ["a space of no namespace", 'space="preserve"'],
  ])("collapses an SVG's text with %s", async (_name, attribute) => {
    expect(await minifiedHtml(`<svg><text ${attribute}>a  b</text></svg>`)).toBe(
      `<svg><text ${attribute}>a b</text></svg>`,
    );
  });

  it("makes what's in a template smaller too", async () => {
    expect(await minifiedHtml("<template><!-- a --><p>b  c</p></template>")).toBe(
      "<template><p>b c</p></template>",
    );
  });

  it("tells an SVG's elements from the page's, as a browser does", async () => {
    // Closed by its own tag in an SVG, and not in the page, where the rest is then the script's.
    expect(await minifiedHtml("<svg><script/><text>a  b</text></svg>")).toBe(
      "<svg><script/><text>a b</text></svg>",
    );
    expect(await minifiedHtml("<script/><p>a  b</p>")).toBe("<script/><p>a  b</p>");
    // A `div` ends the SVG, so this is the page's style.
    const ended = "<svg><div><style>a  <!-- b --></style>";
    expect(await minifiedHtml(ended)).toBe(ended);
    expect(await minifiedHtml("<svg><title>a  b</title></svg>")).toBe(
      "<svg><title>a b</title></svg>",
    );
  });

  it("reads the text of an SVG's CDATA section the same after", async () => {
    const html = "<svg><style><![CDATA[a  <b>  c]]></style><text><![CDATA[a  <b> c]]></text></svg>";

    const small = await minifiedHtml(html);

    expect(small).toContain("<style><![CDATA[a  <b>  c]]></style>");
    expect(readAsBrowser(small)).toBe(readAsBrowser(html));
  });

  it("keeps the comments that do something: conditional, for a server, and notices", async () => {
    const html =
      "<!--[if IE]>  <p>a</p>  <![endif]--><!--#include file='a' --><!--! notice  --><p>a</p>";

    expect(await minifiedHtml(html)).toBe(html);
  });

  it.each([
    ["one that starts a condition", "<!--[if !IE]><!-->"],
    ["one that ends a condition", "<!--<![endif]-->"],
    ["a server's code", "<?php echo 1 ?>"],
    ["a declaration", "<!a  b>"],
  ])("keeps %s, alone", async (_name, kept) => {
    expect(await minifiedHtml(`<p>a  b</p>${kept}<p>c</p>`)).toBe(`<p>a b</p>${kept}<p>c</p>`);
  });

  it("makes the whitespace either side of a comment one", async () => {
    expect(await minifiedHtml("<p>a <!-- b --> c <!-- d -->\n<!-- e --> f</p>")).toBe(
      "<p>a c\nf</p>",
    );
    expect(await minifiedHtml("<p>a\n<!-- b --> <!-- c --> d</p>")).toBe("<p>a\nd</p>");
    expect(await minifiedHtml("<p>a<!-- b --> c<!-- d --></p>")).toBe("<p>a c</p>");
  });

  it("leaves nothing of a comment beside a tag", async () => {
    expect(await minifiedHtml("<p><!-- a -->b<!-- c --></p>")).toBe("<p>b</p>");
  });

  it("takes a page of next to nothing", async () => {
    expect(await minifiedHtml("")).toBe("");
    expect(await minifiedHtml("a")).toBe("a");
  });

  it.each([
    ["a character", "<p>&am<!-- a -->p;</p>", "<p>&am<!---->p;</p>"],
    ["a tag", "<p><<!-- a -->b>c</p>", "<p><<!---->b>c</p>"],
    // The text before or after has a `<` in it, so it's left as written, and the comment is by itself.
    ["a character, before other text", "<p>&am<!-- a -->p; < b</p>", "<p>&am<!---->p; < b</p>"],
    ["a character, after other text", "<p>b < &am<!-- a -->p;</p>", "<p>b < &am<!---->p;</p>"],
    ["a template's mark", "<p>{<!-- a --><!-- b -->{a}}</p>", "<p>{<!---->{a}}</p>"],
    ["what a table moved", "<table>a &am<!-- a -->p;</table>", "<table>a &am<!-- a -->p;</table>"],
  ])("doesn't let what a comment kept apart join into %s", async (_name, html, small) => {
    expect(await minifiedHtml(html)).toBe(small);
  });

  it("leaves text with a tag in the middle of it, which a browser moves or passes over", async () => {
    // Read as one text, `a  c`, put before the table.
    const html = `<table>a <tr title="b  b"> c</table>`;

    expect(await minifiedHtml(html)).toBe(html);
  });

  it.each([
    [
      "a stray end tag",
      "<div>a  b</span><p>c  d</div></b>  <!-- e --></p>",
      "<div>a b</span><p>c d</div></b> </p>",
    ],
    ["a p never closed", "<p>a  b\n  <p>c <!-- d --> e<div>", "<p>a b\n<p>c e<div>"],
    [
      "loose text in a table",
      "<table>a  b<tr>c<td>d  e</table><!-- f -->  g",
      "<table>a  b<tr>c<td>d e</table> g",
    ],
    ["no html, head or body", "<title>a</title>  <!-- b --><p>c", "<title>a</title> <p>c"],
    ["formatting tags that cross", "<b>a  <i>b</b>  c</i>", "<b>a <i>b</b> c</i>"],
  ])("writes HTML with %s as it was, never as a browser mends it", async (_name, html, small) => {
    expect(await minifiedHtml(html)).toBe(small);
    expect(readAsBrowser(small)).toBe(readAsBrowser(html));
  });

  it("leaves out a comment in a table, but not one beside text", async () => {
    expect(await minifiedHtml("<table>\n  <!-- a -->\n  <tr><td>b</td></tr></table>")).toBe(
      "<table>\n<tr><td>b</td></tr></table>",
    );
    // The browser puts the text before the table, and the whitespace only if they are one text.
    const beside = "<table>a<!-- b --> <tr><td>c</td></tr></table>";
    expect(await minifiedHtml(beside)).toBe(beside);
  });

  it.each([
    ["before it, in the table", "<table>x<!-- a --> <tr><td>b</td></tr></table>"],
    ["before it, in a row", "y<table><tr>x<!-- a --> <td>b</td></tr></table>"],
    ["before it, in a tbody", "y<table><tbody>x<!-- a --> <tr><td>b</td></tr></table>"],
    ["before it, in a thead", "y<table><thead>x<!-- a --> <tr><td>b</td></tr></table>"],
    ["before it, in a tfoot", "y<table><tfoot>x<!-- a --> <tr><td>b</td></tr></table>"],
    ["after it", "y<table> <!-- a -->x<tr><td>b</td></tr></table>"],
    ["after it and an end tag of nothing", "y<table> <!-- a --></>x<tr><td>b</td></tr></table>"],
  ])("leaves whitespace in a table with text %s", async (_name, html) => {
    expect(await minifiedHtml(html)).toBe(html);
  });

  it.each([
    ["a broken tag", "<a <b>Sale</b>"],
    ["a tag never ended", "<p>a</p><a href='b"],
    ["a comment never ended", "<p>a</p><!-- b"],
  ])("refuses %s", async (_name, html) => {
    await expect(minifiedHtml(html)).rejects.toThrow("The HTML can't be read");
  });

  it("refuses more elements inside one another than a browser nests", async () => {
    await expect(minifiedHtml("<div>".repeat(600))).rejects.toThrow("too many elements");
  });

  it("refuses formatting left open that each paragraph after it would open again", async () => {
    const open = Array.from({ length: 400 }, (_, at) => `<b id=${at}>`).join("");

    await expect(minifiedHtml(`<p>${open}</p>${"<p>a</p>".repeat(1000)}`)).rejects.toThrow(
      "opens too many elements",
    );
  });

  it(
    "means the same to a browser, whatever the tags",
    async () => {
      const piece = fc.constantFrom(
        ..."a|b| |  |\n|\r\n|\u00a0|&|amp;|<|x < y|<!-- c -->|<!---->|<!--[if IE]> <![endif]-->".split(
          "|",
        ),
        ..."<b>|</b>|<p>|</p>|<i>|</i>|<div>|</div>|<pre>|</pre>|<textarea>|</textarea>|<br>".split(
          "|",
        ),
        ..."<table>|<tr>|<td>|</td>|</table>|<svg>|</svg>|<title>|</title>|<style>|</style>".split(
          "|",
        ),
        ..."<script>|<script/>|</script>|<template>|</template>|<noscript>|</noscript>|<select>".split(
          "|",
        ),
        ..."<option>|</select>|<![CDATA[|]]>|<text xml:space='preserve'>|</text>|<body>|</html>".split(
          "|",
        ),
      );
      await fc.assert(
        fc.asyncProperty(fc.array(piece, { maxLength: 25 }), async (pieces) => {
          const html = pieces.join("");
          const small = await minifiedHtml(html).catch(() => undefined);
          if (small === undefined) return;
          expect(small.length).toBeLessThanOrEqual(html.length);
          expect(readAsBrowser(small)).toBe(readAsBrowser(html));
        }),
        { numRuns: 2000 },
      );
    },
    scaledTestTimeout(60_000),
  );

  // GHSA-8hjf-fpv2-qp3w's inputs that apply, and others that repeat something: 256 KB of each takes
  // under a second on a quiet machine.
  it.each<[string, (length: number) => string]>([
    ["spaces in a srcset", (n) => `<img srcset="a${" ".repeat(n)}b">`],
    ["spaces in a style", (n) => `<p style="a:b${" ".repeat(n)}c;">x</p>`],
    ["spaces in a comment", (n) => `<!--a${" ".repeat(n)}b-->`],
    ["spaces in a script's type", (n) => `<script type="a${" ".repeat(n)}b"></script>`],
    ["a long viewport", (n) => `<meta name="viewport" content="${"1".repeat(n)}">`],
    ["commas in a srcset", (n) => `<img srcset="a${",".repeat(n)}b, c">`],
    ["non-breaking spaces", (n) => `<p>a${"\u00a0".repeat(n)}b</p>`],
    ["spaces in text", (n) => `<p>a${" ".repeat(n)}b</p>`],
    ["nested elements", (n) => ("<div> ".repeat(400) + " </div>".repeat(400)).repeat(n / 5200)],
    ["comments between text", (n) => "a<!---->".repeat(n / 8)],
    ["comments between spaces", (n) => " <!---->".repeat(n / 8)],
    ["comments never ended", (n) => "<!--".repeat(n / 4)],
    ["end tags alone", (n) => "a</b>".repeat(n / 5)],
    ["less-than signs", (n) => "<".repeat(n)],
    ["elements side by side", (n) => "<p>a  b</p>".repeat(n / 11)],
    ["formatting left open", (n) => "<b><p>".repeat(n / 6)],
    ["text a table moves", (n) => `<table>${"a<tr>".repeat(n / 5)}`],
    ["elements a table moves", (n) => `<table>${"<b></b>".repeat(n / 7)}`],
  ])(
    "reads 256 KB of %s in moments",
    async (_name, make) => {
      const html = make(262_144);
      const start = performance.now();

      await minifiedHtml(html).catch(() => undefined);

      expect(performance.now() - start).toBeLessThan(
        shortLimit(
          scaledTestTimeout(5_000),
          "a speed check: a pattern that backtracks takes over a minute",
        ),
      );
    },
    scaledTestTimeout(60_000),
  );
});

describe("minifiedJs", () => {
  it("shortens a classic script, keeping its global names", async () => {
    const script =
      "function webforgeStart(element) {\n  const wanted = element.dataset;\n  return wanted;\n}\n";

    const small = await minifiedJs(script);

    expect(small.length).toBeLessThan(script.length);
    expect(small).toContain("function webforgeStart(");
  });
});
