import { OWN_FILLED_MAX } from "@webforge/site-components";
import { parse } from "parse5";
import { describe, expect, it } from "vitest";
import { staysInPlace } from "../src/drawing-parse.js";

const stays = (html: string) => staysInPlace(html, parse);

/** A run of random numbers below `n`, the same each time. */
function randomFrom(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

describe("what a component drew, read as a browser reads it (#2163)", () => {
  it.each([
    '<div class="card"><h2>Cakes</h2><p>Fresh <a href="#x">daily</a></p></div>',
    "<table><caption>Hours</caption><thead><tr><th>Day</th></tr></thead><tbody><tr><td>Mon</td></tr></tbody></table>",
    "<ul><li>One<ul><li>Two</li></ul></li></ul>",
    '<svg viewBox="0 0 1 1"><g><path d="M0 0h1"></path></g></svg>',
    '<div data-wf-field="blurb"></div>',
    // Written wrongly, but moved about in its own element only.
    "<p>One<div>Two</div></p>",
    "<table><p>One</p></table>",
    "Only text",
    "",
  ])("stays in its place: %s", (html) => {
    expect(stays(html)).toBe(true);
  });

  it.each([
    // The one the merge review of PR 2969 found.
    "<table><main><table><tr><td>x</td></tr></table></main></table>",
    "</div><p>x</p>",
    "<b><i>x",
    "<li>x</li>",
    "<tr><td>x</td></tr>",
    "<td>x</td>",
    "<!--",
    "<svg><title>",
  ])("doesn't: %s", (html) => {
    expect(stays(html)).toBe(false);
  });

  it("is told of random drawings made of table tags: each kept is all in its own section", () => {
    const random = randomFrom(2163);
    const TAGS = "table tbody tr td th caption colgroup main section div p a b ul li".split(" ");
    const draw = (depth: number): string => {
      const tag = TAGS[random(depth % 2 === 0 ? 7 : TAGS.length)] ?? "table";
      const inside = depth > 4 ? 0 : random(3);
      return `<${tag}>${Array.from({ length: inside }, () => draw(depth + 1)).join("")}x</${tag}>`;
    };
    const drawings = Array.from({ length: 3_000 }, () => draw(0));
    const kept = drawings.filter(stays);

    expect(kept.length).toBeGreaterThan(200);
    expect(kept.length).toBeLessThan(drawings.length);
    for (const html of kept) {
      const page = parse(
        `<!doctype html><body><main><section>${html}</section><p>after</p></main></body>`,
      );
      const body = page.childNodes.flatMap((each) => ("childNodes" in each ? each.childNodes : []));
      const main = body.find((each) => each.nodeName === "body");
      const [only, ...others] = main !== undefined && "childNodes" in main ? main.childNodes : [];
      expect(others, html).toEqual([]);
      const names = only !== undefined && "childNodes" in only ? only.childNodes : [];
      expect(
        names.map((each) => each.nodeName),
        html,
      ).toEqual(["section", "p"]);
    }
  });

  it("reads the longest an element can be, however deep", () => {
    const pair = OWN_FILLED_MAX / 2;
    expect(stays(`${"<div>".repeat(pair / 10)}${"</div>".repeat(pair / 10)}`)).toBe(true);
  });
});
