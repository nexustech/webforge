// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cutOffIn } from "./cut-off.js";

afterEach(() => {
  document.body.innerHTML = "";
});

/** Gives `element` the box `left`–`right`, as a browser would lay it out; happy-dom lays out none. */
function placed<T extends HTMLElement>(element: T, left: number, right: number): T {
  element.getBoundingClientRect = () => new DOMRect(left, 0, right - left, 28);
  return element;
}

/** A toolbar 0–200 px wide, its content `content` px, holding buttons at the boxes given. */
function toolbar(content: number, boxes: readonly (readonly [string, number, number])[]) {
  const bar = placed(document.createElement("div"), 0, 200);
  Object.defineProperty(bar, "clientWidth", { value: 200 });
  Object.defineProperty(bar, "scrollWidth", { value: content });
  for (const [label, left, right] of boxes) {
    const button = placed(document.createElement("button"), left, right);
    button.setAttribute("aria-label", label);
    bar.append(button);
  }
  document.body.append(bar);
  return bar;
}

describe("cutOffIn (#2729)", () => {
  it("is empty for a toolbar whose controls sit inside it, a pixel's leeway at each edge", () => {
    expect(
      cutOffIn(
        toolbar(201, [
          ["Move up", -0.5, 28],
          ["Delete", 172, 200.75],
        ]),
      ),
    ).toEqual([]);
  });

  it("names each control past either edge, and content wider than the toolbar", () => {
    expect(
      cutOffIn(
        toolbar(248, [
          ["Move up", -4, 24],
          ["Duplicate", 60, 88],
          ["Collapse all", 186, 214],
        ]),
      ),
    ).toEqual(["248 > 200", "Move up", "Collapse all"]);
  });

  it("names a select or a field with no label by its tag", () => {
    const bar = toolbar(200, []);
    bar.append(placed(document.createElement("select"), 190, 230));
    bar.append(placed(document.createElement("input"), 10, 40));
    expect(cutOffIn(bar)).toEqual(["SELECT"]);
  });

  it("runs from its own source, as Playwright's evaluate sends it", () => {
    // What `locator.evaluate(cutOffIn)` does: the function rebuilt from its text, with no module
    // around it. A helper or a constant it used would be undefined here.
    const rebuilt = new Function(`return (${cutOffIn.toString()})`)() as typeof cutOffIn;
    expect(rebuilt(toolbar(250, [["Delete", 180, 210]]))).toEqual(["250 > 200", "Delete"]);
  });
});
