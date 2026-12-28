// @vitest-environment happy-dom
import { DEFAULT_THEME, type NodeDoc, type PageDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CanvasEngine } from "../canvas-engine.js";
import { createPuckEngine } from "./puck-engine.js";

// The canvas tells each item of a list whether it's the first a visitor sees (#1542), from Puck's
// own order, as the export does from the document's: the FAQ's first question starts open.

const question = (id: string, hidden = false): NodeDoc => ({
  type: "FaqItem",
  props: { id, question: id, answer: "<p>Yes.</p>", ...(hidden ? { hidden } : {}) },
});

const page = (...items: readonly NodeDoc[]): PageDoc => ({
  root: { props: {} },
  content: [{ type: "Faq", props: { id: "faq", title: "Questions", openFirst: "first", items } }],
});

/** Lets Puck's effects and deferred dispatches run. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("the first item shown on the canvas (#1542)", { timeout: 15_000 }, () => {
  let element: HTMLDivElement;
  let engine: CanvasEngine;

  beforeEach(async () => {
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, {
        library: siteLibrary,
        theme: { ...DEFAULT_THEME, preset: "test" },
      });
    });
  });

  afterEach(async () => {
    engine.destroy();
    await settle();
    element.remove();
  });

  const load = async (doc: PageDoc) => {
    await act(async () => engine.loadPage(doc, { header: [], footer: [] }));
    await settle();
  };
  const details = () => [...element.querySelectorAll<HTMLDetailsElement>("details.site-faq-item")];
  const open = () =>
    details().map(
      (one) =>
        `${one.closest("[data-puck-component]")?.getAttribute("data-puck-component")} ${one.open}`,
    );

  it("is the list's first, and another once that moves, goes or isn't published", async () => {
    await load(page(question("a"), question("b"), question("c")));
    expect(open()).toEqual(["a true", "b false", "c false"]);
    await load(page(question("b"), question("a"), question("c")));
    expect(open()).toEqual(["b true", "a false", "c false"]);
    await load(page(question("a"), question("c")));
    expect(open()).toEqual(["a true", "c false"]);
    await load(page(question("a", true), question("b", true), question("c")));
    expect(open()).toEqual(["a false", "b false", "c true"]);
  });

  it("stays closed once it's closed by hand, while it's still the first", async () => {
    await load(page(question("a"), question("b")));
    const [first] = details();
    if (first === undefined) throw new Error("no first question");
    first.open = false;
    await act(async () => engine.select("faq"));
    await settle();
    expect(open()).toEqual(["a false", "b false"]);
  });
});
