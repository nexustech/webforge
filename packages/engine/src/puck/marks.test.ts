// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showDropMark, showOutlineChip } from "./marks.js";

/** Element `id`, drawn at `box` by its first child, as Puck wraps each element. */
function element(id: string, box: { x: number; y: number; width: number; height: number }) {
  const wrapper = document.createElement("div");
  wrapper.setAttribute("data-puck-component", id);
  const drawn = document.createElement("section");
  drawn.getBoundingClientRect = () => new DOMRect(box.x, box.y, box.width, box.height);
  wrapper.getBoundingClientRect = drawn.getBoundingClientRect;
  wrapper.append(drawn);
  return wrapper;
}

/** The canvas at its real size. */
const one = () => 1;

const marks = (kind: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-wf-mark="${kind}"]`),
];

describe("the canvas's marks (SP-8, SP-10)", () => {
  // The page, as wide as a browser would have it.
  beforeEach(() => {
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 1000,
      configurable: true,
    });
  });
  afterEach(() => document.body.replaceChildren());

  it("keeps the chip inside the page's right edge (#1667)", () => {
    document.body.append(element("a", { x: 980, y: 100, width: 20, height: 50 }));
    // The chip's own width, which nothing else drawn here asks for.
    const width = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 60, 18));

    showOutlineChip(document, "a", "Image", one);
    width.mockRestore();

    expect(marks("outline")[0]?.style.left).toBe("940px");
  });

  it("names what shows of an element in a box that scrolls, and nothing out of view (#1667)", () => {
    const row = document.createElement("div");
    row.style.overflowX = "auto";
    row.getBoundingClientRect = () => new DOMRect(100, 0, 400, 300);
    Object.defineProperty(row, "clientWidth", { value: 400 });
    Object.defineProperty(row, "clientHeight", { value: 300 });
    row.append(
      element("cut", { x: 40, y: 100, width: 200, height: 50 }),
      element("gone", { x: 900, y: 100, width: 200, height: 50 }),
    );
    document.body.append(row);

    showOutlineChip(document, "cut", "Image", one);
    expect(marks("outline")[0]?.style.left).toBe("100px");
    showOutlineChip(document, "gone", "Image", one);
    expect(marks("outline")).toHaveLength(0);
    showDropMark(document, { nodeId: "gone", place: "before", name: "Image" }, one);
    expect(marks("drop")).toHaveLength(0);
  });

  it("moves the chip with its element as a box round it scrolls, until it's taken away (#1667)", () => {
    const row = document.createElement("div");
    const at = { x: 300, y: 100, width: 200, height: 50 };
    const picture = element("a", at);
    const drawn = picture.firstElementChild;
    if (drawn === null) throw new Error("nothing drawn");
    row.append(picture);
    document.body.append(row);
    const scrolledTo = (x: number) => {
      drawn.getBoundingClientRect = () => new DOMRect(x, 100, 200, 50);
      row.dispatchEvent(new Event("scroll"));
    };

    showOutlineChip(document, "a", "Image", one);
    scrolledTo(120);
    expect(marks("outline").map((chip) => chip.style.left)).toEqual(["120px"]);

    showOutlineChip(document, null, undefined, one);
    scrolledTo(60);
    expect(marks("outline")).toHaveLength(0);
  });

  it("names an outlined element in a chip above it, one at a time, and none for null", () => {
    document.body.append(
      element("a", { x: 10, y: 100, width: 200, height: 50 }),
      element("b", { x: 10, y: 160, width: 200, height: 50 }),
    );

    showOutlineChip(document, "a", "Hero", one);
    showOutlineChip(document, "b", "Text", one);
    const [chip] = marks("outline");
    expect(marks("outline")).toHaveLength(1);
    expect(chip?.textContent).toBe("Text");
    // 18 px above its top, at its left edge.
    expect([chip?.style.left, chip?.style.top]).toEqual(["10px", "142px"]);

    showOutlineChip(document, null, undefined, one);
    expect(marks("outline")).toHaveLength(0);
  });

  it("keeps the chip inside an element at the top of the page, and its height at any zoom", () => {
    document.body.append(element("a", { x: 0, y: 4, width: 200, height: 50 }));

    // At half size the chip is 36 frame pixels tall on screen's 18: no room above.
    showOutlineChip(document, "a", "Header", () => 0.5);
    expect(marks("outline")[0]?.style.top).toBe("4px");
  });

  it("marks a drop after an element along its bottom edge, with the dragged element's chip", () => {
    document.body.append(
      element("a", { x: 10, y: 100, width: 200, height: 50 }),
      element("b", { x: 10, y: 160, width: 200, height: 50 }),
    );

    showDropMark(document, { nodeId: "a", place: "after", name: "Gallery" }, one);

    const line = document.querySelector<HTMLElement>(".wf-mark-line");
    expect([line?.style.left, line?.style.top, line?.style.width, line?.style.height]).toEqual([
      "10px",
      "149px",
      "200px",
      "1px",
    ]);
    expect(document.querySelector(".wf-mark-chip")?.textContent).toBe("Gallery");

    showDropMark(document, null, one);
    expect(marks("drop")).toHaveLength(0);
  });

  it("reads no layout to take a mark away, or for an element that isn't there (#1406)", () => {
    document.body.append(element("a", { x: 10, y: 100, width: 200, height: 50 }));
    const zoom = vi.fn(one);
    const box = vi.spyOn(Element.prototype, "getBoundingClientRect");

    showOutlineChip(document, null, undefined, zoom);
    showOutlineChip(document, "gone", "Text", zoom);
    showDropMark(document, null, zoom);
    showDropMark(document, { nodeId: "gone", place: "after", name: "Gallery" }, zoom);

    expect(zoom).not.toHaveBeenCalled();
    expect(box).not.toHaveBeenCalled();
    showOutlineChip(document, "a", "Hero", zoom);
    expect(zoom).toHaveBeenCalledOnce();
    box.mockRestore();
  });

  it("draws the line upright for an element beside its siblings, as a Columns' column", () => {
    document.body.append(
      element("left", { x: 0, y: 100, width: 300, height: 200 }),
      element("right", { x: 300, y: 100, width: 300, height: 200 }),
    );

    showDropMark(document, { nodeId: "left", place: "before", name: "Column" }, one);

    const line = document.querySelector<HTMLElement>(".wf-mark-line");
    expect([line?.style.left, line?.style.top, line?.style.width, line?.style.height]).toEqual([
      "0px",
      "100px",
      "1px",
      "200px",
    ]);
  });
});
