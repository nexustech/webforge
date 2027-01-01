// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from "vitest";
import { pastEdge } from "./phone-edge.js";

// A page that lays nothing out: each element says where it ends, as `data-right`.
const real = Object.getOwnPropertyDescriptors(Range.prototype);
const rects = (right: string | undefined) =>
  right === undefined ? [] : [{ right: Number(right), width: 10, height: 10 } as DOMRect];

beforeEach(() => {
  Object.defineProperty(document.documentElement, "clientWidth", {
    value: 375,
    configurable: true,
  });
  Element.prototype.getClientRects = function () {
    return rects((this as HTMLElement).dataset.right) as unknown as DOMRectList;
  };
  Range.prototype.getClientRects = function () {
    const { right, words } = this.commonAncestorContainer.parentElement?.dataset ?? {};
    return rects(words ?? right) as unknown as DOMRectList;
  };
  Element.prototype.checkVisibility = function () {
    return !(this as HTMLElement).classList.contains("unseen");
  };
});
afterEach(() => {
  document.body.innerHTML = "";
  Object.defineProperty(Range.prototype, "getClientRects", real.getClientRects ?? {});
});

it.each([
  ["words that fit", '<p data-right="375">Large tin</p>', false],
  ["words a rounding past it", '<p data-right="376">Large tin</p>', false],
  ["words past it", '<p data-right="377">Large tin</p>', true],
  [
    "a badge past it whose words fit",
    '<b style="background-color: red" data-right="377" data-words="365">Easy</b>',
    true,
  ],
  [
    "a badge past it with an edge alone",
    '<b style="border-right: 1px solid red" data-right="377" data-words="365">Easy</b>',
    true,
  ],
  ["room round words that fit", '<p data-right="393" data-words="365">Easy</p>', false],
  ["a picture past it", '<img alt="A tin" data-right="500">', true],
  ["a control past it", '<button data-right="500"></button>', true],
  ["a box past it with nothing in it", '<div data-right="500"></div>', false],
  ["spaces past it", '<p data-right="500">  </p>', false],
  ["a decoration", '<div aria-hidden="true"><svg data-right="500"></svg></div>', false],
  ["a picture that says nothing", '<img alt="" data-right="500">', false],
  ["something nobody sees", '<p class="unseen" data-right="500">Large</p>', false],
])("%s (#2170)", (_what, html, isPast) => {
  document.body.innerHTML = html;
  expect(pastEdge(document)).toBe(isPast);
});

it.each([
  ["a pixel, for a screen reader", "overflow-x: hidden", 1, 370, false],
  [
    "a box that fits and ends them in …",
    "overflow-x: hidden; text-overflow: ellipsis",
    90,
    370,
    false,
  ],
  [
    "a box past it that ends them in …",
    "overflow-x: hidden; text-overflow: ellipsis",
    90,
    400,
    true,
  ],
  ["a section that hides what's past it", "overflow-x: hidden", 375, 375, true],
  ["a box that cuts nothing off", "", 1, 370, true],
])("words past it in %s (#2170)", (_what, style, width, right, isPast) => {
  document.body.innerHTML = `<div style="${style}"><span data-right="500">In a new tab</span></div>`;
  const box = document.body.firstElementChild;
  if (box === null) throw new Error("no box");
  box.getBoundingClientRect = () => ({ right, width, height: 20 }) as DOMRect;
  expect(pastEdge(document)).toBe(isPast);
});

it("is reached where something round it scrolls sideways, and can (#2170)", () => {
  document.body.innerHTML =
    '<div id="box" style="overflow-x: auto"><table><tr><td data-right="500">9:00</td></tr></table></div>';
  const box = document.getElementById("box");
  if (box === null) throw new Error("no box");
  Object.defineProperty(box, "clientWidth", { value: 300 });
  Object.defineProperty(box, "scrollWidth", { value: 300, configurable: true });
  expect(pastEdge(document)).toBe(true);
  Object.defineProperty(box, "scrollWidth", { value: 500 });
  expect(pastEdge(document)).toBe(false);
});
