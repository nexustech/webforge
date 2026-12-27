/**
 * Puck's DOM contract (R8, ADR 0004): each selector and private API of Puck's that the engine
 * relies on, named here and nowhere else. Puck's class names are CSS-module hashes that keep their
 * readable part (`_PuckCanvas-root_1a2b3`), matched by that part; its data attributes are its
 * markup. `puck-dom.test.tsx` mounts Puck and checks that each one still matches, so a Puck upgrade
 * that changes them fails `pnpm check` before the E2E suite does.
 *
 * React-free, so the E2E tests and the canvas styles worker import it too, as
 * `@webforge/engine/puck-dom` (A20).
 */

import {
  HIDDEN_ATTRIBUTE,
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  TURNED_CARD_CLASS,
  UNPUBLISHED_BADGE_CLASS,
} from "@webforge/model";

// Where a canvas hint's text is drawn, for the floating + and its E2E test alike (#1826).
export { drawnHintBox } from "./canvas-hint.js";

/** The attribute on each component's wrapper on the canvas, which holds the element's id. */
export const COMPONENT_ATTRIBUTE = "data-puck-component";

/**
 * Marks an element with a note (UX-17, #868) on the canvas, which outlines it; the export never
 * draws a note, so never this either.
 */
export const NOTE_ATTRIBUTE = "data-webforge-note";

/**
 * Marks an element with a text that holds an example (#1228, WN-3) on the canvas, which outlines
 * it; the export never draws the mark, so never this either.
 */
export const EXAMPLE_ATTRIBUTE = "data-webforge-example";

/**
 * The notice the canvas draws for one of the site's own components with nothing to show (C1,
 * #2159): its name and why, in a dashed box, in its place. A build leaves it out.
 */
export const NOT_READY_CLASS = "wf-not-ready";

/**
 * Marks one of the site's own components that shows only the canvas's hints, for a picture or a
 * link not chosen yet (#2163): a build leaves it out, so it's no section of the page's.
 */
export const LEFT_OUT_ATTRIBUTE = "data-webforge-left-out";

/** The class the canvas gives the page's drop zone, its list of sections (config.tsx). */
export const SECTIONS_ZONE_CLASS = "wf-sections";

/**
 * Every second section of the canvas that a visitor would see (2.13d, A19), for the canvas's CSS
 * (`themeCss`'s `evenSections`): each section is in a wrapper of Puck's in the page's drop zone,
 * and only wrappers of a shown section count, never one hidden in Layers (which the export leaves
 * out) or Puck's place for a dragged one. Nor one of the site's own components with nothing to
 * show, whose notice (`NOT_READY_CLASS`) isn't a section, or only hints ({@link
 * LEFT_OUT_ATTRIBUTE}): a build leaves it out (C5, #2163).
 */
export const CANVAS_EVEN_SECTIONS = `.${SECTIONS_ZONE_CLASS} > :nth-child(even of :has(> section:not([${HIDDEN_ATTRIBUTE}], [${LEFT_OUT_ATTRIBUTE}]))) > section`;

/** dnd-kit's placeholder for the element being dragged, where it would drop. */
const DND_PLACEHOLDER = "[data-dnd-placeholder]";

/** On Puck's wrapper of a card: one a visitor would see, neither unpublished nor the placeholder. */
const SEEN = `:not(:has(> .${UNPUBLISHED_BADGE_CLASS}), ${DND_PLACEHOLDER})`;

/**
 * A child of a row on the canvas that holds a card taking its turn of the theme's colours (#1641),
 * for the canvas's CSS (`themeCss`'s `turningCards`): Puck's wrapper of one that a visitor would
 * see, so a card set to *Don't Publish* leaves the colours after it as the export has them. It's
 * told by its badge, which is in the wrapper of any card, as {@link HIDDEN_ATTRIBUTE} is only on one
 * whose root is an HTML element. Nor does dnd-kit's placeholder count, which is beside the card
 * being dragged: so while it's held, that card and the rest have the colours they'd drop in.
 */
export const CANVAS_TURNING_CARD = `:has(> .${TURNED_CARD_CLASS})${SEEN}`;

/**
 * A child of a list on the canvas that holds a row with a picture (#1635), for the canvas's CSS
 * (`themeCss`'s `pictureRows`): Puck's wrapper of one that a visitor would see, told as {@link
 * CANVAS_TURNING_CARD} tells it. The rows with a place for a picture, shown while none has one, are
 * counted among themselves.
 */
export const CANVAS_PICTURE_ROWS = [PICTURE_ROW_CLASS, PICTURE_PLACE_CLASS].map(
  (row) => `:has(> .${row})${SEEN}`,
);

/** Any component's wrapper on the canvas. */
export const COMPONENT = `[${COMPONENT_ATTRIBUTE}]`;

/**
 * A child of a row on the canvas that a visitor would see (#1589), for the canvas's CSS
 * (`themeCss`'s `shownCards`): Puck's wrapper of a card, unless it's unpublished or dnd-kit's
 * placeholder, each told as {@link CANVAS_TURNING_CARD} tells it. So a single published plan is as
 * wide as its section on the canvas, as on the site, with an unpublished one beside it.
 */
export const CANVAS_SHOWN_CARD = `${COMPONENT}${SEEN}`;

/**
 * The wrapper of the element `id` on the canvas. Inside the quoted value only `"` and `\` need
 * escaping, so it needs no `CSS.escape`, which the page has and Node, where the E2E specs build
 * their locators, hasn't (#1977).
 */
export function componentSelector(id: string): string {
  return `[${COMPONENT_ATTRIBUTE}="${id.replace(/["\\]/g, "\\$&")}"]`;
}

/**
 * The element node `id` draws: Puck wraps each element in a `div` of its own, which can be wider
 * than the element (a Small Image in a wide column).
 */
export function elementOf(document: Document, id: string): Element | null | undefined {
  const wrapper = document.querySelector(componentSelector(id));
  return wrapper === null ? undefined : shownElementOf(wrapper);
}

/**
 * What to measure for the element in Puck's `wrapper`: the element it draws, or the wrapper itself
 * when that element has no box of its own (a table row, laid out through its wrapper, 6.16c).
 */
export function shownElementOf(wrapper: Element): Element | null {
  const element = wrapper.firstElementChild;
  const view = wrapper.ownerDocument.defaultView;
  return element !== null && view?.getComputedStyle(element).display === "contents"
    ? wrapper
    : element;
}

/** The outline the canvas draws around the element pointed at (`chrome.tsx`, #1977). */
export const HOVERED_OUTLINE = '.wf-outline[data-state="hover"]';

/** The outline the canvas draws around the selected element (`chrome.tsx`, #1977). */
export const SELECTED_OUTLINE = '.wf-outline[data-state="selected"]';

/** Puck's overlay over a component on the canvas, which holds its outline and action bar. */
export const OVERLAY = "[data-puck-overlay]";

/** An item of Puck's drawer: the Add panel's drag sources are drawn as these. */
export const DRAWER_ITEM = "[data-puck-drawer-item]";

/** The page's own drop zone, which holds its top-level elements. */
export const ROOT_DROP_ZONE = '[data-puck-dropzone="root:default-zone"]';

/** The attribute Puck gives each drop zone, naming it (#1977). */
export const DROP_ZONE_ATTRIBUTE = "data-puck-dropzone";

/** Any drop zone: the page's, or a slot's, which holds an element's elements (a Table's rows). */
export const COMPONENT_DROP_ZONE = `[${DROP_ZONE_ATTRIBUTE}]`;

/**
 * A drop zone that holds something: Puck marks it so. Its class, rather than `:has()` on what's in
 * it (#1338): a `:has()` rule on the canvas makes every change on a large page restyle far more of
 * it, a tenth of a second on each undo.
 */
const DROP_ZONE_WITH_CHILDREN = '[class*="_DropZone--hasChildren_"]';

/**
 * A table row's wrapper on the canvas (6.16c): the wrapper of an element in a table's body, which
 * is the slot's drop zone (`as: "tbody"`) and holds only rows. The canvas styles (`chrome.tsx`)
 * draw the wrapper as the row, keyed on the body, never on a component's name. No `:has()`:
 * see {@link DROP_ZONE_WITH_CHILDREN}.
 */
export const TABLE_ROW_WRAPPER = `tbody${COMPONENT_DROP_ZONE} > ${COMPONENT}`;

/**
 * An element in a row that wraps on the canvas (#1511): in a slot's drop zone with `flex-wrap`, as
 * rows of cards are (`CARD_ROWS`), the element inside its wrapper. On the site the element is the
 * row's item, and the browser stretches it to its row's height; on the canvas Puck's wrapper is
 * the item, and the one stretched. The canvas styles (`chrome.tsx`) make the element fill its
 * wrapper, so cards in a row are the same height on the canvas as on the site. It reaches every
 * slot that wraps, a row of buttons too, which the site stretches alike; an element that sets its
 * own `align-self` there would fill its wrapper on the canvas all the same.
 */
export const WRAPPING_ROW_ELEMENT = `${COMPONENT_DROP_ZONE}.flex-wrap > ${COMPONENT} > *`;

/**
 * A table's body with no rows on the canvas (6.16c): a slot's drop zone, which Puck keeps open
 * with a minimum height that a table's body, laid out as one, doesn't take (`chrome.tsx`).
 */
export const EMPTY_TABLE_BODY = `tbody${COMPONENT_DROP_ZONE}:not(${DROP_ZONE_WITH_CHILDREN})`;

/** A rich-text editor (Tiptap's ProseMirror) on the canvas. */
export const RICH_TEXT = ".ProseMirror";

/**
 * What's in a rich text on the canvas only while it has nothing in it (#1589), for the canvas's CSS
 * (`themeCss`'s `emptyTexts`): the break ProseMirror keeps an empty paragraph open with, in the only
 * one. A break of the person's own is another element, and has one of these after it.
 */
export const CANVAS_EMPTY_TEXT = `${RICH_TEXT} > p:only-child > .ProseMirror-trailingBreak:only-child`;

/** An inline text field on the canvas: a Heading's or a Button's text, edited where it is. */
export const INLINE_TEXT = '[class*="_InlineTextField_"]';

/** Puck's canvas root, whose style carries the canvas zoom (its scale and height). */
export const CANVAS_ROOT = '[class*="PuckCanvas-root"]';

/** The box Puck fits the canvas into: its content box is the room the page has (PH2-18). */
export const CANVAS_INNER = '[class*="PuckCanvas-inner"]';

/** Puck's scrolling canvas area around the canvas root (LF-2: its padding and background). */
export const CANVAS = '[class*="_PuckCanvas_"]';

/** The canvas area once its page has loaded, and the spinner it shows until then (5.5). */
export const CANVAS_READY = '[class*="_PuckCanvas--ready_"]';
export const CANVAS_LOADER = '[class*="_PuckCanvas-loader_"]';

/**
 * Puck's box around a component's action bar, which it places with inline styles, and the sticky
 * layer that holds it, shown only for the selected component (LF-3, SP-1).
 */
export const ACTIONS = '[class*="_DraggableComponent-actions_"]';
export const ACTIONS_OVERLAY = '[class*="_DraggableComponent-actionsOverlay_"]';

/** The component under the pointer, and the selected one, as Puck marks them. */
export const HOVERED_COMPONENT = '[class*="_DraggableComponent--hover_"]';
export const SELECTED_COMPONENT = '[class*="_DraggableComponent--isSelected_"]';

/**
 * A component's action bar (the chip with its name and its actions), its name, and one action,
 * named by its title ("Delete").
 */
export const ACTION_BAR = '[class*="_ActionBar_"]';

/**
 * The mark on the canvas's timeline each time the spacing grips are held, having moved too often
 * for the bar in a second: a loop, whatever its cause (#1957). E2E looks for it.
 */
export const GRIPS_HELD = "webforge:grips-held";
export const ACTION_BAR_LABEL = '[class*="_ActionBar-label_"]';
/** A group of a component's action bar: its name, then its actions (the format menu among them). */
export const ACTION_BAR_GROUP = '[class*="_ActionBar-group_"]';
export const ACTION_BAR_ACTION = '[class*="_ActionBarAction_"]';

/** The rich-text editor's formatting menu, which Puck draws over the text being edited. */
export const RICH_TEXT_MENU = "[data-puck-rte-menu]";

/**
 * Puck's entry for an element on the canvas, round its wrapper and its controls, and the portal it
 * draws an element's controls through (#1975). The chrome's styles name them; `puck-dom.test.tsx`
 * checks Puck's stylesheet still does.
 */
export const ENTRY = "[data-puck-entry]";
export const OVERLAY_PORTAL = "[data-puck-overlay-portal]";

/**
 * While a drag goes on (A20): the entry Puck draws for the element being dragged, and where it
 * would drop, dnd-kit's placeholder or Puck's line. They show only during a pointer drag, which
 * happy-dom can't make, so `puck-dom.test.tsx` checks that Puck still names them, and the E2E
 * drags use them.
 */
export const DRAGGING = `${ENTRY}[data-puck-dragging]`;
export const DROP_PREVIEW = `${DND_PLACEHOLDER}, [data-puck-line-placeholder]`;

/**
 * The drop zone a drag would drop in now (A20): Puck enables one zone at a time, the deepest under
 * the pointer that takes what is dragged. Only while a drag goes on; the E2E drags name it when a
 * drop preview doesn't show (#1393).
 */
export const ENABLED_DROP_ZONE = '[class*="_DropZone--isEnabled_"]';

/** The attribute Puck gives a component's wrapper that can't be dragged now, as it is drawn again. */
export const DISABLED_ATTRIBUTE = "data-puck-disabled";

/** Puck's layout around the canvas (#274): its plugin rail, its two sidebars and their box. */
export const LAYOUT = {
  nav: '[class*="_PuckLayout-nav_"]',
  inner: '[class*="_PuckLayout-inner_"]',
  leftSidebar: '[class*="_Sidebar--left_"]',
  rightSidebar: '[class*="_Sidebar--right_"]',
} as const;

/** Puck's canvas zoom (`zoomConfig`), which its public API leaves out. */
export type ZoomConfig = {
  readonly zoom: number;
  readonly autoZoom: number;
  readonly rootHeight: number;
  /**
   * Whether `zoom` is one the person chose, not Fit: our patch keeps it as the canvas changes size,
   * and fits only a zoom without it (#1817). Puck's own refits, as for a device view, drop it.
   */
  readonly webforgeChosen?: boolean;
};

/**
 * What our Puck patch (see `pnpm-workspace.yaml`) adds to Puck's API object as `__private`: the
 * canvas zoom, and sending the change a rich-text editor still holds back.
 */
export type PuckPrivateApi = {
  /** Sends the focused rich-text editor's pending change; true if there was one. */
  readonly flushRichText: () => boolean;
  readonly getZoomConfig: () => ZoomConfig;
  readonly setZoomConfig: (zoomConfig: ZoomConfig) => void;
};

/**
 * The private API our patch adds to Puck's API object `puck` (from `useGetPuck`), or undefined if
 * any of it is missing, as after a Puck upgrade without the patch: the zoom and the flush then do
 * nothing, and `puck-dom.test.tsx` fails.
 */
export function puckPrivateApi(puck: unknown): PuckPrivateApi | undefined {
  const internal = (puck as { readonly __private?: Partial<PuckPrivateApi> } | null)?.__private;
  const flushRichText = internal?.flushRichText;
  const getZoomConfig = internal?.getZoomConfig;
  const setZoomConfig = internal?.setZoomConfig;
  return flushRichText === undefined || getZoomConfig === undefined || setZoomConfig === undefined
    ? undefined
    : { flushRichText, getZoomConfig, setZoomConfig };
}
