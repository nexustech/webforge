// @vitest-environment happy-dom

import { DEFAULT_THEME, type NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { siteLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { CanvasEngine } from "../canvas-engine.js";
import {
  COMPONENT,
  COMPONENT_ATTRIBUTE,
  EMPTY_DROP_ZONE,
  SPACED_LIST_ITEM,
  UNSEEN_LIST_ITEM,
} from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";
import { settle } from "./settle.test-helper.js";

// What the canvas's own styles pick out of the site's lists and empty places, so they're laid out as
// on the site (#3048, #3052, #3201), on the components a site is made of. How they're then drawn is
// e2e/app/canvas-matches-site.spec.ts's.

let element: HTMLDivElement;
let engine: CanvasEngine | undefined;

/** Draws `content` and `footer` on a canvas of their own. */
async function draw(content: readonly NodeDoc[], footer: readonly NodeDoc[] = []): Promise<void> {
  element = document.createElement("div");
  document.body.append(element);
  const made = createPuckEngine({ iframe: false });
  engine = made;
  await act(async () => {
    made.mount(element, { library: siteLibrary, theme: { ...DEFAULT_THEME, preset: "test" } });
    made.loadPage(
      { root: { props: {} }, content: [...content] },
      { header: [], footer: [...footer] },
    );
  });
  await settle(50);
}

afterEach(async () => {
  await act(async () => engine?.destroy());
  element.remove();
});

/** The ids of the elements that `selector` finds: each wrapper's, or the one each is in. */
const found = (selector: string) =>
  [...element.querySelectorAll(selector)].map((each) =>
    each.closest(COMPONENT)?.getAttribute(COMPONENT_ATTRIBUTE),
  );

const listOf = (id: string, items: readonly NodeDoc[], props = {}) =>
  testNode("Section", `${id}-in`, { content: [testNode("List", id, { items, ...props })] });
const item = (id: string, props = {}) => testNode("ListItem", id, { text: id, ...props });
const step = (id: string, props = {}) =>
  testNode("Step", id, { title: id, text: "<ol><li><p>In its text</p></li></ol>", ...props });

describe("a numbered list's item that a visitor wouldn't see (#3048)", () => {
  it("is one that isn't published, and the place of one being dragged, in any numbered list", async () => {
    await draw([
      testNode("Steps", "steps", { items: [step("a", { hidden: true }), step("b"), step("c")] }),
      listOf("list", [item("d"), item("e", { hidden: true }), item("f")], { style: "numbers" }),
    ]);

    // Never the items of a text inside one.
    expect(found(UNSEEN_LIST_ITEM)).toEqual(["a", "e"]);

    const held = element.querySelector(`[${COMPONENT_ATTRIBUTE}="b"]`);
    const place = held?.cloneNode(true) as Element;
    place.setAttribute("data-dnd-placeholder", "");
    place.setAttribute(COMPONENT_ATTRIBUTE, "its place");
    held?.after(place);
    expect(found(UNSEEN_LIST_ITEM)).toEqual(["a", "its place", "e"]);
  });

  it("isn't one of a whole list that isn't published, which keeps its numbers", async () => {
    await draw([
      testNode("Steps", "steps", { hidden: true, items: [step("a"), step("b")] }),
      listOf("list", [item("c"), item("d")], { style: "numbers", hidden: true }),
    ]);

    expect(found(UNSEEN_LIST_ITEM)).toEqual([]);
  });
});

describe("a bulleted list's item that isn't published (#3048)", () => {
  it("keeps its bullet, which counts nothing", async () => {
    await draw([listOf("list", [item("a", { hidden: true }), item("b")], { style: "bullets" })]);

    expect(found(UNSEEN_LIST_ITEM)).toEqual([]);
  });
});

describe("a List's items, apart as on the site (#3201)", () => {
  it.each([
    ["bullets", {}],
    ["numbers", {}],
    ["plain", {}],
    ["bullets", { icon: "check", entrance: "fade" }],
  ])("are all but the last, with %s and %o", async (style, more) => {
    await draw([listOf("list", [item("a"), item("b"), item("c")], { style, ...more })]);

    expect(found(SPACED_LIST_ITEM)).toEqual(["a", "b"]);
  });
});

describe("an empty place (#3052)", () => {
  const column = (id: string, content: readonly NodeDoc[] = []) =>
    testNode("FooterColumn", id, { content });

  it.each(["columns", "centred"])(
    "is a Footer's column with nothing in it, %s",
    async (variant) => {
      const columns = [
        column("empty"),
        column("filled", [testNode("Text", "text", { text: "<p>Open daily</p>" })]),
        column("empty too"),
      ];
      await draw([], [testNode("Footer", "footer", { variant, columns })]);

      // The zone in it: happy-dom can't read `EMPTY_PLACE_WRAPPER`, which has a path inside `:has()`.
      expect(found(EMPTY_DROP_ZONE)).toEqual(["empty", "empty too"]);
    },
  );
});
