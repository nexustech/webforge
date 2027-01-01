// @vitest-environment happy-dom
import { DEFAULT_THEME, HIDDEN_ATTRIBUTE, type NodeDoc, type PageDoc } from "@webforge/model";
import { renderNodesToHtml, siteLibrary } from "@webforge/site-components";
import { filledNode, KIND_CONTEXT } from "@webforge/site-components/testing";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { CanvasEngine } from "../canvas-engine.js";
import { drawnOnCanvas } from "./drawn-on-canvas.test-helper.js";
import { componentSelector, EXAMPLE_ATTRIBUTE, NOTE_ATTRIBUTE } from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";
import { settle } from "./settle.test-helper.js";

// A class, an anchor and an attribute (Advanced mode, F-ED-11) and the editor's own marks, on the
// canvas (#3202): on the same element of every kind as on the site (site-components'
// advanced-every-kind.test.tsx), and set without the element being drawn afresh.

const ADVANCED = {
  className: "own-class",
  anchorId: "own-anchor",
  attributes: { "data-own": "1" },
};

/** The first tag in `html`, its name and its attributes by name. */
function rootOf(html: string) {
  const [tag = "", name] = html.match(/^<([a-z0-9]+)[^>]*>/) ?? [];
  const attributes = Object.fromEntries(
    [...tag.matchAll(/ ([a-z][a-z0-9-]*)="([^"]*)"/g)].map(([, key = "", value]) => [key, value]),
  );
  return { name, attributes };
}

describe("what's set on an element, on the canvas (#3202)", () => {
  it.each(Object.keys(siteLibrary.components))("is on %s's root, with its marks", (type) => {
    const field = Object.entries(siteLibrary.components[type]?.fields ?? {}).find(
      ([, { kind }]) => kind === "text" || kind === "richtext",
    )?.[0];
    const node = filledNode(type, { advanced: ADVANCED });
    const marked: NodeDoc = {
      type,
      props: { ...node.props, hidden: true, note: "Check", examples: { [field ?? "text"]: true } },
    };

    const canvas = rootOf(drawnOnCanvas(marked, KIND_CONTEXT));
    const site = rootOf(renderNodesToHtml([node], siteLibrary, KIND_CONTEXT));

    const own = { id: "own-anchor", "data-own": "1" };
    expect(canvas.attributes).toMatchObject({
      ...own,
      [HIDDEN_ATTRIBUTE]: "",
      [NOTE_ATTRIBUTE]: "",
      [EXAMPLE_ATTRIBUTE]: "",
    });
    expect(site.attributes).toMatchObject(own);
    expect(canvas.attributes.class?.split(" ")).toContain("own-class");
    expect([canvas.name, canvas.attributes.class]).toEqual([site.name, site.attributes.class]);
  });
});

describe("an item on the canvas as something is first set on it (#3202)", () => {
  let engine: CanvasEngine | undefined;
  let host: HTMLElement | undefined;

  afterEach(async () => {
    engine?.destroy();
    await settle();
    host?.remove();
  });

  it("is kept as it was drawn: an open question stays open, and when it's moved", async () => {
    const question = (id: string, own: Readonly<Record<string, unknown>> = {}) =>
      filledNode("FaqItem", { id, ...own });
    const page = (...items: NodeDoc[]): PageDoc => ({
      root: { props: {} },
      content: [filledNode("Faq", { id: "faq", variant: "accordion", items })],
    });
    const at = document.body.appendChild(document.createElement("div"));
    const made = createPuckEngine({ iframe: false });
    host = at;
    engine = made;
    await act(async () => {
      made.mount(at, { library: siteLibrary, theme: { ...DEFAULT_THEME, preset: "test" } });
      made.loadPage(page(question("a"), question("b")), { header: [], footer: [] });
    });
    await settle(50);
    const shown = () => at.querySelector<HTMLDetailsElement>(`${componentSelector("a")} > details`);
    const change = async (next: PageDoc) => {
      await act(async () => made.applyChange({ page: next }));
      await settle(50);
    };
    const drawn = shown();
    if (drawn === null) throw new Error("no question");
    drawn.open = true;

    await change(page(question("a", { advanced: { className: "own-class" } }), question("b")));
    expect(shown()).toBe(drawn);
    expect(drawn.classList.contains("own-class")).toBe(true);

    const noted = question("a", { advanced: { className: "own-class" }, note: "Check" });
    await change(page(noted, question("b")));
    expect(shown()).toBe(drawn);
    expect(drawn.hasAttribute(NOTE_ATTRIBUTE)).toBe(true);

    await change(page(question("b"), noted));
    expect(shown()).toBe(drawn);
    expect(drawn.open).toBe(true);
  });
});
