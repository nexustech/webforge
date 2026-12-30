import { boxPxName } from "@webforge/i18n";
import { t } from "@webforge/i18n/components";
import {
  BOX_SIDES,
  type BoxScope,
  type BoxSide,
  type BoxSize,
  type BoxValue,
  type Breakpoint,
  boxSizePx,
  boxValueOf,
  boxWithSides,
  PADDED_COLUMN_CLASS,
  resolveResponsive,
  responsiveBoxOf,
  SPACING_TOKENS,
  type SpacingToken,
  sidesFor,
} from "@webforge/model";
import { boxTokenPixels, type ComponentLibrary } from "@webforge/site-components";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { FieldDrag, GripPicker } from "../canvas-engine.js";
import { onFrameScrolled, textLines } from "./bar-placement.js";
import { CANVAS_HINT_ATTRIBUTE, drawnHintBox } from "./canvas-hint.js";
import { visibleSideways } from "./canvas-scroll.js";
import { canvasZoom } from "./canvas-zoom.js";
import { CHROME_COLOURS, SPACING_TINTS } from "./chrome-colours.js";
import { inEditorWindow } from "./context-menu.js";
import { startGripDrag } from "./grip-drag.js";
import {
  ACTION_BAR,
  COMPONENT,
  componentSelector,
  elementOf,
  GRIPS_HELD,
  OVERLAY,
  ROOT_DROP_ZONE,
  shownElementOf,
} from "./puck-dom.js";
import type { Box } from "./shown-box.js";
import { useViewOption } from "./view-attributes.js";

/**
 * The box that holds `element`'s padding: itself, or the column inside it of a section that is a
 * band without padding of its own (a Medium Section, #643).
 */
export function paddingBoxOf(element: Element): Element {
  return element.querySelector(`:scope > .${PADDED_COLUMN_CLASS}`) ?? element;
}

/** A `box` field of a component, as its handles need it. */
export type BoxHandleField = {
  readonly name: string;
  readonly label: string;
  readonly property: "padding" | "margin";
  readonly sides: readonly BoxSide[];
};

/** The `box` fields of component `type`, in the order its fields list them. */
export function boxHandleFields(
  library: ComponentLibrary | null,
  type: string,
): readonly BoxHandleField[] {
  const fields = library?.components[type]?.fields ?? {};
  return Object.entries(fields).flatMap(([name, field]) =>
    field.kind === "box"
      ? [{ name, label: field.label, property: field.property, sides: field.sides ?? BOX_SIDES }]
      : [],
  );
}

/**
 * The handles' styles (UI1 §3, 1.32, SP-3): thin bars, inside the element's edges for padding and
 * outside them for margin, tinted as the spacing overlay tints them (padding green, margin warm),
 * the same size on screen whatever the zoom. Top and bottom grips sit left of the middle, clear of
 * the floating + on a section's bottom edge, a margin grip to the left of its padding grip, unless
 * the selected element's bar covers them there: then they move along their edge (#1957,
 * `--wf-grip-shift`, {@link gripShift}). The
 * padding grips sit in a box over the box that holds the padding ({@link paddingBoxOf}), the
 * outline unless that is a column inside it.
 *
 * Each grip is a button 24 × 28 px on screen, its target (UI rules §3, #1821), with its 6 px bar
 * drawn in it by `::before`: `--wf-grip-at` places the button from its edge, `--wf-bar-at` the bar
 * in the button. A padding grip's target is 12 px either side of the edge, inside only the padding
 * that holds it; a margin grip's is outside the element.
 *
 * A side whose padding is too thin on screen to hold its grip ({@link TIGHT_PADDING}) has its padding
 * grip moved (#1789, {@link placeGrips}): just outside the edge (`data-tight`), its target all
 * outside, where it takes no click meant for the element's content; or, where the page has no room
 * outside the edge for it, onto the edge itself (`data-edge`), as is a margin grip with no room
 * past the page (`data-margin-edge`). There, and only there, the target is as deep as the padding
 * it sits in (`--wf-room-<side>`), 6 px at least, not 24: a target over the content would take the
 * clicks on its text, and the Edit panel's Space inside and Space outside set the same values
 * (WCAG 2.5.8's Equivalent exception; UR-12, product owner, 1 Dec 2026).
 */

/** The rules that put a grip onto its edge, its target only as deep as the room it has (#1821). */
const onEdge = (selector: (side: BoxSide) => string) =>
  BOX_SIDES.map(
    (side) =>
      `${selector(side)} { --wf-grip-at: 0px; --wf-bar-at: 0px; ` +
      `--wf-across: clamp(6px, var(--wf-room-${side}, 24px), 24px); }`,
  ).join("\n");

export const SPACING_HANDLES_CSS = `
.wf-padding-grips {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.wf-grip {
  --wf-grip-at: -12px;
  --wf-bar-at: 15px;
  --wf-across: 24px;
  position: absolute;
  box-sizing: border-box;
  padding: 0;
  border: 0;
  background: transparent;
  pointer-events: auto;
  touch-action: none;
}
.wf-grip::before {
  content: "";
  position: absolute;
  box-sizing: border-box;
  border: calc(1px / var(--wf-zoom, 1)) solid #fff;
  border-radius: calc(3px / var(--wf-zoom, 1));
  background: var(--wf-grip-tint);
}
.wf-grip[data-property="padding"] { --wf-grip-tint: ${SPACING_TINTS.padding.grip}; }
.wf-grip[data-property="margin"] { --wf-grip-tint: ${SPACING_TINTS.margin.grip}; --wf-grip-at: -24px; }
.wf-grip[data-side="top"], .wf-grip[data-side="bottom"] {
  left: calc(50% - 46px / var(--wf-zoom, 1));
  width: calc(28px / var(--wf-zoom, 1));
  height: calc(var(--wf-across) / var(--wf-zoom, 1));
  cursor: ns-resize;
}
.wf-grip[data-property="margin"][data-side="top"],
.wf-grip[data-property="margin"][data-side="bottom"] {
  left: calc(50% - 80px / var(--wf-zoom, 1));
}
/* Moved along its edge, clear of the bar (#1957, useGripShifts). */
.wf-grip[data-side="top"], .wf-grip[data-side="bottom"] { translate: var(--wf-grip-shift, 0px) 0; }
.wf-grip[data-side="left"], .wf-grip[data-side="right"] { translate: 0 var(--wf-grip-shift, 0px); }
.wf-grip[data-side="top"]::before, .wf-grip[data-side="bottom"]::before {
  left: 0;
  right: 0;
  height: calc(6px / var(--wf-zoom, 1));
}
.wf-grip[data-side="left"], .wf-grip[data-side="right"] {
  top: calc(50% - 14px / var(--wf-zoom, 1));
  width: calc(var(--wf-across) / var(--wf-zoom, 1));
  height: calc(28px / var(--wf-zoom, 1));
  cursor: ew-resize;
}
.wf-grip[data-side="left"]::before, .wf-grip[data-side="right"]::before {
  top: 0;
  bottom: 0;
  width: calc(6px / var(--wf-zoom, 1));
}
${BOX_SIDES.map(
  (side) =>
    `.wf-grip[data-side="${side}"] { ${side}: calc(var(--wf-grip-at) / var(--wf-zoom, 1)); }\n` +
    `.wf-grip[data-side="${side}"]::before { ${side}: calc(var(--wf-bar-at) / var(--wf-zoom, 1)); }`,
).join("\n")}
${BOX_SIDES.map(
  (side) =>
    `.wf-padding-grips[data-tight~="${side}"] > .wf-grip[data-side="${side}"] { --wf-grip-at: -24px; }`,
).join("\n")}
${onEdge((side) => `.wf-padding-grips[data-edge~="${side}"] > .wf-grip[data-side="${side}"]`)}
${onEdge(
  (side) =>
    `.wf-padding-grips[data-margin-edge~="${side}"] ~ .wf-grip[data-property="margin"][data-side="${side}"]`,
)}
.wf-grip-readout {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  padding: 2px 6px;
  border-radius: 4px;
  background: ${CHROME_COLOURS.readout};
  color: ${CHROME_COLOURS.onFill};
  font: 500 12px/16px system-ui, sans-serif;
  white-space: nowrap;
  pointer-events: none;
  transform: translate(-50%, -50%) scale(calc(1 / var(--wf-zoom, 1)));
}
`;

/**
 * The least padding, in pixels on screen, that holds a padding grip inside its edge: the grip's 3 px
 * gap and 6 px thickness, and 3 px between it and the content (#1789).
 */
const TIGHT_PADDING = 12;

/** The room, in pixels on screen, a grip outside its edge needs there: its 24 px target (#1821). */
const ROOM_OUTSIDE = 24;

/** What {@link pageSize} reads of the canvas's page. */
type PageDocument = {
  readonly documentElement: Pick<
    HTMLElement,
    "clientWidth" | "clientHeight" | "getBoundingClientRect"
  >;
  querySelector(
    selector: string,
  ): Pick<Element, "scrollWidth" | "scrollHeight" | "getBoundingClientRect"> | null;
};

/**
 * The size of the page the canvas shows, in its own pixels, for the room past an element's edges:
 * how far its content reaches, the sections in Puck's root drop zone, from the page's top-left, or
 * the frame's view where the page is smaller (a short page, which the frame shows above empty
 * canvas). **Never the page's own scroll size** (`documentElement.scrollWidth`, `scrollHeight`):
 * that counts what overflows the page, and the canvas's own grips and floating + do, past its
 * edges. A grip drawn half past the page's edge widened `scrollWidth` by its overflow, the next
 * measure read that as room for it there, and it stayed, the canvas scrolling sideways (#2242). The
 * canvas's chrome is drawn beside the root drop zone, not in it, so the zone's scroll size is the
 * content's alone. Not the root's box either: the page is as tall as the frame's view, its
 * sections running on below it. Without a drop zone, the root's box.
 */
export function pageSize(document: PageDocument): {
  readonly width: number;
  readonly height: number;
} {
  const view = document.documentElement;
  const page = view.getBoundingClientRect();
  const sections = document.querySelector(ROOT_DROP_ZONE);
  const zone = sections?.getBoundingClientRect();
  const content =
    sections === null || zone === undefined
      ? { width: page.width, height: page.height }
      : {
          width: zone.left - page.left + sections.scrollWidth,
          height: zone.top - page.top + sections.scrollHeight,
        };
  return {
    width: Math.max(content.width, view.clientWidth),
    height: Math.max(content.height, view.clientHeight),
  };
}

/**
 * Where the grips go, as the sides each attribute lists: padding grips moved outside their edge
 * (`data-tight`) or onto it (`data-edge`), and margin grips onto their edge (`data-margin-edge`).
 */
export type GripPlaces = {
  readonly tight: string;
  readonly edge: string;
  readonly marginEdge: string;
  /** Each side's padding on screen, whole pixels: the room a grip on the page's edge has. */
  readonly rooms: Readonly<Record<BoxSide, number>>;
};

/**
 * Where each padding grip goes (#1789), from the padding on each side and the room in the page
 * outside each edge, both in the page's own pixels, at `zoom`: a side with less padding than
 * {@link TIGHT_PADDING} on screen moves its grip outside the edge where the page has
 * {@link ROOM_OUTSIDE} for its target there, or onto the edge where it hasn't (a full-width
 * section's sides, the page's first section's top), since the canvas shows nothing past the page;
 * as does a grip inside, whose target would reach past the page's edge.
 * A margin grip without that room outside the element (`marginRoom`, from its own edges) goes onto
 * the edge too, beside the padding grip.
 */
export function placeGrips(
  padding: Readonly<Record<BoxSide, number>>,
  room: Readonly<Record<BoxSide, number>>,
  marginRoom: Readonly<Record<"top" | "bottom", number>>,
  zoom: number,
): GripPlaces {
  const tight = BOX_SIDES.filter((side) => padding[side] * zoom < TIGHT_PADDING);
  const outside = tight.filter((side) => room[side] * zoom >= ROOM_OUTSIDE);
  return {
    tight: outside.join(" "),
    // A grip with no room for its target outside: the tight ones not moved out, and those inside
    // whose target, 12 px either side of the edge, would be cut off by the page's edge (#1821).
    edge: BOX_SIDES.filter((side) =>
      tight.includes(side) ? !outside.includes(side) : room[side] * zoom < ROOM_OUTSIDE / 2,
    ).join(" "),
    marginEdge: (["top", "bottom"] as const)
      .filter((side) => marginRoom[side] * zoom < ROOM_OUTSIDE)
      .join(" "),
    rooms: {
      top: Math.floor(padding.top * zoom),
      right: Math.floor(padding.right * zoom),
      bottom: Math.floor(padding.bottom * zoom),
      left: Math.floor(padding.left * zoom),
    },
  };
}

/** The floating +'s size on screen (UI1), and its gap from an edge it sits past, a grip's. */
const ADD_SIZE = 24;
const ADD_GAP = 3;

/**
 * Where a section's floating + goes (#1826): `outside` its bottom edge, or on it moved `shift`
 * along it to the right, in the page's pixels.
 */
export type AddPlace = { readonly outside: boolean; readonly shift: number };

/** The + as it was: centred on the section's bottom edge. */
export const ADD_ON_EDGE: AddPlace = { outside: false, shift: 0 };

/**
 * Where a section's floating + goes (#1826, UI rules §8.2), so it covers none of the section's
 * text or hint. Centred on the bottom edge, half of it inside, where the section's bottom padding
 * holds that half ({@link ADD_SIZE} / 2 on screen) and none of `obstacles` reaches it; otherwise just below the edge, past
 * {@link ADD_GAP}, where the page has room for all of it there before the next section's text
 * (`roomBelow`) and none of `obstacles` is there (a bar placed below its element); otherwise on the edge, moved right along it to the first place clear of
 * `obstacles` (the texts, hints and bars it mustn't cover), inside the section and the part of
 * the page the canvas shows. The top and bottom grips sit left of the middle, so it doesn't meet
 * them; a grip moved along the edge for the bar keeps clear of it (#1957). Where no place is
 * clear, it stays centred. Boxes in the canvas's view, padding and room in
 * the page's pixels, at `zoom`.
 */
export function placeAdd(
  edge: { readonly left: number; readonly right: number; readonly bottom: number },
  paddingBottom: number,
  roomBelow: number,
  obstacles: readonly Box[],
  shown: { readonly left: number; readonly right: number },
  zoom: number,
): AddPlace {
  const half = ADD_SIZE / 2 / zoom;
  const centre = (edge.left + edge.right) / 2;
  // Only what reaches the band the + covers on the edge, across it.
  const near = obstacles.filter(
    (box) => box.bottom > edge.bottom - half && box.top < edge.bottom + half,
  );
  const across = (x: number) => near.filter((box) => box.right > x - half && box.left < x + half);
  // Centred on the edge where the padding holds its inner half and nothing reaches it there: a
  // hint drawn larger than its slot at a low zoom can (#1789).
  if (paddingBottom * zoom >= ADD_SIZE / 2 && across(centre).length === 0) return ADD_ON_EDGE;
  // Below the edge, where nothing it mustn't cover is: not a bar placed below its element.
  const below = {
    left: centre - half,
    right: centre + half,
    top: edge.bottom + ADD_GAP / zoom,
    bottom: edge.bottom + (ADD_GAP + ADD_SIZE) / zoom,
  };
  const free = !obstacles.some(
    (box) =>
      box.left < below.right &&
      box.right > below.left &&
      box.top < below.bottom &&
      box.bottom > below.top,
  );
  if (roomBelow * zoom >= ADD_SIZE + ADD_GAP && free) return { outside: true, shift: 0 };
  // From the middle, past whatever is in the way, until a place is clear or the edge runs out.
  const x = firstClearAlong(
    Math.max(centre, edge.left + half, shown.left + half),
    Math.min(edge.right, shown.right) - half,
    half,
    near.map((box) => ({ low: box.left, high: box.right })),
  );
  return x === undefined
    ? ADD_ON_EDGE
    : { outside: false, shift: Math.round((x - centre) * 10) / 10 };
}

/** A stretch along an edge: across it for a top or bottom edge, down it for a side's. */
export type Span = { readonly low: number; readonly high: number };

/**
 * The first place for the middle of a target `half` either side, from `from` towards `to` (either
 * way along an edge), where none of `spans` reaches it: past whatever is in the way, until a place
 * is clear or `to` is passed. None where nothing is clear. The section's floating + (#1826) and the
 * grips the bar would cover (#1957) are placed along their edges by it.
 */
export function firstClearAlong(
  from: number,
  to: number,
  half: number,
  spans: readonly Span[],
): number | undefined {
  const forward = to >= from;
  // The spans moved past, never in the way again: `(high + half) - half` can come out a hair below
  // `high` in floating point, and the same span would stop it at the same place for ever (#1957,
  // CI's hang at 150%). Each step passes one at least, so it ends within one step a span.
  const passed = new Set<Span>();
  for (let x = from; forward ? x <= to : x >= to; ) {
    const inTheWay = spans.filter(
      (span) => !passed.has(span) && span.high > x - half && span.low < x + half,
    );
    if (inTheWay.length === 0) return x;
    for (const span of inTheWay) passed.add(span);
    x = forward
      ? Math.max(...inTheWay.map((span) => span.high)) + half
      : Math.min(...inTheWay.map((span) => span.low)) - half;
  }
  return undefined;
}

/**
 * How far a grip moves along its edge, so the selected element's bar doesn't cover its target
 * (#1957): 0 where nothing covers it. In a narrow canvas the bar is wider than half its element, so
 * no place on the edge keeps the bar off the edge's middle, where the grips are: the grips give way
 * instead, as the floating + does. A top or bottom grip moves left first, away from the +, then
 * right; a left or right grip up first, then down. It stays on the element's edge where that has a
 * clear place; where it hasn't (a narrow element the bar spans), it goes just past the bar's end,
 * within the part of the page the canvas shows (`shown`). Where nothing is clear, it stays: the
 * keyboard still reaches it, and the Edit panel sets the same value.
 *
 * `target` is the grip's box unmoved, `obstacles` the bar and anything else it mustn't cover (the
 * +, the grips placed already), `edge` and `shown` the stretches along its edge: all in the canvas's
 * view.
 */
export function gripShift(
  target: Box,
  side: BoxSide,
  obstacles: readonly Box[],
  edge: Span,
  shown: Span,
): number {
  const acrossX = side === "top" || side === "bottom";
  const low = acrossX ? target.left : target.top;
  const high = acrossX ? target.right : target.bottom;
  const half = (high - low) / 2;
  const middle = low + half;
  // Only what reaches the band its target covers, across the edge.
  const near = obstacles.filter((box) =>
    acrossX
      ? box.bottom > target.top && box.top < target.bottom
      : box.right > target.left && box.left < target.right,
  );
  const spans = near.map((box) =>
    acrossX ? { low: box.left, high: box.right } : { low: box.top, high: box.bottom },
  );
  if (!spans.some((span) => span.high > low && span.low < high)) return 0;
  const within = (stretch: Span) => [
    firstClearAlong(middle, Math.max(stretch.low, shown.low) + half, half, spans),
    firstClearAlong(middle, Math.min(stretch.high, shown.high) - half, half, spans),
  ];
  const [placed] = [...within(edge), ...within(shown)].filter((x): x is number => x !== undefined);
  if (placed === undefined) return 0;
  // To a tenth of a pixel, rounded away from the middle: past what it moved off, never back over it.
  const shift = (placed - middle) * 10;
  return (shift > 0 ? Math.ceil(shift) : Math.floor(shift)) / 10;
}

/** Whether a changed node is a hint the canvas draws (`keepHintsOnPage`, #1789). */
const isHint = (node: Node): boolean =>
  (node as Partial<Element>).hasAttribute?.(CANVAS_HINT_ATTRIBUTE) === true;

/** Whether a node added or taken away is a hint or holds one. */
const holdsHint = (node: Node): boolean =>
  isHint(node) ||
  // Text has no `querySelector`: no hint in it.
  ((node as Partial<Element>).querySelector?.(`[${CANVAS_HINT_ATTRIBUTE}]`) ?? null) !== null;

/** Whether a change in a section moves a hint: a hint's style, or a hint come or gone. */
const movesHint = (change: MutationRecord): boolean =>
  change.type === "attributes"
    ? isHint(change.target)
    : [...change.addedNodes, ...change.removedNodes].some(holdsHint);

/**
 * Places section `nodeId`'s floating + (`add`, in its outline) by {@link placeAdd} (#1826): its
 * texts, hints and the next section's, and the editor's bars, are what it keeps clear of. Placed
 * again when the section's size, the zoom or the window changes, never for the text alone, so it
 * keeps still under the pointer while the section's text is typed; once the site's fonts load; and
 * as the canvas scrolls sideways. Sets `data-outside` and
 * `--wf-add-shift` on the +, while it's `shown`.
 */
export function useAddPlace(
  add: RefObject<HTMLButtonElement | null>,
  nodeId: string,
  shown: boolean,
): void {
  const placed = useRef("");
  const replace = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!shown) return;
    const button = add.current;
    const outline = button?.parentElement;
    const document = button?.ownerDocument;
    const view = document?.defaultView;
    if (!button || !outline || !document || !view) return;
    const outer = view.frameElement?.ownerDocument.defaultView ?? null;
    placed.current = "";
    const place = () => {
      const wrapper = document.querySelector(componentSelector(nodeId));
      const element = wrapper === null ? null : shownElementOf(wrapper);
      if (wrapper === null || element === null) return;
      const zoom = canvasZoom(outline);
      const edge = element.getBoundingClientRect();
      const frame = (view.frameElement ?? null) as HTMLElement | null;
      const sideways = frame === null ? null : visibleSideways(frame);
      // Only when its size, the zoom, the window or the part the canvas shows sideways changed:
      // not as its text is typed.
      const seen =
        sideways === null ? "" : `${Math.round(sideways.left)}-${Math.round(sideways.right)}`;
      const key = `${Math.round(edge.width)}×${Math.round(edge.height)}@${zoom}|${outer?.innerWidth}|${seen}`;
      if (key === placed.current) return;
      placed.current = key;
      const box = paddingBoxOf(element);
      const paddingBottom = Number.parseFloat(view.getComputedStyle(box).paddingBottom) || 0;
      // The next section's text starts below its top padding; with none, the page's end.
      let next = wrapper.nextElementSibling;
      while (next !== null && !next.matches(COMPONENT)) next = next.nextElementSibling;
      const nextElement = next === null ? null : shownElementOf(next);
      // To the page's own end, never its scroll size, which this + would grow (#2242, pageSize).
      let roomBelow = pageSize(document).height - (edge.bottom + view.scrollY);
      if (nextElement !== null) {
        const nextBox = paddingBoxOf(nextElement);
        const nextTop = Number.parseFloat(view.getComputedStyle(nextBox).paddingTop) || 0;
        roomBelow = nextBox.getBoundingClientRect().top + nextTop - edge.bottom;
      }
      const obstacles = [element, nextElement].flatMap((each) =>
        each === null
          ? []
          : [
              ...textLines(each),
              ...[...each.querySelectorAll<HTMLElement>(`[${CANVAS_HINT_ATTRIBUTE}]`)].map(
                drawnHintBox,
              ),
            ],
      );
      for (const bar of document.querySelectorAll(ACTION_BAR)) {
        obstacles.push(bar.getBoundingClientRect());
      }
      const shown =
        sideways === null
          ? { left: Number.NEGATIVE_INFINITY, right: Number.POSITIVE_INFINITY }
          : { left: sideways.left - view.scrollX, right: sideways.right - view.scrollX };
      const where = placeAdd(edge, paddingBottom, roomBelow, obstacles, shown, zoom);
      button.toggleAttribute("data-outside", where.outside);
      if (where.shift === 0) button.style.removeProperty("--wf-add-shift");
      else button.style.setProperty("--wf-add-shift", `${where.shift}px`);
    };
    replace.current = place;
    place();
    // The section's size: the outline is drawn over it.
    const resizes = new view.ResizeObserver(() => place());
    resizes.observe(outline);
    outer?.addEventListener("resize", place);
    // The canvas scrolled sideways, at 100% or more: the part it shows moved (PR 1901's review).
    // Once a frame, however many scrolls it brings.
    let scrolled = 0;
    const stopOuterScroll = onFrameScrolled(outer, view.frameElement, () => {
      if (scrolled === 0) {
        scrolled = view.requestAnimationFrame(() => {
          scrolled = 0;
          place();
        });
      }
    });
    // Placed again, whatever its key: once the site's fonts load, which size its text and hints
    // afresh (a hint wraps one way in the fallback font and another in the site's).
    const fontsLoaded = () => {
      placed.current = "";
      place();
    };
    document.fonts?.addEventListener("loadingdone", fontsLoaded);
    // A hint drawn afresh: `keepHintsOnPage` gives it the room it wraps in, and moves it, after the
    // + is first placed, and as the zoom and the window change (#1789). A hint's style, or a hint
    // come or gone, such as a button's once it's turned off, even with no style written for it
    // (PR 1901's review); never text typed in the section.
    const hintsChanged = new view.MutationObserver((changes) => {
      if (changes.some(movesHint)) fontsLoaded();
    });
    const section = document.querySelector(componentSelector(nodeId));
    if (section !== null) {
      hintsChanged.observe(section, {
        attributes: true,
        attributeFilter: ["style"],
        childList: true,
        subtree: true,
      });
    }
    return () => {
      hintsChanged.disconnect();
      resizes.disconnect();
      outer?.removeEventListener("resize", place);
      stopOuterScroll();
      if (scrolled !== 0) view.cancelAnimationFrame(scrolled);
      document.fonts?.removeEventListener("loadingdone", fontsLoaded);
      replace.current = null;
    };
  }, [add, nodeId, shown]);
  // A change of zoom draws the outline again, at the same size: placed again by its key.
  useLayoutEffect(() => replace.current?.());
}

/** Where a grip is, its shift along its edge (#1957) taken away. */
function unshifted(grip: HTMLElement, side: BoxSide): Box {
  const box = grip.getBoundingClientRect();
  return shiftedBy(box, side, -(Number.parseFloat(grip.style.getPropertyValue(GRIP_SHIFT)) || 0));
}

/** `box` moved `shift` along `side`'s edge: across it for a top or bottom edge, down a side's. */
function shiftedBy(box: Box, side: BoxSide, shift: number): Box {
  return side === "top" || side === "bottom"
    ? { left: box.left + shift, top: box.top, right: box.right + shift, bottom: box.bottom }
    : { left: box.left, top: box.top + shift, right: box.right, bottom: box.bottom + shift };
}

/**
 * The most times in a second {@link useGripShifts} moves the grips: past it, a loop is likely,
 * whatever its cause, and they're held where they are for a second (#1957). A drag of the canvas's
 * size moves them up to once a frame, so it may meet this too: they're then a moment late.
 */
const PLACINGS_A_SECOND = 20;

/** The custom property a grip is moved along its edge by, in the page's pixels (#1957). */
const GRIP_SHIFT = "--wf-grip-shift";

const isSide = (side: string | undefined): side is BoxSide =>
  BOX_SIDES.some((each) => each === side);

/** A box, its edges to the pixel: what {@link useGripShifts} places again for. */
const boxKey = (box: Box) =>
  `${Math.round(box.left)},${Math.round(box.top)},${Math.round(box.right)},${Math.round(box.bottom)}`;

/**
 * Moves the grips in `outline` (`grips`' parent) along their edges, clear of the selected element's
 * bar (#1957, {@link gripShift}), as `--wf-grip-shift`. Only that element's bar, in the same Puck
 * overlay: a hovered element's chip comes and goes under the pointer, and a grip that moved for it
 * would move away from the pointer as it went to press it. The +, and the grips placed before, count
 * as obstacles too.
 *
 * Placed again, once a frame, when the bar or the + moves or changes size (`followPlacement` and
 * `useAddPlace` write their styles, and the zoom moves them too), when the element changes size, as
 * the canvas scrolls and as the window changes, and only when one of their boxes has changed: never
 * as text is typed, which moves none of them. Neither the bar nor the + reads the grips, so placing
 * them never moves the others.
 */
function useGripShifts(grips: RefObject<HTMLElement | null>, nodeId: string): void {
  useLayoutEffect(() => {
    const outline = grips.current?.parentElement;
    const document = outline?.ownerDocument;
    const view = document?.defaultView;
    if (!outline || !document || !view) return;
    const outer = view.frameElement?.ownerDocument.defaultView ?? null;
    const overlay = outline.closest(OVERLAY);
    const bars = () => [...(overlay?.querySelectorAll<HTMLElement>(ACTION_BAR) ?? [])];
    const resizes = new view.ResizeObserver(() => schedule());
    let placedFor = "";
    /** Places the grips, unless nothing they're placed by has moved: whether it placed them. */
    const place = (): boolean => {
      const element = elementOf(document, nodeId);
      if (element === null || element === undefined) return false;
      const edges = element.getBoundingClientRect();
      const barBoxes = bars()
        .map((bar) => {
          resizes.observe(bar);
          return bar.getBoundingClientRect();
        })
        .filter((box) => box.width > 0 && box.height > 0);
      const frame = (view.frameElement ?? null) as HTMLElement | null;
      const sideways = frame === null ? null : visibleSideways(frame);
      // A moved grip must add nothing to what the page scrolls: a transformed box counts, and a page
      // grown by its own grip moved the bar, then the grip, again (#1957, CI's hang). Across, inside
      // the page's width without its scrollbar, and the part the canvas shows; down, inside its own
      // element's edge, past which a grip could make the page taller and the frame grow to fit it.
      const width = document.documentElement.clientWidth;
      const shownX =
        sideways === null
          ? { low: 0, high: width }
          : {
              low: Math.max(0, sideways.left - view.scrollX),
              high: Math.min(width, sideways.right - view.scrollX),
            };
      const add = outline.querySelector(".wf-add")?.getBoundingClientRect();
      const obstacles: Box[] = [...barBoxes, ...(add === undefined ? [] : [add])];
      const key = `${[edges, ...obstacles].map(boxKey).join("|")}|${shownX.low}-${shownX.high}`;
      if (key === placedFor) return false;
      placedFor = key;
      for (const grip of outline.querySelectorAll<HTMLElement>(".wf-grip")) {
        const side = grip.dataset.side;
        if (!isSide(side)) continue;
        const target = unshifted(grip, side);
        const acrossX = side === "top" || side === "bottom";
        const shift = gripShift(
          target,
          side,
          obstacles,
          acrossX ? { low: edges.left, high: edges.right } : { low: edges.top, high: edges.bottom },
          acrossX ? shownX : { low: edges.top, high: edges.bottom },
        );
        if (shift === 0) grip.style.removeProperty(GRIP_SHIFT);
        else grip.style.setProperty(GRIP_SHIFT, `${shift}px`);
        obstacles.push(shiftedBy(target, side, shift));
      }
      return true;
    };
    let pending = 0;
    // When it last moved them: past PLACINGS_A_SECOND in a second, they're held (#1957).
    const placings: number[] = [];
    let held = 0;
    const schedule = () => {
      if (pending !== 0 || held !== 0) return;
      pending = view.requestAnimationFrame((now) => {
        pending = 0;
        while (placings.length > 0 && (placings[0] ?? now) < now - 1000) placings.shift();
        if (placings.length >= PLACINGS_A_SECOND) {
          // On the window's timeline, as the canvas's start-up is: the developer tools show it,
          // and a test can look for it.
          view.performance.mark(GRIPS_HELD);
          held = view.setTimeout(() => {
            held = 0;
            placings.length = 0;
            schedule();
          }, 1000);
          return;
        }
        if (place()) placings.push(now);
      });
    };
    place();
    resizes.observe(outline);
    // The bar moved, or came or went, or the + moved (`useAddPlace`, which never reads the grips):
    // their styles and the +'s place are the only ones written here that count.
    const barMoved = new view.MutationObserver((changes) => {
      if (
        changes.some((change) =>
          change.type === "attributes"
            ? change.target instanceof view.Element &&
              // `followPlacement` moves the bar by a wrapper around it: its style counts too.
              (change.target.matches(`${ACTION_BAR}, .wf-add`) ||
                change.target.querySelector(ACTION_BAR) !== null)
            : [...change.addedNodes, ...change.removedNodes].some(
                (node) =>
                  node instanceof view.Element &&
                  (node.matches(ACTION_BAR) || node.querySelector(ACTION_BAR) !== null),
              ),
        )
      ) {
        schedule();
      }
    });
    if (overlay !== null) {
      barMoved.observe(overlay, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["style", "data-outside"],
      });
    }
    outer?.addEventListener("resize", schedule);
    const stopScroll = onFrameScrolled(outer, view.frameElement, schedule);
    return () => {
      resizes.disconnect();
      barMoved.disconnect();
      outer?.removeEventListener("resize", schedule);
      stopScroll();
      if (pending !== 0) view.cancelAnimationFrame(pending);
      if (held !== 0) view.clearTimeout(held);
    };
  }, [grips, nodeId]);
}

/** No grip moved: every side holds its padding grip inside. */
const IN_PLACE: GripPlaces = {
  tight: "",
  edge: "",
  marginEdge: "",
  rooms: { top: 24, right: 24, bottom: 24, left: 24 },
};

const samePlaces = (a: GripPlaces, b: GripPlaces) =>
  a.tight === b.tight &&
  a.edge === b.edge &&
  a.marginEdge === b.marginEdge &&
  BOX_SIDES.every((side) => a.rooms[side] === b.rooms[side]);

/** The rooms of `places` as the CSS reads them, `--wf-room-<side>`, in pixels on screen. */
const roomStyle = (places: GripPlaces) =>
  Object.fromEntries(
    BOX_SIDES.map((side) => [`--wf-room-${side}`, `${places.rooms[side]}px`]),
  ) as CSSProperties;

/** No inset: the padding grips on the outline's edges. */
const NO_INSET: Readonly<Record<BoxSide, number>> = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Which way a drag makes a side larger: padding grows as its grip goes in, towards the content,
 * margin as its grip goes out, away from the element.
 */
function growth(property: BoxHandleField["property"], side: BoxSide): number {
  const inward = side === "top" || side === "left" ? 1 : -1;
  return property === "padding" ? inward : -inward;
}

/**
 * A side's size as the grip's name says it: the Edit panel's Default or size, or px, which Simple
 * mode calls "Custom" and Advanced names, as the picker and the Edit panel do (C4a, #1830).
 */
function sizeName(size: BoxSize | undefined, advanced: boolean): string {
  if (size === undefined) return t("editPanel.box.default");
  return typeof size === "number" ? boxPxName(size, advanced, "alone") : t(`field.spacing.${size}`);
}

/** The token whose size is nearest `pixels`. */
function nearestToken(property: BoxHandleField["property"], pixels: number): SpacingToken {
  const sizes = boxTokenPixels(property);
  let best: SpacingToken = "none";
  for (const token of SPACING_TOKENS) {
    if (Math.abs(sizes[token] - pixels) < Math.abs(sizes[best] - pixels)) best = token;
  }
  return best;
}

/**
 * Whether a drag from a side's `px` to `pixels` has reached a size: up to there it keeps the px, so
 * a small drag doesn't turn 13 px into a size at once (C4a, #1943's review); from there it snaps.
 */
function reachesSize(property: BoxHandleField["property"], px: number, pixels: number): boolean {
  const moved = pixels - px;
  return Object.values(boxTokenPixels(property)).some(
    (size) =>
      size !== px &&
      Math.sign(size - px) === Math.sign(moved) &&
      Math.abs(moved) >= Math.abs(size - px),
  );
}

const sameBox = (a: BoxValue, b: BoxValue) => BOX_SIDES.every((side) => a[side] === b[side]);

/** The modifier keys a press or a key held. */
type HeldKeys = Pick<PointerEvent, "shiftKey" | "ctrlKey" | "metaKey">;

/**
 * The sides a grip sets with `keys` held ({@link sidesFor}): its own; with Shift the side across
 * too; with Ctrl/Cmd+Shift every side. A drag and the picker choose them the same way.
 */
function scopeOf(keys: HeldKeys): BoxScope {
  if (!keys.shiftKey) return "side";
  return keys.ctrlKey || keys.metaKey ? "every" : "pair";
}

/** The attribute giving each grip its place in the order Tab and the arrows meet them. */
const GRIP_INDEX = "data-wf-grip";

/** The keys that move between a selection's grips (#1830), and which way. */
const GRIP_STEPS: Readonly<Record<string, -1 | 1>> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
};

/** What the readout shows while a grip is dragged. */
type Readout = { readonly field: BoxHandleField; readonly side: BoxSide; readonly token: string };

/** Props of {@link SpacingHandles}. */
export type SpacingHandlesProps = {
  /** The selected element, as the canvas shows it. */
  readonly nodeId: string;
  readonly fields: readonly BoxHandleField[];
  /** The element's props now. */
  readonly props: Readonly<Record<string, unknown>> | undefined;
  /**
   * The device view the canvas shows, whose value a drag changes: as the app writes it, which a
   * custom width's frame can't be trusted to say while it resizes.
   */
  readonly breakpoint: () => Breakpoint;
  readonly onFieldDrag: (drag: FieldDrag) => void;
  /** A grip pressed without a drag, or Enter or Space on it: its picker (#1830). */
  readonly onGripPicker: (picker: GripPicker) => void;
};

/**
 * Grips on the selected element's edges for its padding and margin (1.32, F-ED-25). Dragging one
 * sets that side to the token nearest where it is let go, shown live and as one undo step. With
 * Shift the side across changes too, with Ctrl/Cmd+Shift every side. Alt-click sets the side back
 * to the element's own spacing ("Default"). Esc cancels a drag.
 *
 * A press let go without a drag, or Enter or Space on a grip, asks for its picker instead (#1830),
 * with the sides the keys held chose. The grips are one Tab stop, the last one used, and the arrow
 * keys move between them; their keys go no further, so Enter never starts editing text.
 */
export function SpacingHandles({
  nodeId,
  fields,
  props,
  breakpoint: shownBreakpoint,
  onFieldDrag,
  onGripPicker,
}: SpacingHandlesProps) {
  // Every grip in the order Tab and the arrows meet them: padding, then margin, as drawn.
  const order = (["padding", "margin"] as const).flatMap((property) =>
    fields
      .filter((field) => field.property === property)
      .flatMap((field) => field.sides.map((side) => ({ field, side }))),
  );

  // The grip the keyboard's Tab reaches, one for the whole selection (#1830): the last one used,
  // the first again for another element.
  const [tabStop, setTabStop] = useState({ nodeId, index: 0 });
  const stopAt = tabStop.nodeId === nodeId && tabStop.index < order.length ? tabStop.index : 0;
  const [readout, setReadout] = useState<Readout | null>(null);
  // Cancels the drag going on, if any: grips that go mid-drag (the selection or the mode changed)
  // leave no listeners behind, and no change half made.
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), []);
  // The padding box's edges, in from the outline's: where the padding grips go.
  const paddingGrips = useRef<HTMLSpanElement>(null);
  const [inset, setInset] = useState(NO_INSET);
  // The sides too thin to hold their padding grip inside, and where those grips go.
  const [places, setPlaces] = useState(IN_PLACE);
  const remeasure = useRef<(() => void) | null>(null);
  const advanced = useViewOption(paddingGrips, "advanced");
  // Clear of the selected element's bar (#1957).
  useGripShifts(paddingGrips, nodeId);
  useLayoutEffect(() => {
    const grips = paddingGrips.current;
    const outline = grips?.parentElement;
    const document = grips?.ownerDocument;
    const frame = document?.defaultView;
    if (!outline || !document || !frame) return;
    const measure = () => {
      const element = elementOf(document, nodeId);
      const box = element ? paddingBoxOf(element) : undefined;
      if (box === undefined) {
        setInset(NO_INSET);
        setPlaces(IN_PLACE);
        return;
      }
      const shown = box.getBoundingClientRect();
      const outer = (element ?? box).getBoundingClientRect();
      const style = frame.getComputedStyle(box);
      // The page's own size, never its scroll size: a grip past its edge would read the room it
      // took there as room for itself, and stay (#2242, pageSize).
      const page = pageSize(document);
      const left = shown.left + frame.scrollX;
      const top = shown.top + frame.scrollY;
      // By the zoom now: a change of zoom renders the outline again, which measures again below.
      const placed = placeGrips(
        {
          top: Number.parseFloat(style.paddingTop) || 0,
          right: Number.parseFloat(style.paddingRight) || 0,
          bottom: Number.parseFloat(style.paddingBottom) || 0,
          left: Number.parseFloat(style.paddingLeft) || 0,
        },
        {
          top,
          right: page.width - (left + shown.width),
          bottom: page.height - (top + shown.height),
          left,
        },
        {
          top: outer.top + frame.scrollY,
          bottom: page.height - (outer.bottom + frame.scrollY),
        },
        canvasZoom(outline),
      );
      setPlaces((now) => (samePlaces(now, placed) ? now : placed));
      if (box === element) {
        setInset(NO_INSET);
        return;
      }
      const around = outline.getBoundingClientRect();
      const next = {
        top: Math.round(shown.top - around.top),
        right: Math.round(around.right - shown.right),
        bottom: Math.round(around.bottom - shown.bottom),
        left: Math.round(shown.left - around.left),
      };
      setInset((now) => (BOX_SIDES.every((side) => now[side] === next[side]) ? now : next));
    };
    // The column moves as the outline resizes. A change of width adds or takes the column away
    // in the canvas, which can draw it after these grips render, without resizing the outline;
    // and the site's styles for a class it was just given arrive later, into the frame's head.
    const resizes = new frame.ResizeObserver(() => measure());
    resizes.observe(outline);
    const changes = new frame.MutationObserver(() => measure());
    const wrapper = document.querySelector(componentSelector(nodeId));
    if (wrapper !== null) {
      changes.observe(wrapper, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
    }
    changes.observe(document.head, { childList: true, subtree: true, characterData: true });
    remeasure.current = measure;
    measure();
    return () => {
      resizes.disconnect();
      changes.disconnect();
      remeasure.current = null;
    };
  }, [nodeId]);
  useLayoutEffect(() => remeasure.current?.());

  const begin = (
    event: ReactPointerEvent<HTMLButtonElement>,
    field: BoxHandleField,
    side: BoxSide,
  ) => {
    // Not a click on the element underneath: no selecting, no dragging it.
    event.stopPropagation();
    event.preventDefault();
    if (event.button !== 0 || cancelDrag.current !== null) {
      return;
    }
    const grip = event.currentTarget;
    const frame = grip.ownerDocument.defaultView;
    // Puck wraps each element in a `div` of its own: the element is its child.
    const element = elementOf(grip.ownerDocument, nodeId);
    if (!frame || element === null || element === undefined) {
      return;
    }
    const before = shownValue(field);
    const report = (phase: FieldDrag["phase"], value: BoxValue) =>
      onFieldDrag({ phase, nodeId, field: field.name, value });

    if (event.altKey) {
      report("start", before);
      report("commit", boxWithSides(before, [side], undefined));
      return;
    }

    const measured = field.property === "padding" ? paddingBoxOf(element) : element;
    const start = Number.parseFloat(
      frame.getComputedStyle(measured)[`${field.property}${capital(side)}`],
    );
    // A side in px starts from its px, which it keeps until the drag reaches a size.
    const px = boxSizePx(before[side]);
    const startPixels = px ?? (Number.isNaN(start) ? 0 : start);
    const vertical = side === "top" || side === "bottom";
    const direction = growth(field.property, side);
    const from = vertical ? event.clientY : event.clientX;
    let current = before;
    // A drag starts once the pointer leaves the click's slop: a press let go before that opens
    // the picker instead, and changes nothing (#1830).
    let started = false;
    const held: HeldKeys = {
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
    };
    const move = (moved: PointerEvent) => {
      if (!started) {
        started = true;
        report("start", before);
      }
      const delta = ((vertical ? moved.clientY : moved.clientX) - from) * direction;
      const pixels = startPixels + delta;
      const kept = px !== undefined && !reachesSize(field.property, px, pixels) ? px : undefined;
      const token = kept === undefined ? nearestToken(field.property, pixels) : undefined;
      const shown = token === undefined ? sizeName(kept, advanced) : t(`field.spacing.${token}`);
      // Drawn again only when what it says changes, not on every move.
      setReadout((last) =>
        last?.field === field && last.side === side && last.token === shown
          ? last
          : { field, side, token: shown },
      );
      const next = boxWithSides(before, sidesFor(scopeOf(moved), side, field.sides), token ?? kept);
      if (!sameBox(next, current)) {
        current = next;
        report("update", next);
      }
    };
    const finished = () => {
      cancelDrag.current = null;
      setReadout(null);
    };
    cancelDrag.current = startGripDrag({
      grip,
      pointerId: event.pointerId,
      frame,
      onMove: move,
      onCommit: () => {
        finished();
        report("commit", current);
      },
      onCancel: () => {
        finished();
        if (started) report("cancel", before);
      },
      click: {
        at: { x: event.clientX, y: event.clientY },
        onClick: () => {
          finished();
          openPicker(grip, field, side, held);
        },
      },
    });
  };

  /** The field's value for the device the canvas shows, as a drag and the picker start from. */
  const shownValue = (field: BoxHandleField): BoxValue =>
    boxValueOf(resolveResponsive(responsiveBoxOf(props?.[field.name]), shownBreakpoint()));

  const openPicker = (grip: HTMLElement, field: BoxHandleField, side: BoxSide, keys: HeldKeys) => {
    // The grip and the band of the page its side takes: the picker opens past both, so it never
    // covers the side it sets, flipped or not (#1830).
    const element = elementOf(grip.ownerDocument, nodeId);
    const box = unionOf(
      grip.getBoundingClientRect(),
      element === null || element === undefined ? null : sideBand(element, field, side),
    );
    const from = inEditorWindow(grip.ownerDocument, box.left, box.top);
    const to = inEditorWindow(grip.ownerDocument, box.right, box.bottom);
    onGripPicker({
      nodeId,
      field: field.name,
      side,
      label: field.label,
      sides: field.sides,
      scope: scopeOf(keys),
      value: shownValue(field),
      ...from,
      width: to.x - from.x,
      height: to.y - from.y,
      // Into the canvas's frame first: the picker had the focus in the editor's window.
      focusGrip: () => {
        (grip.ownerDocument.defaultView?.frameElement as HTMLElement | null | undefined)?.focus();
        grip.focus();
      },
    });
  };

  /** A grip's own keys (#1830), kept from the canvas's shortcuts: Enter edits text there. */
  const onGripKey = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    field: BoxHandleField,
    side: BoxSide,
    index: number,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      openPicker(event.currentTarget, field, side, event);
      return;
    }
    // A plain arrow only: with Ctrl, Cmd or Alt held it's the app's shortcut (select the child…).
    const step = event.ctrlKey || event.metaKey || event.altKey ? undefined : GRIP_STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const next = (index + step + order.length) % order.length;
    // Its focus makes it the Tab stop.
    event.currentTarget.ownerDocument
      .querySelector<HTMLElement>(`[${GRIP_INDEX}="${next}"]`)
      ?.focus();
  };

  // The room each side's grip has on the page's edge, on every grip: the margin grips aren't in
  // the padding grips' box.
  const rooms = roomStyle(places);
  const grips = (property: BoxHandleField["property"]) =>
    order
      .map((grip, index) => ({ ...grip, index }))
      .filter(({ field }) => field.property === property)
      .map(({ field, side, index }) => {
        const size = shownValue(field)[side];
        return (
          <button
            key={`${field.name}-${side}`}
            type="button"
            tabIndex={index === stopAt ? 0 : -1}
            aria-label={t("canvas.spacing.readout", {
              field: field.label,
              side: t(`field.side.${side}`),
              size: sizeName(size, advanced),
            })}
            className="wf-grip wf-focus"
            data-property={field.property}
            data-side={side}
            {...{ [GRIP_INDEX]: index }}
            style={rooms}
            data-wf-tip={t("canvas.spacing.handle", {
              field: field.label,
              side: t(`field.side.${side}`),
            })}
            onPointerDown={(event) => begin(event, field, side)}
            onClick={(event) => event.stopPropagation()}
            onFocus={() =>
              setTabStop((last) =>
                last.nodeId === nodeId && last.index === index ? last : { nodeId, index },
              )
            }
            onKeyDown={(event) => onGripKey(event, field, side, index)}
          />
        );
      });

  return (
    <>
      <span
        ref={paddingGrips}
        className="wf-padding-grips"
        style={inset}
        data-tight={places.tight === "" ? undefined : places.tight}
        data-edge={places.edge === "" ? undefined : places.edge}
        data-margin-edge={places.marginEdge === "" ? undefined : places.marginEdge}
      >
        {grips("padding")}
      </span>
      {grips("margin")}
      {readout === null ? null : (
        <span className="wf-grip-readout">
          {t("canvas.spacing.readout", {
            field: readout.field.label,
            side: t(`field.side.${readout.side}`),
            size: readout.token,
          })}
        </span>
      )}
    </>
  );
}

/** An edge-aligned box, in the canvas document's pixels. */
type Edges = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

/** The box holding `a` and `b`; `a` without a `b`. */
function unionOf(a: Edges, b: Edges | null): Edges {
  if (b === null) return a;
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

/**
 * The band of the page `field`'s `side` of `element` takes, in the canvas document: its padding
 * inside that edge, or its margin outside it. Zero deep for a side with none.
 */
export function sideBand(element: Element, field: BoxHandleField, side: BoxSide): Edges {
  const measured = field.property === "padding" ? paddingBoxOf(element) : element;
  const edge = measured.getBoundingClientRect();
  const view = measured.ownerDocument.defaultView;
  const size = Number.parseFloat(
    view?.getComputedStyle(measured)[`${field.property}${capital(side)}`] ?? "",
  );
  const depth = Number.isNaN(size) ? 0 : size;
  const whole = { left: edge.left, top: edge.top, right: edge.right, bottom: edge.bottom };
  // Into the box for padding, out of it for margin.
  const inward = field.property === "padding" ? 1 : -1;
  switch (side) {
    case "top": {
      const far = edge.top + inward * depth;
      return { ...whole, top: Math.min(edge.top, far), bottom: Math.max(edge.top, far) };
    }
    case "bottom": {
      const far = edge.bottom - inward * depth;
      return {
        ...whole,
        top: Math.min(edge.bottom, far),
        bottom: Math.max(edge.bottom, far),
      };
    }
    case "left": {
      const far = edge.left + inward * depth;
      return { ...whole, left: Math.min(edge.left, far), right: Math.max(edge.left, far) };
    }
    case "right": {
      const far = edge.right - inward * depth;
      return {
        ...whole,
        left: Math.min(edge.right, far),
        right: Math.max(edge.right, far),
      };
    }
  }
}

const capital = <T extends string>(side: T) =>
  `${side.charAt(0).toUpperCase()}${side.slice(1)}` as Capitalize<T>;
