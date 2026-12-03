// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { CANVAS_HINT_ATTRIBUTE, drawnHintBox, hintPlace, keepHintsOnPage } from "./canvas-hint.js";

/** A hint `text` long, its slot `left` px from the page's left edge. */
function hintAt(left: number, text: string): HTMLElement {
  const hint = document.createElement("span");
  hint.setAttribute(CANVAS_HINT_ATTRIBUTE, text);
  hint.textContent = text;
  hint.getBoundingClientRect = () => ({ left }) as DOMRect;
  document.body.append(hint);
  return hint;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("keepHintsOnPage (#1789)", () => {
  it("wraps a hint at the page's right edge, in two lines at most, moved left only for that", () => {
    // 10 px a character, on a page 1000 px wide.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      font: "",
      measureText: (text: string) => ({ width: text.length * 10 }),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    const near = hintAt(100, "x".repeat(20));
    const edge = hintAt(880, "x".repeat(20));
    const corner = hintAt(950, "x".repeat(20));

    const stop = keepHintsOnPage(document);
    const at = (hint: HTMLElement) => [
      hint.style.getPropertyValue("--wf-hint-shift"),
      hint.style.getPropertyValue("--wf-hint-room"),
    ];

    // 200 px from 100 ends at 300: as it is.
    expect(at(near)).toEqual(["", ""]);
    // 120 px to the edge, 60% of its 200: two lines there, where it is.
    expect(at(edge)).toEqual(["", "120px"]);
    // 50 px to the edge: moved 70 px left for two lines of 120.
    expect(at(corner)).toEqual(["70px", "120px"]);
    stop();
  });

  it("places a hint wider than the page from as far left as two lines of 60% of it need", () => {
    expect(hintPlace(100, 200, 1000)).toBeUndefined();
    expect(hintPlace(600, 1500, 1000)).toEqual({ shift: 200, room: 600 });
    expect(hintPlace(0, 1500, 1000)).toBeUndefined();
  });

  it("does nothing where it can't measure text", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const hint = hintAt(900, "x".repeat(20));
    keepHintsOnPage(document)();
    expect(hint.style.getPropertyValue("--wf-hint-shift")).toBe("");
  });
});

describe("drawnHintBox (#1826)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("is the ::after's laid-out box with its padding, centred on the slot, moved left as drawn", () => {
    const hint = document.createElement("span");
    hint.setAttribute(CANVAS_HINT_ATTRIBUTE, "Turn on a button");
    document.body.append(hint);
    hint.getBoundingClientRect = () => new DOMRect(16, 513, 992, 24);
    hint.style.setProperty("--wf-hint-shift", "10px");
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      pseudo === "::after"
        ? ({
            boxSizing: "content-box",
            width: "947.5px",
            height: "43px",
            paddingLeft: "6px",
            paddingRight: "6px",
            paddingTop: "0px",
            paddingBottom: "0px",
          } as CSSStyleDeclaration)
        : real(element, pseudo),
    );
    // Its middle is the slot's, 525; drawn from 16 less the 10 it's moved, 959.5 wide.
    expect(drawnHintBox(hint)).toEqual({ left: 6, top: 503.5, right: 965.5, bottom: 546.5 });
  });
});
