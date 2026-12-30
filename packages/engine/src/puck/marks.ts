import type { DropMark } from "../canvas-engine.js";
import { CHROME_COLOURS } from "./chrome-colours.js";
import { COMPONENT, componentSelector, elementOf } from "./puck-dom.js";
import { shownBox, startInPage } from "./shown-box.js";
import { ensureStyle } from "./styles.js";

/**
 * Marks drawn on the canvas for something outside it: the name chip of an element outlined from a
 * Layers row or a breadcrumb (SP-10), and where a layer dragged in Layers would land (SP-8). They
 * sit in a layer of their own over the page, in the editor's accent as the element bar is (LF-3),
 * the same size on screen whatever the zoom, and take no clicks.
 */

/** How tall a chip is on screen, in pixels: it sits that far above its element. */
const CHIP_HEIGHT = 18;

const MARKS_STYLE_ATTRIBUTE = "data-wf-marks";

const MARKS_CSS = `
.wf-mark-chip {
  position: absolute;
  height: ${CHIP_HEIGHT}px;
  padding: 2px 6px;
  box-sizing: border-box;
  border-radius: 3px;
  background: var(--wf-primary, ${CHROME_COLOURS.primary});
  color: var(--wf-primary-foreground, ${CHROME_COLOURS.primaryForeground});
  font: 600 11px/14px system-ui, sans-serif;
  white-space: nowrap;
  pointer-events: none;
  z-index: 2147483001;
  transform: scale(calc(1 / var(--wf-zoom, 1)));
  transform-origin: left top;
}
.wf-mark-line {
  position: absolute;
  background: var(--wf-primary, ${CHROME_COLOURS.primary});
  pointer-events: none;
  z-index: 2147483001;
}
`;

/** What a mark is for: each kind is drawn and taken away on its own. */
type MarkKind = "outline" | "drop";

/** Takes the marks of `kind` off the canvas `doc`. */
function clear(doc: Document, kind: MarkKind): void {
  for (const mark of doc.querySelectorAll(`[data-wf-mark="${kind}"]`)) mark.remove();
}

/** A new mark of `kind` in `doc`'s page, with `className`; its position is the caller's. */
function addMark(doc: Document, kind: MarkKind, className: string): HTMLElement {
  ensureStyle(doc, MARKS_STYLE_ATTRIBUTE, MARKS_CSS);
  const mark = doc.createElement("div");
  mark.className = className;
  mark.setAttribute("data-wf-mark", kind);
  mark.setAttribute("aria-hidden", "true");
  doc.body.append(mark);
  return mark;
}

/**
 * What shows of the box element `nodeId` draws on the page, or its wrapper's where it draws none:
 * nothing for one a box round it has scrolled out of view (a Gallery's Row, #1667).
 */
function boxOf(doc: Document, nodeId: string): DOMRect | undefined {
  const element = elementOf(doc, nodeId) ?? doc.querySelector(componentSelector(nodeId));
  return element === null ? undefined : (shownBox(element) ?? undefined);
}

/**
 * A chip naming `name` at (`left`, `top`) in the viewport, `zoom` being the canvas's scale: above
 * that point, or just below it where there is no room above (the top of the page), and inside the
 * page's right edge, or it would give the page a sideways scroll (#1667).
 */
function addChip(
  doc: Document,
  kind: MarkKind,
  name: string,
  left: number,
  top: number,
  zoom: number,
): void {
  const view = doc.defaultView;
  const chip = addMark(doc, kind, "wf-mark-chip");
  chip.textContent = name;
  const above = CHIP_HEIGHT / zoom;
  const pageTop = top + (view?.scrollY ?? 0);
  const start = startInPage(doc, left, chip.getBoundingClientRect().width);
  chip.style.left = `${start + (view?.scrollX ?? 0)}px`;
  chip.style.top = `${pageTop >= above ? pageTop - above : pageTop}px`;
}

/** What stops each canvas document's outline chip following the boxes in the page that scroll. */
const stopFollowing = new WeakMap<Document, () => void>();

/**
 * Names the outlined element `nodeId` in a chip above its top-left corner, as its bar names a
 * hovered one (SP-10); `null`, or no name, takes the chip away. It follows its element as a box
 * around it scrolls: choosing a picture in Layers brings it into its Gallery's Row (#1667). `zoom` gives the canvas's scale,
 * which reads the layout: asked only for a chip it draws, so taking one away reads none (#1406).
 */
export function showOutlineChip(
  doc: Document | undefined,
  nodeId: string | null,
  name: string | undefined,
  zoom: () => number,
): void {
  if (doc === undefined) return;
  stopFollowing.get(doc)?.();
  stopFollowing.delete(doc);
  clear(doc, "outline");
  if (nodeId === null || name === undefined) return;
  const draw = () => {
    clear(doc, "outline");
    const box = boxOf(doc, nodeId);
    if (box !== undefined) addChip(doc, "outline", name, box.left, box.top, zoom());
  };
  draw();
  // The page's own scroll takes the chip with it.
  const onScroll = (event: Event) => {
    if (event.target !== doc) draw();
  };
  doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
  stopFollowing.set(doc, () => doc.removeEventListener("scroll", onScroll, { capture: true }));
}

/**
 * Whether element `nodeId` sits beside a sibling rather than above or below it (a Columns'
 * column): its drop line is then upright, at its left or right edge.
 */
function besideSiblings(doc: Document, nodeId: string, box: DOMRect): boolean {
  const wrapper = doc.querySelector(componentSelector(nodeId));
  const siblings = [wrapper?.previousElementSibling, wrapper?.nextElementSibling];
  return siblings.some((sibling) => {
    if (sibling === null || sibling === undefined || !sibling.matches(COMPONENT)) return false;
    const other = sibling.getBoundingClientRect();
    return other.top < box.bottom && other.bottom > box.top;
  });
}

/**
 * Marks where a layer dragged in Layers would land (SP-8): a 1 px line in the accent along the
 * edge of element `mark.nodeId` it would go before or after, with the dragged element's chip at
 * the start of the line. `null` takes the mark away. `zoom` gives the canvas's scale, as for
 * `showOutlineChip`: asked only for a mark it draws.
 */
export function showDropMark(
  doc: Document | undefined,
  mark: DropMark | null,
  zoom: () => number,
): void {
  if (doc === undefined) return;
  clear(doc, "drop");
  if (mark === null) return;
  const box = boxOf(doc, mark.nodeId);
  const view = doc.defaultView;
  if (box === undefined || view === null) return;
  const scale = zoom();
  const thickness = 1 / scale;
  const line = addMark(doc, "drop", "wf-mark-line");
  const upright = besideSiblings(doc, mark.nodeId, box);
  const after = mark.place === "after";
  // The line's start, in the viewport: where the chip goes too.
  const left = upright && after ? box.right - thickness : box.left;
  const top = !upright && after ? box.bottom - thickness : box.top;
  line.style.left = `${left + view.scrollX}px`;
  line.style.top = `${top + view.scrollY}px`;
  line.style.width = `${upright ? thickness : box.width}px`;
  line.style.height = `${upright ? box.height : thickness}px`;
  addChip(doc, "drop", mark.name, left, top, scale);
}
