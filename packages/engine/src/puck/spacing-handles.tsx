import { t } from "@webforge/i18n/components";
import {
  BOX_SIDES,
  type BoxSide,
  type BoxValue,
  type Breakpoint,
  boxValueOf,
  resolveResponsive,
  responsiveBoxOf,
  SPACING_TOKENS,
  type SpacingToken,
} from "@webforge/model";
import {
  boxTokenPixels,
  type ComponentLibrary,
  PADDED_COLUMN_CLASS,
} from "@webforge/site-components";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { FieldDrag } from "../canvas-engine.js";
import { canvasZoom } from "./canvas-zoom.js";
import { startGripDrag } from "./grip-drag.js";
import { componentSelector, elementOf } from "./puck-dom.js";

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
 * the floating + on a section's bottom edge, a margin grip to the left of its padding grip. The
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
/** The grips' solid tints (SP-3): the spacing overlay's, strong enough to grab. */
const GRIP_TINT = { margin: "#e8913a", padding: "#5f9e45" } as const;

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
.wf-grip[data-property="padding"] { --wf-grip-tint: ${GRIP_TINT.padding}; }
.wf-grip[data-property="margin"] { --wf-grip-tint: ${GRIP_TINT.margin}; --wf-grip-at: -24px; }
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
  background: #1f1f1f;
  color: #fff;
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

/** The side across from `side`. */
const OPPOSITE: Readonly<Record<BoxSide, BoxSide>> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/**
 * Which way a drag makes a side larger: padding grows as its grip goes in, towards the content,
 * margin as its grip goes out, away from the element.
 */
function growth(property: BoxHandleField["property"], side: BoxSide): number {
  const inward = side === "top" || side === "left" ? 1 : -1;
  return property === "padding" ? inward : -inward;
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

/** `box` with `sides` set to `token`, or unset (each side's own spacing) for `undefined`. */
function withSides(
  box: BoxValue,
  sides: readonly BoxSide[],
  token: SpacingToken | undefined,
): BoxValue {
  const next: { -readonly [K in BoxSide]?: SpacingToken } = {};
  for (const side of BOX_SIDES) {
    const size = sides.includes(side) ? token : box[side];
    if (size !== undefined) next[side] = size;
  }
  return next;
}

const sameBox = (a: BoxValue, b: BoxValue) => BOX_SIDES.every((side) => a[side] === b[side]);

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
};

/**
 * Grips on the selected element's edges for its padding and margin (1.32, F-ED-25). Dragging one
 * sets that side to the token nearest where it is let go, shown live and as one undo step. With
 * Shift the side across changes too, with Ctrl/Cmd+Shift every side. Alt-click sets the side back
 * to the element's own spacing ("Default"). Esc cancels a drag. The grips are for the mouse; the
 * Edit panel sets the same values from the keyboard.
 */
export function SpacingHandles({
  nodeId,
  fields,
  props,
  breakpoint: shownBreakpoint,
  onFieldDrag,
}: SpacingHandlesProps) {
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
      const page = document.documentElement;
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
          right: page.scrollWidth - (left + shown.width),
          bottom: page.scrollHeight - (top + shown.height),
          left,
        },
        {
          top: outer.top + frame.scrollY,
          bottom: page.scrollHeight - (outer.bottom + frame.scrollY),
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
    // The value for the device the canvas shows.
    const breakpoint = shownBreakpoint();
    const before = boxValueOf(resolveResponsive(responsiveBoxOf(props?.[field.name]), breakpoint));
    const report = (phase: FieldDrag["phase"], value: BoxValue) =>
      onFieldDrag({ phase, nodeId, field: field.name, value });

    if (event.altKey) {
      report("start", before);
      report("commit", withSides(before, [side], undefined));
      return;
    }

    const measured = field.property === "padding" ? paddingBoxOf(element) : element;
    const start = Number.parseFloat(
      frame.getComputedStyle(measured)[`${field.property}${capital(side)}`],
    );
    const startPixels = Number.isNaN(start) ? 0 : start;
    const vertical = side === "top" || side === "bottom";
    const direction = growth(field.property, side);
    const from = vertical ? event.clientY : event.clientX;
    let current = before;
    report("start", before);

    const sidesFor = (moved: PointerEvent): readonly BoxSide[] => {
      if (moved.shiftKey && (moved.ctrlKey || moved.metaKey)) return field.sides;
      const across = OPPOSITE[side];
      return moved.shiftKey && field.sides.includes(across) ? [side, across] : [side];
    };
    const move = (moved: PointerEvent) => {
      const delta = ((vertical ? moved.clientY : moved.clientX) - from) * direction;
      const token = nearestToken(field.property, startPixels + delta);
      setReadout({ field, side, token: t(`field.spacing.${token}`) });
      const next = withSides(before, sidesFor(moved), token);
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
        report("cancel", before);
      },
    });
  };

  // The room each side's grip has on the page's edge, on every grip: the margin grips aren't in
  // the padding grips' box.
  const rooms = roomStyle(places);
  const grips = (property: BoxHandleField["property"]) =>
    fields
      .filter((field) => field.property === property)
      .flatMap((field) =>
        field.sides.map((side) => (
          <button
            key={`${field.name}-${side}`}
            type="button"
            tabIndex={-1}
            aria-hidden
            className="wf-grip"
            data-property={field.property}
            data-side={side}
            style={rooms}
            data-wf-tip={t("canvas.spacing.handle", {
              field: field.label,
              side: t(`field.side.${side}`),
            })}
            onPointerDown={(event) => begin(event, field, side)}
            onClick={(event) => event.stopPropagation()}
          />
        )),
      );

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

const capital = <T extends string>(side: T) =>
  `${side.charAt(0).toUpperCase()}${side.slice(1)}` as Capitalize<T>;
