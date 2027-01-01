// @vitest-environment happy-dom

import { afterEach, expect, it } from "vitest";
import { CANVAS_EMPTY_TEXT, componentSelector } from "./puck-dom.js";
import { closeCanvas, textsCanvas } from "./rich-text-canvas.test-helper.js";

/** Each text on the canvas, by its id, and whether it has nothing in it. */
const TEXTS = {
  none: ["", true],
  blank: ["<p></p>", true],
  words: ["<p>Mowing</p>", false],
  broken: ["<p>Mowing<br></p>", false],
  list: ["<ul><li><p>Mowing</p></li><li><p></p></li></ul>", false],
} as const;

afterEach(closeCanvas);

it("tells a rich text with nothing in it from one with words, as ProseMirror draws them (#1589)", async () => {
  const { host, box } = await textsCanvas(
    Object.fromEntries(Object.entries(TEXTS).map(([id, [body]]) => [id, body])),
  );
  for (const [id, [, empty]] of Object.entries(TEXTS)) {
    expect(box(id).element.isConnected, id).toBe(true);
    const drawnEmpty = host.querySelector(`${componentSelector(id)} ${CANVAS_EMPTY_TEXT}`);
    expect(drawnEmpty !== null, id).toBe(empty);
  }
});
