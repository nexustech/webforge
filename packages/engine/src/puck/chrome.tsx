import { ActionBar, createUsePuck, useGetPuck } from "@puckeditor/core";
import { reason, t } from "@webforge/i18n";
import type { Breakpoint } from "@webforge/model";
import { HIDDEN_ATTRIBUTE, isKeyOf, UNPUBLISHED_BADGE_CLASS } from "@webforge/model";
import { PREVIEW_ATTRIBUTE } from "@webforge/site-components";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeOffIcon,
  PaintRollerIcon,
  PencilIcon,
} from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { FieldDrag, GripPicker, InsertPoint } from "../canvas-engine.js";
import { CHROME_COLOURS } from "./chrome-colours.js";

/** Marks the element outlined from outside the canvas (`CanvasEngine.outline`). */
export const OUTLINED_ATTRIBUTE = "data-wf-outlined";

import { followPlacement, keepChipInPage } from "./bar-placement.js";
import { CANVAS_HINT_CSS } from "./canvas-hint.js";
import { canvasZoom } from "./canvas-zoom.js";
import type { PuckApi } from "./engine-support.js";
import { hasExamples } from "./examples.js";
import { canvasOff, FRAME_TOOLTIP_CSS } from "./frame-tooltips.js";
import {
  ACTION_BAR,
  ACTION_BAR_GROUP,
  ACTIONS,
  ACTIONS_OVERLAY,
  COMPONENT,
  canvasChild,
  componentSelector,
  EMPTY_PLACE_WRAPPER,
  EMPTY_TABLE_BODY,
  ENTRY,
  EXAMPLE_ATTRIBUTE,
  elementOf,
  HOVERED_COMPONENT,
  HOVERED_OUTLINE,
  NOT_READY_CLASS,
  NOTE_ATTRIBUTE,
  OUT_OF_VIEW_ATTRIBUTE,
  OVERLAY,
  OVERLAY_PORTAL,
  RICH_TEXT,
  RICH_TEXT_MENU,
  SELECTED_COMPONENT,
  SELECTED_OUTLINE,
  SPACED_LIST_ITEM,
  STACKED_SLIDE,
  TABLE_ROW_WRAPPER,
  UNSEEN_LIST_ITEM,
  WRAPPING_ROW_ELEMENT,
} from "./puck-dom.js";
import { canPerform, performOnSelected } from "./selected-actions.js";
import {
  type BoxHandleField,
  SPACING_HANDLES_CSS,
  SpacingHandles,
  useAddPlace,
} from "./spacing-handles.js";
import { ensureStyle } from "./styles.js";
import { ROOT_ZONE } from "./tree.js";
import { OPTION_ATTRIBUTES } from "./view-attributes.js";
import {
  WIDTH_HANDLES_CSS,
  type WidthHandleField,
  type WidthHandlePlace,
  WidthHandles,
} from "./width-handles.js";

const usePuck = createUsePuck();

/** Marks the `<style>` with the canvas chrome's own rules in the canvas document. */
const CHROME_STYLE_ATTRIBUTE = "data-webforge-chrome";

/**
 * The canvas chrome's styles (UI1 §3, LF-1): outlines in the editor's accent, 1 px on hover and
 * 2 px on the selected element, and the grid's magenta only for *Show outlines* and the columns'
 * outlines. They live in the canvas document, which has none of the editor's own styles, so they
 * are self-contained; widths are divided by the canvas zoom so they stay 1 and 2 px on screen.
 */
const CHROME_CSS = `
.wf-outline {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
${HOVERED_OUTLINE} {
  outline: calc(1px / var(--wf-zoom, 1)) solid var(--wf-outline-color);
}
${SELECTED_OUTLINE} {
  outline: calc(2px / var(--wf-zoom, 1)) solid var(--wf-outline-color);
}
/*
 * The floating + (UI1): the editor's primary colour, 24 px on screen, centred on the section's
 * bottom edge. Clear of the section's text and hints (#1826, \`useAddPlace\`): moved along the edge
 * (\`--wf-add-shift\`), or just below it, past a grip's 3 px gap (\`data-outside\`).
 */
.wf-add {
  position: absolute;
  left: 50%;
  bottom: 0;
  z-index: 1;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--wf-primary);
  color: var(--wf-primary-foreground);
  font: 600 18px/24px system-ui, sans-serif;
  text-align: center;
  cursor: pointer;
  pointer-events: auto;
  transform: translate(calc(-50% + var(--wf-add-shift, 0px)), 50%) scale(calc(1 / var(--wf-zoom, 1)));
}
.wf-add[data-outside] {
  transform: translate(-50%, calc(12px + 15px / var(--wf-zoom, 1))) scale(calc(1 / var(--wf-zoom, 1)));
}
/* An element outlined from outside the canvas (a breadcrumb under the pointer): as on hover. */
[${OUTLINED_ATTRIBUTE}] {
  outline: calc(1px / var(--wf-zoom, 1)) solid var(--wf-outline-color);
  outline-offset: calc(-1px / var(--wf-zoom, 1));
}
/* Slides one under another (\`STACKED_SLIDE\`), as far apart as the strip's own \`gap-4\`. */
${STACKED_SLIDE} {
  margin-top: calc(var(--spacing) * 4);
}
/* A List's items, as far apart as its own \`space-y-2\` puts them on the site (#3201). */
${SPACED_LIST_ITEM} {
  margin-bottom: calc(var(--spacing) * 2);
}
/* An empty place as wide as its cell, not as what's in it, in a Footer's columns (#3052). */
${EMPTY_PLACE_WRAPPER} {
  justify-self: stretch;
}
/* *Show column outlines* (2.17): each Column's edges, dashed in the grid's magenta (LF-1). */
[${PREVIEW_ATTRIBUTE}="column-outline"] {
  outline: calc(1px / var(--wf-zoom, 1)) dashed color-mix(in srgb, var(--wf-grid-color) 55%, transparent);
  outline-offset: calc(-1px / var(--wf-zoom, 1));
}
/*
 * A table's rows (6.16c): a table's body is a slot's drop zone (as "tbody"), and Puck wraps each
 * row in it in a div of its own, which a table can't lay out. The wrapper is drawn as the row, the
 * row's own element letting its cells through to it, so Puck's outline, its drag and its drop
 * line have the row's box. A browser finds a pointer on a table's cells, never on its rows, and
 * Puck takes it from everything in a wrapper: the cells take it again, for the row's wrapper, so
 * a click or a drag on a row is the row's, not its table's. At a phone's width (the themes'
 * 48rem, which the Table's own classes reach as Tailwind's max-md: in site-components'
 * catalogue/table.tsx) the wrapper stacks its cells, as the export's rows do.
 *
 * A body with no rows keeps the room Puck gives an empty slot, to drop a row in: a table's body
 * takes no minimum height, so a cell of that height holds it open.
 */
${TABLE_ROW_WRAPPER} {
  display: table-row;
}
${TABLE_ROW_WRAPPER} > tr {
  display: contents;
}
${TABLE_ROW_WRAPPER} > tr > * {
  pointer-events: auto;
}
${EMPTY_TABLE_BODY}::after {
  content: "";
  display: table-cell;
  height: var(--puck-slot-min-empty-height, 128px);
}
@media (width < 48rem) {
  ${TABLE_ROW_WRAPPER} {
    display: block;
  }
}
/*
 * What the row's own element can't draw without a box (#3202): an unpublished row's cells are dimmed
 * instead, and its background colour, from a class, is its cells'. With no weight and in the site's
 * lowest layer of styles, so any background a cell has of its own wins.
 */
${TABLE_ROW_WRAPPER} > tr[${HIDDEN_ATTRIBUTE}] > * {
  opacity: 0.35;
}
@layer base {
  :where(${TABLE_ROW_WRAPPER} > tr > *) {
    background-color: inherit;
  }
}
/*
 * An element in a row that wraps (#1511): as tall as its wrapper, which the row stretches as the
 * site's row stretches the element itself. With no weight (:where), so an element's own height,
 * or a row that doesn't stretch (Features' Fit the text), still wins.
 */
:where(${WRAPPING_ROW_ELEMENT}) {
  height: 100%;
}
/* A hidden element (Layers' Hide): dimmed, still there to select and show again. */
[${HIDDEN_ATTRIBUTE}] {
  opacity: 0.35;
}
/*
 * Its *Not published* badge (#1512): in the top right corner of Puck's wrapper around it (which
 * Puck positions), over the page, so nothing on it moves, and not dimmed with it. The same size on
 * screen whatever the zoom, as the element bar is. Only the outermost unpublished element's: one
 * inside another isn't published either way, so its badge would only repeat it. Its buttons start
 * from all: unset, so the site's own button rules don't reach them; their colours are set after,
 * as specifically.
 */
.${UNPUBLISHED_BADGE_CLASS} {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 2;
  display: flex;
  gap: 2px;
  transform: scale(calc(1 / var(--wf-zoom, 1)));
  transform-origin: right top;
}
[${HIDDEN_ATTRIBUTE}] .${UNPUBLISHED_BADGE_CLASS} {
  display: none;
}
.${UNPUBLISHED_BADGE_CLASS} > button {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 18px;
  padding: 0 6px;
  border-radius: 3px;
  font: 600 11px/18px system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
}
.${UNPUBLISHED_BADGE_CLASS} > .${UNPUBLISHED_BADGE_CLASS}__label {
  background: ${CHROME_COLOURS.unpublished};
  color: ${CHROME_COLOURS.onFill};
}
.${UNPUBLISHED_BADGE_CLASS} > .${UNPUBLISHED_BADGE_CLASS}__show {
  background: var(--wf-outline-color);
  color: ${CHROME_COLOURS.onFill};
}
/*
 * One of the site's own components with nothing to show (C1): why, in a dashed box, in the
 * chrome's own colours and font, so no site theme makes it unreadable. A name without spaces, of
 * up to 100 characters, breaks inside the box in a narrow column or on a phone.
 */
.${NOT_READY_CLASS} {
  box-sizing: border-box;
  overflow-wrap: anywhere;
  padding: 16px;
  border: 1px dashed ${CHROME_COLOURS.unpublished};
  border-radius: 4px;
  background: ${CHROME_COLOURS.onFill};
  color: ${CHROME_COLOURS.unpublished};
  font: 400 14px/20px system-ui, sans-serif;
  text-align: center;
}
/* Not Puck's dashed outline for its controls inside an element: its buttons have their own. */
${ENTRY} .${UNPUBLISHED_BADGE_CLASS}${OVERLAY_PORTAL} {
  outline: none !important;
}
/* Only a question a visitor would see is numbered (#1610), and the one held, not its place. */
${COMPONENT}:has(> .site-faq-item):not(${canvasChild("site-faq-item")}) .site-faq-number {
  counter-increment: none;
  visibility: hidden;
}
/* Nor is a numbered list's item that a visitor wouldn't see (#3048): its number's room stays, empty. */
${UNSEEN_LIST_ITEM} {
  counter-increment: list-item 0;
}
${UNSEEN_LIST_ITEM}::marker {
  color: transparent;
}
/* An element with a note (UX-17): a dashed amber outline, inside it, so nothing moves. On Puck's
   wrapper for a table's row, which has no box of its own. */
[${NOTE_ATTRIBUTE}],
${TABLE_ROW_WRAPPER}:has(> [${NOTE_ATTRIBUTE}]) {
  outline: calc(2px / var(--wf-zoom, 1)) dashed ${CHROME_COLOURS.note};
  outline-offset: calc(-2px / var(--wf-zoom, 1));
}
/* An element with a text that holds an example (#1228): a dotted violet outline, inside it. */
[${EXAMPLE_ATTRIBUTE}],
${TABLE_ROW_WRAPPER}:has(> [${EXAMPLE_ATTRIBUTE}]) {
  outline: calc(2px / var(--wf-zoom, 1)) dotted ${CHROME_COLOURS.example};
  outline-offset: calc(-2px / var(--wf-zoom, 1));
}
/* Its *Example* chip in the element's bar: the bar's own button, with its word. */
.wf-example-chip {
  padding: 0 6px;
  border-radius: 3px;
  background: ${CHROME_COLOURS.example};
  color: ${CHROME_COLOURS.onFill};
  font: 600 11px/18px system-ui, sans-serif;
  white-space: nowrap;
}
/* An empty page's *Add Your First Section…* (#1012), where its sections would go. */
.wf-empty-page {
  display: flex;
  justify-content: center;
  padding: calc(48px / var(--wf-zoom, 1)) 16px;
}
.wf-empty-page__add {
  padding: calc(8px / var(--wf-zoom, 1)) calc(14px / var(--wf-zoom, 1));
  border: 0;
  border-radius: calc(6px / var(--wf-zoom, 1));
  background: var(--wf-primary);
  color: var(--wf-primary-foreground);
  font: 600 calc(14px / var(--wf-zoom, 1)) / 1.2 system-ui, sans-serif;
  cursor: pointer;
}
/*
 * The keyboard's focus on the canvas's own controls (UI rules §8.4, #1734): the editor's width,
 * in a colour at 3:1 on any site. The selection's blue is about 2.1:1 on some themes' reversed
 * sections, so it has a white edge inside it, which shows where the blue doesn't. Controls drawn at
 * screen size, scaled against the zoom, take it as it is; \`.wf-focus\` is for the canvas's next
 * keyboard controls.
 */
.wf-focus:focus-visible,
.${UNPUBLISHED_BADGE_CLASS} > button:focus-visible,
.wf-add:focus-visible {
  outline: var(--wf-focus-width) solid var(--wf-outline-color);
  outline-offset: 1px;
  box-shadow: 0 0 0 1px #fff;
}
/* The empty page's Add is drawn in the page's pixels, so its focus is divided by the zoom. */
.wf-empty-page__add:focus-visible {
  outline: calc(var(--wf-focus-width) / var(--wf-zoom, 1)) solid var(--wf-outline-color);
  outline-offset: calc(1px / var(--wf-zoom, 1));
  box-shadow: 0 0 0 calc(1px / var(--wf-zoom, 1)) #fff;
}
/*
 * The element's bar (LF-3): the accent with white Lucide icons and text, square-ish, on the
 * element's top-left corner just outside it. Puck places its box with inline styles (top right,
 * scaled to the screen), which these move to the left and lift above the element's edge.
 */
:root {
  --puck-actionbar-color-bg: var(--wf-primary);
  --puck-actionbar-color-text: var(--wf-primary-foreground);
  --puck-actionbar-opacity-text: 1;
  --puck-actionbar-color-action-hover: var(--wf-primary-foreground);
  --puck-actionbar-color-action-active: var(--wf-primary-foreground);
  --puck-actionbar-color-separator: color-mix(in srgb, var(--wf-primary-foreground) 35%, transparent);
  --puck-actionbar-radius: 3px;
}
${ACTIONS} {
  left: 0 !important;
  right: auto !important;
  padding-left: 0 !important;
  transform-origin: left top !important;
  margin-top: calc(7px / var(--wf-zoom, 1));
}
/*
 * Nor has Puck's box for a bar or a name chip a width: past the page's right edge, it gave the page
 * a sideways scroll (#1667). The bar keeps its own, set as it's placed, where the box, a flex one,
 * would squeeze it. Until it's placed it reaches back from the box, not on past the page's edge: the
 * scroll bars that would bring, though never seen, leave the page narrower for a moment, and a
 * Gallery's Row scrolled to its end loses its place.
 */
${ACTIONS} {
  justify-content: flex-end;
  width: 0 !important;
  padding-right: 0 !important;
}
${ACTIONS} > * {
  flex-shrink: 0;
}
/*
 * The selected element's bar is moved off its text (#1177): Puck's box for it stays where it was,
 * so only the bar itself takes clicks, not that empty box over the page.
 */
${SELECTED_COMPONENT} ${ACTIONS} {
  pointer-events: none !important;
}
${SELECTED_COMPONENT} ${ACTIONS} ${ACTION_BAR} {
  pointer-events: auto;
}
/* Its element is out of view: its buttons would act on what no one sees (\`followPlacement\`). */
${SELECTED_COMPONENT} ${ACTIONS} [${OUT_OF_VIEW_ATTRIBUTE}] ${ACTION_BAR} {
  opacity: 0;
  pointer-events: none;
}
/*
 * A bar wider than the page wraps onto more rows (#1849): \`followPlacement\` keeps it no wider than
 * the page at the zoom shown. Its actions and the format menu's groups share its rows, which break
 * between buttons and between groups, never inside a group: the group of actions and the menu
 * around them lay out no box of their own.
 */
${SELECTED_COMPONENT} ${ACTIONS} ${ACTION_BAR} {
  flex-wrap: wrap;
  min-width: 0;
}
${SELECTED_COMPONENT} ${ACTIONS} ${ACTION_BAR_GROUP}:not(:first-of-type),
${SELECTED_COMPONENT} ${ACTIONS} ${RICH_TEXT_MENU} {
  display: contents;
}
/*
 * A space at the end of the text being edited is drawn, or the next letter typed there takes its
 * place (#3204): "bake ", typed in the Edit panel, became "bakewe". Only with the focus in it: the
 * site draws two spaces in a row as one, and so does the canvas once the person leaves the text. Of
 * those typed, typed-spaces.ts makes the second a fixed one, which stays.
 */
${RICH_TEXT}:focus {
  white-space: pre-wrap;
}
/*
 * So the line between the bar's name and its actions, the actions' own edge in Puck, is the name's
 * (#1850): only when actions follow it, not on a locked element's bar, which shows its name alone.
 */
${SELECTED_COMPONENT} ${ACTIONS} ${ACTION_BAR_GROUP}:first-of-type:not(:last-of-type) {
  border-inline-end: var(--puck-border-width-hairline) solid
    var(--puck-actionbar-color-separator, var(--puck-color-border-inverse));
}
/* The format menu's own lists look off when they are, as Puck's buttons beside them do (#2801). */
${RICH_TEXT_MENU} select:disabled {
  opacity: var(--puck-actionbar-opacity-action-disabled, 0.54);
}
/*
 * A hovered element shows its name chip there too (SP-1): only the chip, which takes no clicks, so
 * the selected element's bar under it keeps them (Puck lets everything in its overlays take clicks).
 */
${HOVERED_COMPONENT}:not(${SELECTED_COMPONENT}) ${ACTIONS_OVERLAY} {
  opacity: 1;
}
${HOVERED_COMPONENT}:not(${SELECTED_COMPONENT}) ${ACTIONS_OVERLAY} * {
  pointer-events: none !important;
}
${SPACING_HANDLES_CSS}${WIDTH_HANDLES_CSS}${FRAME_TOOLTIP_CSS}${CANVAS_HINT_CSS}`;

/** The editor's colours the chrome is drawn in (UI1, LF-1), from its theme's tokens. */
export type ChromeTokens = {
  /**
   * `--primary` and `--primary-foreground`: hover and selection outlines, the other selected
   * elements, the bar and name chips, the floating +.
   */
  readonly primary: string;
  readonly primaryForeground: string;
  /** `--grid-outline`: *Show outlines* and the columns' outlines. */
  readonly grid: string;
  /** `--popover`, `--popover-foreground` and `--border-strong`: the controls' tooltips (#1011). */
  readonly popover: string;
  readonly popoverForeground: string;
  /** `--muted-foreground`: why a control is off, in its tooltip (#2801). */
  readonly mutedForeground: string;
  readonly borderStrong: string;
  /** `--focus-width`: the keyboard's focus outline, as the editor draws it (#1734). */
  readonly focusWidth: string;
};

/** The light theme's colours, where the editor document has no tokens (a test without its CSS). */
const DEFAULT_TOKENS: ChromeTokens = {
  primary: CHROME_COLOURS.primary,
  primaryForeground: CHROME_COLOURS.primaryForeground,
  grid: "#f028f3",
  popover: "#ffffff",
  popoverForeground: "#26292b",
  mutedForeground: "#575d65",
  borderStrong: "#acb1b7",
  focusWidth: "2px",
};

/** The chrome's colours in `editor`, the editor window's document, as its theme sets them now. */
export function chromeTokens(editor: Document): ChromeTokens {
  const style = editor.defaultView?.getComputedStyle(editor.documentElement);
  const read = (name: string, fallback: string) => style?.getPropertyValue(name).trim() || fallback;
  return {
    primary: read("--primary", DEFAULT_TOKENS.primary),
    primaryForeground: read("--primary-foreground", DEFAULT_TOKENS.primaryForeground),
    grid: read("--grid-outline", DEFAULT_TOKENS.grid),
    popover: read("--popover", DEFAULT_TOKENS.popover),
    popoverForeground: read("--popover-foreground", DEFAULT_TOKENS.popoverForeground),
    mutedForeground: read("--muted-foreground", DEFAULT_TOKENS.mutedForeground),
    borderStrong: read("--border-strong", DEFAULT_TOKENS.borderStrong),
    focusWidth: read("--focus-width", DEFAULT_TOKENS.focusWidth),
  };
}

/** Marks the stylesheet that gives the canvas document the editor's colours. */
const CHROME_TOKENS_ATTRIBUTE = "data-webforge-chrome-tokens";

/**
 * Adds the chrome's styles to the canvas document `document` once, in the editor's colours
 * (`editor`, the editor window's document), and follows its theme as it switches: the canvas
 * iframe doesn't have the editor's tokens. Returns what stops following it.
 */
export function applyChromeStyles(document: Document, editor: Document): () => void {
  ensureStyle(document, CHROME_STYLE_ATTRIBUTE, CHROME_CSS);
  const apply = () => {
    const tokens = chromeTokens(editor);
    ensureStyle(
      document,
      CHROME_TOKENS_ATTRIBUTE,
      `:root {\n  --wf-outline-color: ${tokens.primary};\n  --wf-grid-color: ${tokens.grid};\n` +
        `  --wf-primary: ${tokens.primary};\n` +
        `  --wf-primary-foreground: ${tokens.primaryForeground};\n` +
        `  --wf-tip-bg: ${tokens.popover};\n  --wf-tip-fg: ${tokens.popoverForeground};\n` +
        `  --wf-tip-muted: ${tokens.mutedForeground};\n` +
        `  --wf-tip-border: ${tokens.borderStrong};\n  --wf-focus-width: ${tokens.focusWidth};\n}`,
    );
  };
  apply();
  const Observer = editor.defaultView?.MutationObserver;
  if (Observer === undefined) return () => undefined;
  // The theme is the editor root's `data-theme` (light or dark).
  const observer = new Observer(apply);
  observer.observe(editor.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

/** Props Puck passes to the `componentOverlay` override. */
type OverlayProps = {
  readonly children: ReactNode;
  readonly hover: boolean;
  readonly isSelected: boolean;
  readonly componentId: string;
  readonly componentType: string;
};

/** What the selected element's spacing handles (1.32) and width handles (2.17) need. */
export type SpacingHandleOptions = {
  /** The `box` fields of a component type. */
  readonly fieldsOf: (componentType: string) => readonly BoxHandleField[];
  /**
   * The field that sets how wide an element of a component type is, if it has one and it's shown
   * for the element where it is (`at`).
   */
  readonly widthFieldOf?: (
    componentType: string,
    at?: WidthHandlePlace,
  ) => WidthHandleField | undefined;
  /** The device view the canvas shows, whose values the handles change. */
  readonly breakpoint: () => Breakpoint;
  readonly onFieldDrag: (drag: FieldDrag) => void;
  /** A spacing grip asks for its picker (#1830). */
  readonly onGripPicker: (picker: GripPicker) => void;
};

/**
 * The outline over an element on the canvas: 1 px magenta on hover, 2 px when selected. A hovered
 * or selected top-level section also gets the floating + on its bottom edge, which asks `onAdd` to
 * add a section after it (UI1: "opens the Add panel at the insertion point"); not where adding is
 * locked (Content mode). The selected element also gets its spacing handles (1.32), and its width
 * handles if a field sets its width (2.17), except in Content mode.
 */
export function createSelectionOutline(
  onAdd: (at: InsertPoint) => void,
  spacing?: SpacingHandleOptions,
) {
  return function SelectionOutline({
    hover,
    isSelected,
    componentId,
    componentType,
  }: OverlayProps) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      const element = ref.current;
      if (element !== null) {
        const zoom = String(canvasZoom(element));
        element.style.setProperty("--wf-zoom", zoom);
        // The bars Puck draws beside the outlines are scaled by it too (LF-3).
        element.ownerDocument.documentElement.style.setProperty("--wf-zoom", zoom);
      }
    });
    // Its index in the page's top-level list, or -1 for an element inside a section.
    const topLevelIndex = usePuck((state) => {
      const selector = state.getSelectorForId(componentId);
      return selector?.zone === ROOT_ZONE ? selector.index : -1;
    });
    const canInsert = usePuck((state) => state.getPermissions().insert === true);
    const props = usePuck((state) =>
      isSelected ? state.getItemById(componentId)?.props : undefined,
    );
    const state = isSelected ? "selected" : hover ? "hover" : "none";
    const showAdd = state !== "none" && topLevelIndex >= 0 && canInsert;
    // Clear of the section's text and hints (#1826).
    const add = useRef<HTMLButtonElement>(null);
    useAddPlace(add, componentId, showAdd);
    const boxFields = isSelected && canInsert ? (spacing?.fieldsOf(componentType) ?? []) : [];
    // The element holding it, whose place can hide its width (an Image in a Footer column, HF-9).
    const parent = usePuck((state) => {
      if (!isSelected) return undefined;
      const zone = state.getSelectorForId(componentId)?.zone;
      if (zone === undefined || zone === ROOT_ZONE) return undefined;
      return state.getItemById(zone.slice(0, zone.lastIndexOf(":")));
    });
    const widthField =
      isSelected && canInsert && props !== undefined
        ? spacing?.widthFieldOf?.(componentType, {
            values: props,
            ...(parent === undefined
              ? {}
              : { parent: { type: parent.type, values: parent.props } }),
          })
        : undefined;
    return (
      <div ref={ref} className="wf-outline" data-state={state} data-wf-id={componentId}>
        {spacing !== undefined && boxFields.length > 0 ? (
          <SpacingHandles
            nodeId={componentId}
            fields={boxFields}
            props={props}
            breakpoint={spacing.breakpoint}
            onFieldDrag={spacing.onFieldDrag}
            onGripPicker={spacing.onGripPicker}
          />
        ) : null}
        {spacing !== undefined && widthField !== undefined ? (
          <WidthHandles
            nodeId={componentId}
            field={widthField}
            props={props}
            breakpoint={spacing.breakpoint}
            onFieldDrag={spacing.onFieldDrag}
          />
        ) : null}
        {/* After the handles, so Tab goes from the element's toolbar to its handles, then here
            (#1830). Its z-index keeps it drawn above them. */}
        {showAdd ? (
          <button
            ref={add}
            type="button"
            className="wf-add"
            data-wf-tip={t("canvas.addSection")}
            aria-label={t("canvas.addSection")}
            // Not a click on the section underneath: no selecting, no dragging.
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onAdd({ index: topLevelIndex + 1 });
            }}
          >
            +
          </button>
        ) : null}
      </div>
    );
  };
}

/** Props Puck passes to the `actionBar` override. */
type ActionBarProps = {
  readonly label?: string;
  readonly children: ReactNode;
  readonly parentAction: ReactNode;
};

/** What the selected element's bar offers besides moving it and Puck's own actions (F-ED-25). */
export type ElementActions = {
  /** Whether an element of `componentType` has text or an image to edit. */
  readonly canEdit: (componentType: string) => boolean;
  /** Starts editing element `id`'s text, or picking its image. */
  readonly edit: (id: string, componentType: string) => void;
  /**
   * Whether element `id` can be hidden: one of the page's own (a layer), not one of the shared
   * Header or Footer, nor one inside a linked copy.
   */
  readonly canHide: (id: string) => boolean;
  /** Hides element `id`, or shows it again. */
  readonly toggleHidden: (id: string) => void;
  /** Whether an element of `componentType` has Appearance fields to style (3.13a). */
  readonly canStyle: (componentType: string) => boolean;
  /** Opens *Style this ‹kind›…* for element `id`. */
  readonly style: (id: string) => void;
};

/** Props of {@link QuickActionBar}. */
type QuickActionBarProps = ActionBarProps & {
  /** *Edit* and *Hide* (F-ED-25); none when left out. */
  readonly elementActions?: ElementActions;
  /**
   * Whether the element with this id is locked, like the shared Header or Footer itself (F-ED-7):
   * it can't be moved, duplicated or deleted from the canvas, so its bar shows only its name.
   */
  readonly isLocked?: (id: string) => boolean;
};

/**
 * The id of the element whose bar holds `marker`, from the outline beside it. Read as an attribute:
 * the outline is the canvas iframe's, whose `HTMLElement` isn't this window's.
 */
function barElementId(marker: Element | null): string | null {
  const outline = marker?.closest(OVERLAY)?.querySelector(".wf-outline");
  return outline?.getAttribute("data-wf-id") ?? null;
}

/**
 * Moves the selected element one place up or down in its list, as one undo step ("Moved …").
 * Shown only in the selected element's bar and only where elements may be moved (not in Content
 * mode).
 */
function MoveActions() {
  const getPuck = useGetPuck();
  const canMoveUp = usePuck((state) => canPerform(state, "moveUp"));
  const canMoveDown = usePuck((state) => canPerform(state, "moveDown"));
  if (!(canMoveUp || canMoveDown)) {
    return null;
  }
  return (
    <>
      <ActionBar.Action
        label={t("canvas.moveUp")}
        {...canvasOff(canMoveUp ? undefined : reason("editPanel.list.first"))}
        onClick={() => performOnSelected(getPuck(), "moveUp")}
      >
        <ArrowUpIcon size={16} />
      </ActionBar.Action>
      <ActionBar.Action
        label={t("canvas.moveDown")}
        {...canvasOff(canMoveDown ? undefined : reason("editPanel.list.last"))}
        onClick={() => performOnSelected(getPuck(), "moveDown")}
      >
        <ArrowDownIcon size={16} />
      </ActionBar.Action>
    </>
  );
}

/**
 * *Edit* (text editing, or the image picker), *Style* and *Hide* or *Show* for the selected element
 * (F-ED-25, UX-1, 3.13a). Edit is content, so Content mode keeps it; Style and Hide change the
 * design, so only where elements may be added (not in Content mode). Each is one undo step, or none
 * until something changes.
 */
function ElementActionButtons({
  id,
  actions,
}: {
  readonly id: string;
  readonly actions: ElementActions;
}) {
  const type = usePuck((state) => state.getItemById(id)?.type);
  const hidden = usePuck((state) => state.getItemById(id)?.props.hidden === true);
  // A text that holds an example (#1228): the chip opens it for editing.
  const example = usePuck((state) => hasExamples(state.getItemById(id)?.props.examples));
  // Not in Content mode, which locks the layout (M3).
  const layoutOpen = usePuck((state) => state.getPermissions().insert === true);
  if (type === undefined) {
    return null;
  }
  return (
    <>
      {example && actions.canEdit(type) ? (
        <ActionBar.Action label={t("canvas.example.label")} onClick={() => actions.edit(id, type)}>
          <span className="wf-example-chip">{t("canvas.example")}</span>
        </ActionBar.Action>
      ) : null}
      {actions.canEdit(type) ? (
        <ActionBar.Action label={t("canvas.edit")} onClick={() => actions.edit(id, type)}>
          <PencilIcon size={16} />
        </ActionBar.Action>
      ) : null}
      {layoutOpen && actions.canStyle(type) ? (
        <ActionBar.Action label={t("canvas.style")} onClick={() => actions.style(id)}>
          <PaintRollerIcon size={16} />
        </ActionBar.Action>
      ) : null}
      {layoutOpen && actions.canHide(id) ? (
        <ActionBar.Action
          label={t(hidden ? "canvas.show" : "canvas.hide")}
          onClick={() => actions.toggleHidden(id)}
        >
          {hidden ? <EyeIcon size={16} /> : <EyeOffIcon size={16} />}
        </ActionBar.Action>
      ) : null}
    </>
  );
}

/**
 * Element `id`'s size on the page ("256 × 256"), for its name chip while *Show spacing on hover* is
 * on (SP-2); nothing while it's off. The element's own, not Puck's wrapper around it, which can be
 * wider (a Small Image in a wide column).
 */
export function hoveredSize(document: Document, id: string): string | undefined {
  if (!document.documentElement.hasAttribute(OPTION_ATTRIBUTES.spacingOnHover)) return undefined;
  const element = elementOf(document, id);
  if (element === null || element === undefined) return undefined;
  const { width, height } = element.getBoundingClientRect();
  return `${Math.round(width)} × ${Math.round(height)}`;
}

/**
 * Whether element `id` is of a component Puck's config lacks (#2158). Puck's lookup throws for an
 * id it no longer has, as while a deleted element's bar goes: that's no such element. Outside the
 * bar, as the React Compiler doesn't compile a try that holds a condition.
 */
function isUnknownItem(state: PuckApi, id: string): boolean {
  let type: string | undefined;
  try {
    type = state.getItemById(id)?.type;
  } catch {
    type = undefined;
  }
  return type !== undefined && !isKeyOf(state.config.components, type);
}

/**
 * The selected element's bar (UI1 §3, F-ED-25): its label chip, select-parent, move up and down,
 * *Edit* and *Hide*, and Puck's own duplicate and delete (and the rich-text format menu while text
 * is edited). Every action is one step, reaching the history through the usual edit path.
 */
export function QuickActionBar({
  label: puckLabel,
  children,
  parentAction,
  isLocked,
  elementActions,
}: QuickActionBarProps) {
  const kept = useRef<HTMLDivElement | null>(null);
  // The element the bar belongs to, read from the outline beside it once the bar is in the page.
  // Puck gives every element a bar of its own, so it stays the same while the bar is shown.
  const [id, setId] = useState<string | null>(null);
  const attach = (bar: HTMLDivElement | null) => {
    kept.current = bar;
    if (bar !== null) setId(barElementId(bar));
  };
  // Puck also draws a hovered element's bar: only its name chip shows there (SP-1).
  const selected = usePuck((state) => id !== null && state.selectedItem?.props.id === id);
  // Puck names an element of a component the list lacks by its type: the bar names it in words
  // instead (#2158), as Layers does.
  const cantShow = usePuck((state) => id !== null && isUnknownItem(state, id));
  const label = cantShow ? t("canvas.cantShow.name") : puckLabel;
  const [size, setSize] = useState<string | undefined>(undefined);
  // Pressing one of the bar's buttons leaves the focus where it is, as toolbars do: in text being
  // edited, whose format menu (in this bar) would otherwise close on the press, the bar shrinking so
  // the button under the pointer moved away before the click landed (LF-3's bar starts at the left).
  useLayoutEffect(() => {
    const bar = kept.current;
    if (bar === null) return undefined;
    // The canvas iframe's elements aren't this window's: `closest` rather than `instanceof`.
    const keepFocus = (event: Event) => {
      const target = event.target as { closest?: (selector: string) => unknown } | null;
      const button = target?.closest?.("button");
      if (button !== null && button !== undefined) event.preventDefault();
    };
    bar.addEventListener("mousedown", keepFocus);
    return () => bar.removeEventListener("mousedown", keepFocus);
  });
  // After every draw, with no dependencies on purpose (R2): the hovered element's size is read from
  // the canvas's layout, which changes without any of this component's values changing. It sets
  // the size only when it differs, so it settles after one more draw.
  useLayoutEffect(() => {
    const bar = kept.current;
    // With *Show spacing on hover* on, a hovered element's chip says its size (SP-2).
    const next =
      bar === null || selected || id === null ? undefined : hoveredSize(bar.ownerDocument, id);
    if (next !== size) setSize(next);
  });
  // The selected element's bar keeps off its text (#1177), following the canvas's layout itself, so
  // only a new selection starts it again. A hovered element's chip only keeps inside the page.
  useLayoutEffect(() => {
    const bar = kept.current;
    const overlay = bar?.closest(OVERLAY);
    if (
      id === null ||
      bar === null ||
      bar === undefined ||
      overlay === null ||
      overlay === undefined
    ) {
      return undefined;
    }
    if (!selected) return keepChipInPage(bar, overlay);
    return followPlacement(bar, overlay, bar.ownerDocument.querySelector(componentSelector(id)));
  }, [selected, id]);
  const locked = id !== null && isLocked?.(id) === true;
  if (!selected) {
    return (
      <div ref={attach}>
        <ActionBar>
          <ActionBar.Group>
            {label === undefined ? null : (
              <ActionBar.Label
                label={size === undefined ? label : t("canvas.chipSize", { name: label, size })}
              />
            )}
          </ActionBar.Group>
        </ActionBar>
      </div>
    );
  }
  return (
    <div ref={attach}>
      <ActionBar>
        <ActionBar.Group>
          {parentAction}
          {label === undefined ? null : <ActionBar.Label label={label} />}
        </ActionBar.Group>
        {locked ? null : (
          <ActionBar.Group>
            {selected ? <MoveActions /> : null}
            {selected && id !== null && elementActions !== undefined ? (
              <ElementActionButtons id={id} actions={elementActions} />
            ) : null}
            {children}
          </ActionBar.Group>
        )}
      </ActionBar>
    </div>
  );
}

/**
 * Outlines the element `nodeId` in `doc`, the canvas document, as on hover: from outside the
 * canvas (a breadcrumb under the pointer). `null` takes the outline away.
 */
export function outlineElement(doc: Document | undefined, nodeId: string | null): void {
  for (const element of doc?.querySelectorAll(`[${OUTLINED_ATTRIBUTE}]`) ?? []) {
    element.removeAttribute(OUTLINED_ATTRIBUTE);
  }
  if (nodeId === null) return;
  doc?.querySelector(componentSelector(nodeId))?.setAttribute(OUTLINED_ATTRIBUTE, "");
}
