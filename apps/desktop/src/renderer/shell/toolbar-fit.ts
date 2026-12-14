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

/**
 * The level {@link nextFitLevel} gives the toolbar `ref` points at, measured as the toolbar or any
 * of its controls is resized, and after a render that draws another level. The toolbar hides its
 * overflow, so its scroll width is what its content takes. A new `content` key (another trail of
 * crumbs) starts afresh from level 0: what the last content needed says nothing of the next, and
 * the toolbar stays mounted, keeping the focus in it (#1458). A loaded font measures again too: it
 * changes the content's width, not the toolbar's. `margin` as {@link nextFitLevel}'s.
 */
export function useFitLevel(
  ref: RefObject<HTMLElement | null>,
  most: number,
  content?: string,
  margin = 0,
): number {
  const [level, setLevel] = useState(0);
  const state = useRef({ level: 0, needed: [] as number[], content });
  const fit = useRef<() => void>(() => undefined);
  const watched = useRef<{ readonly element: HTMLElement; readonly stop: () => void } | null>(null);
  /** The level drawn when it was last measured after a render. */
  const measured = useRef<number | null>(null);
  // After a render that draws another level or content, before paint: a level that doesn't fit is
  // never seen. Not after every render (#2488): a measure here forces a layout, and a page switch
  // re-renders every toolbar several times over. A control that grows or shrinks (a read-out grown
  // longer, the page picker fitting a longer title) is measured as it's resized, below.
  useLayoutEffect(() => {
    const reset = state.current.content !== content;
    if (reset) {
      state.current = { level: 0, needed: [], content };
      setLevel(0);
    }
    fit.current = () => {
      const element = ref.current;
      if (element === null) return;
      const next = nextFitLevel(
        state.current.level,
        { width: element.clientWidth, content: element.scrollWidth },
        state.current.needed,
        most,
        margin,
      );
      if (next !== state.current.level) {
        state.current.level = next;
        setLevel(next);
      }
    };
    if (!reset && measured.current === level && watched.current?.element === ref.current) return;
    measured.current = level;
    fit.current();
  });
  // And whenever the toolbar or one of its controls is resized (a window or a side column resized,
  // a control's text or width changed), or a font loads: watched from when it's drawn, which may
  // be after the first render (a column's tab strip, drawn once the column has a panel).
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
 * from then on, and told of at once.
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
    // A control gone leaves room that no resize tells of: the level below may fit again.
    if (records.some((record) => record.removedNodes.length > 0)) changed();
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
