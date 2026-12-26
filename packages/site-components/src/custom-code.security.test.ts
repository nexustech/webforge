// Security review S22 (docs/reviews/2026-10-30-security-review.md), restored by #659.
import { describe, expect, it } from "vitest";
import { sanitizeCustomCode } from "./custom-code.js";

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
    '<use href="#b"></use>',
    '<use xlink:href="https://evil.example/a#b"></use>',
    '<animate attributeName="href" to="javascript:x()"></animate>',
    '<set attributeName="xlink:href" to="javascript:x()"></set>',
    "<script>x()</script>",
    "<style>*{fill:url(https://evil.example/a)}</style>",
    '<image href="https://evil.example/a.png"></image>',
    '<foreignObject><iframe src="https://evil.example"></iframe></foreignObject>',
  ])("loses what's in it: %s", (inside) => {
    expect(cleaned("", inside)).toBe(BARE);
  });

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

it("drops a web address after a same-document one in clip-path (#2833)", () => {
  expect(
    sanitizeCustomCode('<svg><rect clip-path="url(#c) url(https://evil.example/c)"></rect></svg>'),
  ).toBe("<svg><rect></rect></svg>");
});
