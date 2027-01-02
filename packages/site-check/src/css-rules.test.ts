import { describe, expect, it } from "vitest";
import { cssRules, matchesNothing, selectorNeeds, unusedCssRules } from "./css-rules.js";

const used = { classes: new Set(["btn", "hero", "md:flex"]), ids: new Set(["about"]) };

describe("cssRules (6.8)", () => {
  it("finds rules at the top level and in grouping at-rules, where their selectors are", () => {
    const css = [
      "/* a { } */",
      '@import url("x.css");',
      ".btn, .hero > p { color: red; }",
      "@media (min-width: 40rem) {",
      '  #about::before { content: "}"; }',
      "}",
      "@font-face { font-family: X; src: url(x.woff2); }",
      "@keyframes spin { from { opacity: 0 } 50% { opacity: 1 } }",
      ".card { & .title { color: blue; } }",
    ].join("\n");
    const rules = cssRules(css);

    expect(rules.map((rule) => rule.selectors)).toEqual([
      [".btn", ".hero > p"],
      ["#about::before"],
      [".card"],
    ]);
    const [first] = rules;
    expect(css.slice(first?.from, first?.to)).toBe(".btn, .hero > p");
  });

  it("says what a selector needs, leaving out what it can match without", () => {
    expect(selectorNeeds(".btn.big:hover > #about a[href='#x']")).toEqual({
      classes: ["btn", "big"],
      ids: ["about"],
    });
    expect(selectorNeeds(".md\\:flex:not(.hidden) :is(.a, .b)")).toEqual({
      classes: ["md:flex"],
      ids: [],
    });
    expect(selectorNeeds("body, *, :root")).toEqual({ classes: [], ids: [] });
  });

  it("reports a rule only when none of its selectors can match", () => {
    expect(matchesNothing(".btn", used)).toBe(false);
    expect(matchesNothing(".buton", used)).toBe(true);
    expect(matchesNothing("#contact", used)).toBe(true);
    expect(
      unusedCssRules(".buton { } .btn, .gone { } section p { } .md\\:flex { }", used).map(
        (rule) => rule.selector,
      ),
    ).toEqual([".buton"]);
  });

  it("leaves out attribute selectors and functions, however they're written", () => {
    const classes = (selector: string) => selectorNeeds(selector).classes;

    expect(classes(".a[title=']'] .b")).toEqual(["a", "b"]);
    expect(classes('.a[title="x.y] .b"] .c')).toEqual(["a", "c"]);
    // Never closed, so it's no attribute selector.
    expect(classes(".a[title .b")).toEqual(["a", "b"]);
    expect(classes(".a:not(.b:is(.c, .d) .e)::slotted(.f) .g")).toEqual(["a", "g"]);
    // Plain brackets aren't a function, and neither is what they're in.
    expect(classes(".a:is((.b) .c:not(.d))")).toEqual(["a", "b", "c"]);
    expect(classes(".a:is(.b:not(.c)")).toEqual(["a", "b"]);
  });

  // Each of the first two took the square of its length, and the last a pass for each bracket: 20 KB
  // took 1 to 4 s (#3232). Read once, it takes well under a second.
  const LENGTH = 1_000_000;
  const MOST_MS = 30_000;
  it.each([
    ["[", "["],
    ['["', '["'],
    [":a( and as many )", `${":a(".repeat(LENGTH / 4)}${")".repeat(LENGTH / 4)}`],
  ])("reads a selector of nothing but %s in one pass", (_, unended) => {
    const selector = unended.repeat(Math.ceil(LENGTH / unended.length));
    const started = Date.now();

    selectorNeeds(selector);

    expect(Date.now() - started).toBeLessThan(MOST_MS);
  });

  it("starts a rule at its selector, not at the comments above it (#1223)", () => {
    const css = "/* The price list */\n/* Winter */ .prices { margin: 0 }\n\n/* a */\n.hero {}";
    expect(cssRules(css).map(({ from, to }) => css.slice(from, to))).toEqual([".prices", ".hero"]);
  });

  it("reads past comments that never close in one pass, and takes out those that do", () => {
    // In strings, which the rules are read past, so all of them reach one selector.
    const started = Date.now();
    const [rule] = cssRules(`${'"/*"'.repeat(LENGTH / 4)}{}`);

    expect(Date.now() - started).toBeLessThan(MOST_MS);
    expect(rule?.selector).toHaveLength(LENGTH);
    expect(cssRules("/* a */.b/* c */.d/**/{}").map(({ selector }) => selector)).toEqual([".b .d"]);
  });
});
