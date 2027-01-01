import { choicesOf, type NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import type { ComponentDef } from "./component-def.js";
import { pageOf } from "./component-test-kit.test-helper.js";
import { renderNodesToHtml } from "./render-static.js";
import { filledNode, KIND_CONTEXT } from "./testing.js";

// A class, an anchor and an attribute set in Advanced mode (F-ED-11) reach the site on one element
// of every kind, its outermost (#3202): a List and 13 kinds of item dropped them. The canvas's
// test of the same is the engine's advanced-every-kind.test.tsx.

const ADVANCED = {
  className: "own-class",
  anchorId: "own-anchor",
  attributes: { "data-own": "1" },
};

const KINDS = Object.entries(siteLibrary.components);

const drawn = (node: NodeDoc) => renderNodesToHtml([node], siteLibrary, KIND_CONTEXT);

/** Each value `def` offers of each field that lays it out or turns something on, one at a time. */
function choices(def: ComponentDef): Readonly<Record<string, unknown>>[] {
  return Object.entries(def.fields)
    .filter(([name]) => !name.startsWith("look"))
    .flatMap(([name, field]) =>
      (field.kind === "toggle" ? [true, false] : (choicesOf(field) ?? [])).map((value) => ({
        [name]: value,
      })),
    );
}

/** The slots that hold `type`, each with its component's type. */
const holdersOf = (type: string) =>
  KINDS.flatMap(([holder, def]) =>
    Object.entries(def.fields)
      .filter(([, field]) => field.kind === "slot" && field.allow?.includes(type) === true)
      .map(([slot]) => ({ holder, slot, def })),
  );

describe("what's set in Advanced mode (#3202)", () => {
  it.each(KINDS)("is on %s's outermost element, in each of its layouts", (type, def) => {
    const layouts = choices(def).filter((choice) => Object.hasOwn(choice, "variant"));
    for (const layout of [{}, ...layouts]) {
      const html = drawn(filledNode(type, { ...layout, advanced: ADVANCED }));
      const root = html.match(/^<[^>]*>/)?.[0] ?? "";

      // One that draws nothing needs content to be checked with: testing.ts's KIND_CONTENT.
      expect(root, `${JSON.stringify(layout)} draws something`).not.toBe("");
      expect(root).toMatch(/ class="(?:[^"]* )?own-class"/);
      expect(root).toContain(' id="own-anchor"');
      expect(root).toContain(' data-own="1"');
      expect(html.match(/own-class|own-anchor|data-own/g), JSON.stringify(layout)).toHaveLength(3);
    }
  });

  const items = KINDS.filter(([, def]) => def.place === "child").map(([type]) => type);

  it.each(items)("is on one element of a %s, in each choice of what holds it", (type) => {
    const holders = holdersOf(type);
    expect(holders).not.toEqual([]);
    const missed: string[] = [];
    for (const { holder, slot, def } of holders) {
      for (const choice of [{}, ...choices(def)]) {
        const item = filledNode(type, { advanced: ADVANCED });
        const page = pageOf(drawn(filledNode(holder, { ...choice, [slot]: [item] })));
        const found = [".own-class", "#own-anchor", "[data-own]"].map((each) => [
          ...page.querySelectorAll(each),
        ]);
        const [[first] = []] = found;
        if (!found.every((each) => each.length === 1 && each[0] === first)) {
          missed.push(`${holder} ${JSON.stringify(choice)}`);
        }
      }
    }
    expect(missed).toEqual([]);
  });
});
