import { type RefObject, useLayoutEffect, useRef, useState } from "react";

/** A toolbar's width and the width its content takes, in CSS pixels. */
export type ToolbarMeasure = { readonly width: number; readonly content: number };

/**
 * How compact a toolbar is drawn next (#1008): 0 shows everything, and each level up moves one
 * more group of its controls into a menu, up to `most`. A toolbar whose content is wider than it
 * goes up a level, noting in `needed` how wide the level it left needed; one with room again for
 * the level below goes back down, with `margin` to spare (a tab strip's, #1781). The content is
 * measured as drawn, so another language's longer words, or a longer size read-out, are fitted
 * too.
 */
export function nextFitLevel(
  level: number,
  { width, content }: ToolbarMeasure,
  needed: number[],
  most: number,
  margin = 0,
): number {
  // A pixel's leeway: widths are fractional at some interface zooms.
  if (content > width + 1) {
    if (level >= most) return level;
    needed[level] = content;
    return level + 1;
  }
  const below = level > 0 ? needed[level - 1] : undefined;
  return below !== undefined && width >= below + margin ? level - 1 : level;
}

/** What a toolbar's fit is told of its content, and how it's measured. */
export type FitOptions = {
  /**
   * Another trail of crumbs, say: a new key starts afresh from level 0. What the last content
   * needed says nothing of the next, and the toolbar stays mounted, keeping the focus in it (#1458).
   */
  readonly content?: string | undefined;
  /**
   * What a render may grow a control with (the page picker's title, the size read-out): a new key
   * measures in that render, before paint, at the level drawn. Without one, a control grown in a
   * render is fitted as it's resized, a frame later.
   */
  readonly shown?: string | undefined;
  /** As {@link nextFitLevel}'s. */
  readonly margin?: number | undefined;
  /**
   * How it's measured, in place of its width and its scroll width: for a bar whose own overflow
   * doesn't say what has room, as something in it shrinks first (the title bar's search box,
   * #2514). It answers for what's below: its `width` must come out the same at every level, or a
   * fold would undo itself, and its `content` must be what the level drawn needs.
   *
   * `layout`, when given, names what else of the toolbar goes by its width (a container query's
   * folds): another one starts afresh from level 0, as another `content` does.
   */
  readonly measure?:
    | ((element: HTMLElement) => ToolbarMeasure & { readonly layout?: string })
    | undefined;
};

/** A toolbar's width, and its content's: it hides its overflow. */
const overflowOf = (element: HTMLElement): ToolbarMeasure => ({
  width: element.clientWidth,
  content: element.scrollWidth,
});

/**
 * The level {@link nextFitLevel} gives the toolbar `ref` points at. The toolbar hides its overflow,
 * so its scroll width is what its content takes. It's measured:
 * - after a render that draws another level, or a new `content` or `shown` key ({@link FitOptions}),
 *   before paint;
 * - as the toolbar or any element directly in it is resized, and as one is added;
 * - as a font loads: it changes the content's width, not the toolbar's.
 *
 * Not after every render (#2488): a measure in a render forces a layout, and a page switch
 * re-renders every toolbar several times over.
 *
 * What its callers draw for that to hold: each element directly in the toolbar is as wide as its
 * content (a button, a group, a trigger), so a control that grows resizes it. No bare text and no
 * `display: contents` element directly in the toolbar: neither can be watched for a resize. A
 * fixed-width or `min-w-0` element only at the last level, where nothing more can fold; or with a
 * `measure` of its own, which reads what such an element cuts short (the title bar's, whose search
 * box takes the room the rest leaves).
 */
export function useFitLevel(
  ref: RefObject<HTMLElement | null>,
  most: number,
  { content, shown, margin = 0, measure = overflowOf }: FitOptions = {},
): number {
  const [level, setLevel] = useState(0);
  const state = useRef({ level: 0, needed: [] as number[], content, layout: "" });
  const fit = useRef<() => void>(() => undefined);
  const watched = useRef<{ readonly element: HTMLElement; readonly stop: () => void } | null>(null);
  /** The level drawn, and the `shown` key, when it was last measured after a render. */
  const measured = useRef<{ readonly level: number; readonly shown: string | undefined } | null>(
    null,
  );
  // After a render that draws another level, content or shown key, before paint: a level that
  // doesn't fit is never seen.
  useLayoutEffect(() => {
    const reset = state.current.content !== content;
    if (reset) {
      state.current = { ...state.current, level: 0, needed: [], content };
      setLevel(0);
    }
    fit.current = () => {
      const element = ref.current;
      // Only the level that's drawn can be measured: with another on its way, once that is.
      if (element === null || state.current.level !== level) return;
      const size = measure(element);
      const { layout = "" } = size;
      if (state.current.layout !== layout) {
        state.current = { ...state.current, level: 0, needed: [], layout };
        if (level !== 0) {
          setLevel(0);
          return;
        }
      }
      const next = nextFitLevel(state.current.level, size, state.current.needed, most, margin);
      if (next !== state.current.level) {
        state.current.level = next;
        setLevel(next);
      }
    };
    const same =
      measured.current?.level === level &&
      measured.current.shown === shown &&
      watched.current?.element === ref.current;
    if (!reset && same) return;
    measured.current = { level, shown };
    fit.current();
  });
  // And whenever the toolbar or one of its controls is resized (a window or a side column resized,
  // a control's text or width changed), or a font loads: watched from when it's drawn, which may
  // be after the first render (a column's tab strip, drawn once the column has a panel). Fitted a
  // frame later, as the resize is told of after paint.
  useLayoutEffect(() => {
    const element = ref.current;
    if (watched.current?.element === element) return;
    watched.current?.stop();
    watched.current = element === null ? null : { element, stop: watch(element, fit) };
  });
  useLayoutEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );
  return level;
}

/**
 * Calls `fit` as `element` or any element directly in it is resized, and as a font loads, until
 * the returned stop. Its content is as wide as its controls: one grown wider (a longer read-out,
 * the page picker fitting a longer title, a wider icon) is resized, and the toolbar isn't. Reads
 * in a resize's callback force no layout, as it comes after one. An element added to it is watched
 * from then on, and a ResizeObserver tells of it once it starts watching it.
 */
function watch(element: HTMLElement, fit: RefObject<() => void>): () => void {
  const changed = () => fit.current();
  const resized = new ResizeObserver(changed);
  resized.observe(element);
  for (const child of element.children) resized.observe(child);
  // Only its own list of elements, not everything in them: cheap, and changed only as controls
  // come and go.
  const added = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element) resized.observe(node);
      }
      for (const node of record.removedNodes) {
        if (node instanceof Element) resized.unobserve(node);
      }
    }
  });
  added.observe(element, { childList: true });
  const fonts: FontFaceSet | undefined = element.ownerDocument.fonts;
  fonts?.addEventListener("loadingdone", changed);
  return () => {
    resized.disconnect();
    added.disconnect();
    fonts?.removeEventListener("loadingdone", changed);
  };
}

/**
 * A toolbar's group name ("Heading level", "Start from"): shown while there's room on the line,
 * then for a screen reader only (the selected element's toolbar, #1577). The Columns toolbar fits
 * itself, with its "…" menu too.
 */
export const TOOLBAR_NAME_CLASS =
  "text-xs font-medium whitespace-nowrap group-data-[compact]/element-toolbar:sr-only";
