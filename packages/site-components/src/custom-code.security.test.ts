// Security review S22 (docs/reviews/2026-10-30-security-review.md), restored by #659.
import { describe, expect, it } from "vitest";
import { isWhole, sanitizeCustomCode } from "./custom-code.js";

// Security audit: SVG presentation attributes must not carry web addresses in url().
describe("security review customcode-3: sanitizeCustomCode: url() in SVG attributes", () => {
  it.each([
    ["fill", '<svg><rect fill="url(https://evil.example/x.svg#a)"></rect></svg>'],
    ["stroke", '<svg><rect stroke="url(https://evil.example/s.svg#s)"></rect></svg>'],
    ["clip-path", '<svg><rect clip-path="url(https://evil.example/c.svg#c)"></rect></svg>'],
    ["fill on a div", '<div fill="url(//evil.example/x#a)">a</div>'],
  ])("drops a web address in %s", (_name, code) => {
    const out = sanitizeCustomCode(code);
    expect(out).not.toContain("evil.example");
  });

  it("keeps a same-document reference", () => {
    expect(sanitizeCustomCode('<svg><rect fill="url(#g)"></rect></svg>')).toContain(
      'fill="url(#g)"',
    );
  });
});

// The three tags #2833 lets through inside an SVG, each with what must still come off it.
describe.each(["linearGradient", "radialGradient", "clipPath"])("a hostile <%s> (#2833)", (tag) => {
  const cleaned = (attributes: string, inside = "") =>
    sanitizeCustomCode(`<svg><${tag} id="a"${attributes}>${inside}</${tag}></svg>`);
  const BARE = `<svg><${tag} id="a"></${tag}></svg>`;

  it.each([
    ' onload="x()"',
    ' onclick="x()" onbegin="x()"',
    ' href="https://evil.example/a#b"',
    ' xlink:href="https://evil.example/a#b"',
    ' href="javascript:x()"',
    ' xlink:href="javascript:x()"',
    ' clip-path="url(https://evil.example/c#c)"',
    ' clip-path="url(#c) url(https://evil.example/c#c)"',
    ...["spreadmethod", "fx", "fy", "fr", "clippathunits", "clip-rule"].map(
      (name) => ` ${name}="url(https://evil.example/a)"`,
    ),
  ])("loses%s", (attributes) => {
    expect(cleaned(attributes)).toBe(BARE);
  });

  it.each([
    '<animate attributeName="href" to="javascript:x()"></animate>',
    '<set attributeName="xlink:href" to="javascript:x()"></set>',
    "<script>x()</script>",
    "<style>*{fill:url(https://evil.example/a)}</style>",
    '<image href="https://evil.example/a.png"></image>',
    '<foreignObject><iframe src="https://evil.example"></iframe></foreignObject>',
  ])("loses what's in it: %s", (inside) => {
    expect(cleaned("", inside)).toBe(BARE);
  });

  it.each(['<use href="#b"></use>', '<use xlink:href="https://evil.example/a#b"></use>'])(
    "loses what's in it, and a clip goes too: %s",
    (inside) => {
      expect(cleaned("", inside)).toBe(tag === "clipPath" ? "<svg></svg>" : BARE);
    },
  );

  it("comes out the same when it's cleaned again", () => {
    const once = cleaned(
      ' onload="x()"',
      '<title><img src=x onerror="x()"></title><stop stop-color="url(https://evil.example/a)"/>',
    );
    expect(once).not.toMatch(/on(?:load|error)|evil/);
    expect(sanitizeCustomCode(once)).toBe(once);
  });
});

it.each([
  ...["stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "preserveaspectratio"],
  ...["text-anchor", "dominant-baseline", "dx", "dy", "font-family", "font-size", "font-style"],
  ...["font-weight", "letter-spacing"],
])("drops a web address in %s (#2892)", (name) => {
  expect(
    sanitizeCustomCode(`<svg><text ${name}="url(https://evil.example/a)">a</text></svg>`),
  ).toBe("<svg><text>a</text></svg>");
});

describe("url(#id) in a style, only where it loads nothing (#2892)", () => {
  const cleaned = (style: string) =>
    sanitizeCustomCode(`<svg><rect style="${style.replaceAll('"', "&quot;")}"></rect></svg>`);

  it.each([
    // A second address after the safe one.
    "fill:url(#a) url(https://evil.example/x)",
    "clip-path:url(#a) url(https://evil.example/x)",
    "fill:url(#a);background:url(https://evil.example/x)",
    "fill:url(#a);background:image-set('https://evil.example/x' 1x)",
    // Properties in which the browser asks for the page's own address, or may.
    "background:url(#a)",
    "BACKGROUND-IMAGE:URL(#a)",
    "list-style-image:url(#a)",
    "content:url(#a)",
    "cursor:url(#a),auto",
    "mask:url(#a)",
    // Through a variable.
    "--x:url(#a);background:var(--x)",
    "--fill:url(#a);background:var(--fill)",
    "--x:{;fill:url(#a);};background:var(--x)",
    // Escapes.
    String.raw`fi\6cl:url(#a)`,
    String.raw`fill:u\72l(https://evil.example/x#a)`,
    String.raw`fill:url(\2f/evil.example/x#a)`,
    // Comments, around the safe one or hiding the property.
    "fill:/**/url(#a)",
    "fill:url(#a/**/)",
    "background:/*;fill:*/url(#a)",
    "background:url(#a)/*;fill:url(#a)*/",
    "background:u/*;fill:url(#a);*/rl(https://evil.example/x)",
    "fill:url(#a);background:u/**/rl(https://evil.example/x)",
    // A `;` inside quotes or brackets.
    "content:';fill:url(#a);background:url(https://evil.example/x)'",
    "background:image(;fill:url(#a);)",
    "background:image(a(b);fill:url(#a);)",
    'background:image(")";fill:url(#a);"(")',
    "background:)image(;fill:url(#a);x:)(",
    'fill:url(#a);content:"\n";stroke:url(#b)',
    // Not only an id.
    "fill:url(x.svg#a)",
    "fill:url(//evil.example#a)",
    "fill:url(#a\nhttps://evil.example/x)",
    "fill:url(#é/evil.example)",
    "fill:url(#é url(https://evil.example/x))",
    "fill:url(é.svg#a)",
    "fill:url(#a",
    "fill:url(#)",
    // src(), the newer spelling of url().
    "background-image:src('https://evil.example/x')",
    "fill:SRC ('https://evil.example/x')",
    "fill:url(#a);background:src('https://evil.example/x')",
    "fill:url(#a) src('https://evil.example/x')",
  ])("drops %j", (style) => {
    expect(cleaned(style)).toBe("<svg><rect></rect></svg>");
  });

  it("reads a long id of spaces that aren't CSS's in no time", () => {
    const id = "\u00a0".repeat(90_000);
    const started = performance.now();
    expect(cleaned(`fill:url(#${id}`)).toBe("<svg><rect></rect></svg>");
    expect(sanitizeCustomCode(`<svg><rect fill="url(#${id}"></rect></svg>`)).toBe(
      "<svg><rect></rect></svg>",
    );
    // A few milliseconds; were every split of it tried, many seconds.
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("drops src() in an SVG attribute too", () => {
    expect(
      sanitizeCustomCode(`<svg><rect fill="url(#a) src('https://evil.example/x')"></rect></svg>`),
    ).toBe("<svg><rect></rect></svg>");
  });
});

describe("a gradient's link, only to something in the same code (#2892)", () => {
  const TAGS = ["linearGradient", "radialGradient"];
  const NAMES = ["href", "xlink:href", "HREF", "XLINK:HREF"];

  it.each([
    "https://evil.example/#b",
    "//evil.example/#b",
    "javascript:x()",
    "&#106;avascript:x()",
    "data:image/svg+xml,x",
    "x.svg#b",
    "",
    "#",
    "# b",
    " #b",
    "\t#b",
    "#b\n",
    "#b https://evil.example",
    "#b/../x",
    "é.svg#b",
    "#é https://evil.example",
  ])("drops %j", (value) => {
    for (const tag of TAGS) {
      for (const name of NAMES) {
        expect(sanitizeCustomCode(`<svg><${tag} ${name}="${value}"></${tag}></svg>`)).toBe(
          `<svg><${tag}></${tag}></svg>`,
        );
      }
    }
  });

  it.each([
    ['<use href="#b"></use>', ""],
    ['<use xlink:href="#b"></use>', ""],
    ['<rect href="#b"></rect>', "<rect></rect>"],
    ['<clipPath xlink:href="#b"></clipPath>', "<clipPath></clipPath>"],
    ['<a xlink:href="#b"></a>', "<a></a>"],
  ])("lets no other SVG tag have one: %s", (code, expected) => {
    expect(sanitizeCustomCode(`<svg>${code}</svg>`)).toBe(`<svg>${expected}</svg>`);
  });
});

it("drops a web address after a same-document one in clip-path (#2833)", () => {
  expect(
    sanitizeCustomCode('<svg><rect clip-path="url(#c) url(https://evil.example/c)"></rect></svg>'),
  ).toBe("<svg><rect></rect></svg>");
});

// Seven clips of ten shapes, each shape clipped by the next clip, never finished drawing.
describe("a clip can't be clipped by another (#2833)", () => {
  const RECT = "<rect></rect>";
  const BARE = `<svg><clipPath id="a">${RECT}</clipPath></svg>`;

  it.each([
    ["on a shape in it", `<clipPath id="a"><rect clip-path="url(#b)"></rect></clipPath>`],
    [
      "on a shape in it, in a style",
      '<clipPath id="a"><rect style="clip-path:url(#b)"/></clipPath>',
    ],
    ["on itself", `<clipPath id="a" clip-path="url(#a)">${RECT}</clipPath>`],
    ["on itself, in a style", `<clipPath id="a" style="clip-path:url(#b)">${RECT}</clipPath>`],
    [
      "in capitals",
      '<CLIPPATH id="a"><rect CLIP-PATH="URL(#b)" STYLE="CLIP-PATH :URL(#b)"/></CLIPPATH>',
    ],
    ["on new lines", '<clipPath id="a"><rect style="\n;\n clip-path\n:\nurl(#b);"/></clipPath>'],
  ])("%s", (_name, code) => {
    expect(sanitizeCustomCode(`<svg>${code}</svg>`)).toBe(BARE);
  });

  it("nor by one round a group or a clip in it, open or closed", () => {
    const cleaned = sanitizeCustomCode(
      '<svg><clipPath id="a"><clipPath id="b"></clipPath><g clip-path="url(#c)">' +
        '<path style="clip-path:url(#c)"><text clip-path="url(#c)">a',
    );
    expect(cleaned).toContain("<text>a</text>");
    expect(cleaned).not.toContain("url(");
  });

  it("but keeps the rest of the style, and the clips after it", () => {
    expect(
      sanitizeCustomCode(
        '<svg><clipPath id="a"><rect style="fill:red;clip-path:url(#b);stroke:url(#c)"></rect>' +
          '</clipPath><rect clip-path="url(#a)"></rect><g style="clip-path:url(#a)"></g></svg>',
      ),
    ).toBe(
      '<svg><clipPath id="a"><rect style="fill:red;stroke:url(#c)"></rect>' +
        '</clipPath><rect clip-path="url(#a)"></rect><g style="clip-path:url(#a)"></g></svg>',
    );
  });

  it("with nothing carried over from code whose clip never closed", () => {
    sanitizeCustomCode('<svg><clipPath id="a"><use href="#b">');
    const code = '<svg><rect clip-path="url(#a)"></rect><clipPath id="a"></clipPath></svg>';
    expect(sanitizeCustomCode(code)).toBe(code);
  });
});

describe("isWhole: what is between two of a style's `;` (#2892)", () => {
  it.each(["fill:url(#a)", "fill:rgb(1 calc(2 + 3) 4)", "content:')'", 'content:"[{/*"', ""])(
    "a whole declaration: %j",
    (part) => {
      expect(isWhole(part)).toBe(true);
    },
  );

  it.each([
    ["a bracket not closed", "fill:url(#a"],
    ["one closed that wasn't opened", "x:)("],
    ["one closed twice", "x:(a))"],
    ["a square one opened", "x:[a"],
    ["a square one closed", "x:a]"],
    ["a curly one opened", "--x:{a"],
    ["a curly one closed", "x:a}"],
    ["a quote not closed", "x:'a"],
    ["a quote closed on another line", 'x:"\n"'],
    ["a comment", "x:/*a"],
  ])("not %s: %j", (_name, part) => {
    expect(isWhole(part)).toBe(false);
  });
});
