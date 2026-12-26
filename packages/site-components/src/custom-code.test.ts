import { describe, expect, it } from "vitest";
import { CUSTOM_CODE_ATTRIBUTES, CUSTOM_CODE_TAGS, sanitizeCustomCode } from "./custom-code.js";

// Custom Code as the editor shows it (F-ED-15): known ways of running or loading something from
// markup, each removed, while the markup people write shows.

describe("sanitizeCustomCode (2.11)", () => {
  it.each([
    ["a script", "<p>Hi</p><script>alert(1)</script>", "<p>Hi</p>"],
    [
      "an event handler",
      '<img src="x.png" onerror="alert(1)" alt="x">',
      '<img src="x.png" alt="x" />',
    ],
    [
      "a frame with srcdoc",
      '<iframe srcdoc="<script>alert(1)</script>"></iframe><p>a</p>',
      "<p>a</p>",
    ],
    [
      "a script inside SVG",
      '<svg><script>alert(1)</script><circle r="2"></circle></svg>',
      '<svg><circle r="2"></circle></svg>',
    ],
    [
      "an SVG link with xlink:href",
      '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
      "<svg><a><text>x</text></a></svg>",
    ],
    [
      "an SVG use",
      '<svg><use href="data:image/svg+xml,&lt;svg onload=alert(1)&gt;"></use></svg>',
      "<svg></svg>",
    ],
    [
      "an animation setting a link",
      '<svg><animate attributeName="href" to="javascript:alert(1)"></animate></svg>',
      "<svg></svg>",
    ],
    // GHSA-8g6g-w2rq-xcmc (#2762): sanitize-html before 2.18.2 let an attributeName with an extra
    // colon past its check of SMIL animations. animate and set stay out of the allow-list, so the
    // element goes whatever the attribute holds.
    [
      "an animation naming its link with an extra colon",
      '<svg><animate attributeName="xlink:href:x" to="javascript:alert(1)"></animate></svg>',
      "<svg></svg>",
    ],
    [
      "a set naming its link with an extra colon",
      '<svg><set attributeName="xlink:href:x" to="javascript:alert(1)"></set></svg>',
      "<svg></svg>",
    ],
    [
      "a javascript: link with entities and spaces",
      '<a href=" &#106;ava&#x73;cript:alert(1)">x</a>',
      "<a>x</a>",
    ],
    ["a javascript: link with a tab in it", '<a href="java\tscript:alert(1)">x</a>', "<a>x</a>"],
    ["a MathML trick", "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>", ""],
    [
      "a style with url()",
      '<div style="background:url(https://example.com/x.png)">a</div>',
      "<div>a</div>",
    ],
    // A CSS escape for the u of url(), which a check for "url(" alone would miss.
    [
      "a style with a CSS escape",
      String.raw`<div style="background:\75rl(x)">a</div>`,
      "<div>a</div>",
    ],
    ["a style element", "<style>body{display:none}</style><p>a</p>", "<p>a</p>"],
    ["a form", '<form action="https://example.com"><input name="x"></form><p>a</p>', "<p>a</p>"],
    [
      "a meta refresh",
      '<meta http-equiv="refresh" content="0;url=https://example.com"><p>a</p>',
      "<p>a</p>",
    ],
    ["an object", '<object data="x.swf"></object><p>a</p>', "<p>a</p>"],
  ])("removes %s", (_name, code, expected) => {
    expect(sanitizeCustomCode(code)).toBe(expected);
  });

  it("asks nothing of the web: no http(s) image or link, a data: image only", () => {
    expect(sanitizeCustomCode('<img src="https://example.com/x.png" alt="x">')).toBe(
      '<img alt="x" />',
    );
    expect(sanitizeCustomCode('<a href="https://example.com">x</a>')).toBe("<a>x</a>");
    expect(sanitizeCustomCode('<a href="data:text/html,x">x</a>')).toBe("<a>x</a>");
    expect(sanitizeCustomCode('<img src="data:image/png;base64,AAAA" alt="">')).toBe(
      '<img src="data:image/png;base64,AAAA" alt="" />',
    );
  });

  it("keeps what people write: structure, classes, safe styles, tables, SVG shapes", () => {
    const code =
      '<div class="grid gap-4" style="color: red"><h2 id="t">Prices</h2>' +
      '<table><tr><th scope="col">Cake</th><td colspan="2">£12</td></tr></table>' +
      '<svg viewBox="0 0 10 10"><path d="M0 0L10 10" stroke="currentColor"></path></svg>' +
      '<a href="#t" target="_blank">Top</a><a href="mailto:rosa@example.com">Mail</a></div>';

    expect(sanitizeCustomCode(code)).toBe(
      '<div class="grid gap-4" style="color:red"><h2 id="t">Prices</h2>' +
        '<table><tr><th scope="col">Cake</th><td colspan="2">£12</td></tr></table>' +
        // Lower-cased as HTML parses it; the HTML parser gives SVG's viewBox its case back.
        '<svg viewbox="0 0 10 10"><path d="M0 0L10 10" stroke="currentColor"></path></svg>' +
        '<a href="#t" target="_blank" rel="noopener noreferrer">Top</a>' +
        '<a href="mailto:rosa@example.com">Mail</a></div>',
    );
  });

  it.each([
    ["an address written with entities", '<rect fill="url&#40;https://evil.example/a)"></rect>'],
    ["a CSS escape", '<rect stroke="u\\72l(https://evil.example/a)"></rect>'],
    ["a quoted address", "<rect clip-path=\"url('https://evil.example/a')\"></rect>"],
    ["an address after a same-document one", '<rect fill="url(#g) url(https://evil.example)">'],
  ])("drops an SVG attribute that could load something, as %s (S22)", (_name, code) => {
    expect(sanitizeCustomCode(`<svg>${code}</svg>`)).toBe("<svg><rect></rect></svg>");
  });

  it("keeps a same-document url(), quoted or with a colour after it (S22)", () => {
    const code = `<svg><rect fill="url('#g') red" clip-path="url( #c )" stroke="#333"></rect></svg>`;
    expect(sanitizeCustomCode(code)).toBe(code);
  });

  it("keeps a drawing's gradients and clips, with what they're drawn with (#2833)", () => {
    const code =
      '<svg viewBox="0 0 90 30"><defs>' +
      '<linearGradient id="l" x1="0" x2="1" gradientUnits="objectBoundingBox" spreadMethod="reflect">' +
      '<stop offset="0" stop-color="red"></stop></linearGradient>' +
      '<radialGradient id="r" cx=".5" fx=".2" fy=".3" fr=".1" gradientTransform="rotate(9)">' +
      '<stop offset="1" stop-color="blue"></stop></radialGradient>' +
      '<clipPath id="c" clipPathUnits="objectBoundingBox"><path d="M0 0h1v1z" clip-rule="evenodd">' +
      "</path></clipPath></defs>" +
      '<g clip-path="url(#c)"><rect fill="url(#l)"></rect><rect fill="url(#r)"></rect></g></svg>';

    // Attributes come out in lower case: the browser's parser gives SVG's their capitals back.
    const lowerCased = code.replace(
      /viewBox|gradientUnits|spreadMethod|gradientTransform|clipPathUnits/g,
      (name) => name.toLowerCase(),
    );
    expect(sanitizeCustomCode(code)).toBe(lowerCased);
  });

  // Its `<use>` can't stay, and a clip with nothing in it would hide the whole drawing.
  it("shows a shape uncut when its clip is written as Adobe Illustrator does (#2833)", () => {
    expect(
      sanitizeCustomCode(
        '<svg><defs><rect id="SVGID_1_" width="50" height="50"></rect></defs>' +
          '<clipPath id="SVGID_2_">\n<use xlink:href="#SVGID_1_" style="overflow:visible;"/>\n' +
          '</clipPath><clipPath id="c"><rect></rect></clipPath>' +
          '<g clip-path="url(#SVGID_2_)"><rect fill="red"></rect></g></svg>',
      ),
    ).toBe(
      '<svg><defs><rect id="SVGID_1_" width="50" height="50"></rect></defs>' +
        '<clipPath id="c"><rect></rect></clipPath>' +
        '<g clip-path="url(#SVGID_2_)"><rect fill="red"></rect></g></svg>',
    );
  });

  it("keeps a dashed line, and a drawing's text where and as it's set (#2892)", () => {
    const code =
      '<svg preserveaspectratio="none"><path d="M0 0h9" stroke-dasharray="2 1" ' +
      'stroke-dashoffset="1" stroke-miterlimit="2"></path>' +
      '<text dx="1" dy="2" text-anchor="middle" dominant-baseline="central" font-family="serif" ' +
      'font-size="9" font-style="italic" font-weight="700" letter-spacing="1">Rosa</text></svg>';
    expect(sanitizeCustomCode(code)).toBe(code);
  });

  it.each([
    ["with other styles", "fill:url(#a);stroke:red", "fill:url(#a);stroke:red"],
    ["in capitals, spaced and quoted", "FILL : URL( '#a' ) red", "FILL:URL( '#a' ) red"],
    [
      "on new lines",
      "\n stroke: url(#a);\n clip-path: url(#c);\n",
      "stroke:url(#a);clip-path:url(#c)",
    ],
    [
      "beside a colour in brackets and a quoted font",
      "fill:url(#a) rgb(1 2 3);font-family:'Open Sans, Arial'",
      "fill:url(#a) rgb(1 2 3);font-family:'Open Sans, Arial'",
    ],
  ])("keeps a gradient or clip set in a style, %s (#2892)", (_name, style, expected) => {
    expect(sanitizeCustomCode(`<svg><rect style="${style}"></rect></svg>`)).toBe(
      `<svg><rect style="${expected}"></rect></svg>`,
    );
  });

  it.each(["Dégradé_sans_nom_2", "De\u0301grade\u0301", "Безымянный_градиент", "渐变-1"])(
    "keeps a gradient a drawing program named in its own language: %s (#2892)",
    (id) => {
      const code =
        `<svg><linearGradient id="${id}"></linearGradient>` +
        `<linearGradient id="b" href="#${id}"></linearGradient>` +
        `<rect fill="url(#${id})"></rect><rect style="fill:url(#${id})"></rect></svg>`;
      expect(sanitizeCustomCode(code)).toBe(code);
    },
  );

  it("keeps a gradient's link to another in the same code (#2892)", () => {
    const code =
      '<svg><linearGradient id="a" href="#b"></linearGradient>' +
      '<radialGradient id="c" xlink:href="#b"></radialGradient></svg>';
    expect(sanitizeCustomCode(code)).toBe(code);
  });
});

/** A value for each attribute that keeps only some; any other keeps "1". */
const KEPT_VALUES: Readonly<Record<string, string>> = {
  style: "color:red",
  target: "_blank",
  rel: "noopener noreferrer",
  href: "#a",
  "xlink:href": "#a",
};

// A name written as the parser never hands it over would match nothing, and say nothing (#2833).
describe("Custom Code's lists hold only names that can match", () => {
  it.each(CUSTOM_CODE_TAGS)("keeps <%s> inside an SVG, as it's listed", (tag) => {
    expect(sanitizeCustomCode(`<svg><${tag}></${tag}></svg>`)).toMatch(
      new RegExp(`^<svg><${tag}(?: />|>)`),
    );
  });

  // SVG's own names have capitals, and mean nothing outside one.
  it.each(CUSTOM_CODE_TAGS.filter((tag) => tag === tag.toLowerCase()))(
    "keeps <%s> outside an SVG",
    (tag) => {
      expect(sanitizeCustomCode(`<${tag}></${tag}>`)).toMatch(new RegExp(`^<${tag}(?: />|>)`));
    },
  );

  it.each(
    Object.entries(CUSTOM_CODE_ATTRIBUTES).flatMap(([tag, names]) =>
      names.map((name) => [name.replace("*", "label"), tag === "*" ? "svg" : tag] as const),
    ),
  )("keeps %s on <%s>", (name, tag) => {
    const value = KEPT_VALUES[name] ?? "1";
    // A link says how it opens in both or neither.
    const others = name === "rel" ? ' target="_blank"' : "";
    expect(
      sanitizeCustomCode(`<svg><${tag}${others} ${name}="${value}"></${tag}></svg>`),
    ).toContain(` ${name}="${value}"`);
  });
});
