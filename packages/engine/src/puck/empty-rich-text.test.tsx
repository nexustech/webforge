// @vitest-environment happy-dom

import { DEFAULT_THEME, type PageDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { act } from "react";
import { expect, it } from "vitest";
import { CANVAS_EMPTY_TEXT } from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";

const library: ComponentLibrary = {
  components: {
    Text: {
      label: "Text",
      fields: { body: { kind: "richtext", label: "Text", inline: true } },
      defaults: { body: "" },
      render: ({ id, values }) => <div className={`t-${id}`}>{values.body as never}</div>,
    },
  },
};

/** Each text on the canvas, by its id, and whether it has nothing in it. */
const TEXTS = {
  none: ["", true],
  blank: ["<p></p>", true],
  words: ["<p>Mowing</p>", false],
  broken: ["<p>Mowing<br></p>", false],
  list: ["<ul><li><p>Mowing</p></li><li><p></p></li></ul>", false],
} as const;

it("tells a rich text with nothing in it from one with words, as ProseMirror draws them (#1589)", async () => {
  const element = document.createElement("div");
  document.body.append(element);
  const page: PageDoc = {
    root: { props: {} },
    content: Object.entries(TEXTS).map(([id, [body]]) => ({ type: "Text", props: { id, body } })),
  };
  const engine = createPuckEngine({ iframe: false });
  await act(async () => {
    engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
    engine.loadPage(page, { header: [], footer: [] });
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  for (const [id, [, empty]] of Object.entries(TEXTS)) {
    expect(element.querySelector(`.t-${id} .ProseMirror`), id).not.toBeNull();
    expect(element.querySelector(`.t-${id} ${CANVAS_EMPTY_TEXT}`) !== null, id).toBe(empty);
  }
  engine.destroy();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  element.remove();
});
