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
 * The level {@link nextFitLevel} gives the toolbar `ref` points at, measured after a render that
 * may have changed its content, and whenever the toolbar is resized. The toolbar hides its
 * overflow, so its scroll width is what its content takes. A new `content` key (another trail of crumbs) starts afresh from
 * level 0: what the last content needed says nothing of the next, and the toolbar stays mounted,
 * keeping the focus in it (#1458). A loaded font measures again too: it changes the content's
 * width, not the toolbar's. `margin` as {@link nextFitLevel}'s.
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
  /** What the last render's measurement was of: {@link contentShown}'s, at its level. */
  const measured = useRef<string | null>(null);
  // After a render, before paint: a level that doesn't fit is never seen, and a read-out grown
  // longer is fitted as it changes. Only when the content may have changed (#2488): each measure
  // forces a layout, and a page switch re-renders every toolbar several times over.
  useLayoutEffect(() => {
    if (state.current.content !== content) {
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
    const element = ref.current;
    const shown =
      element === null ? null : `${state.current.level} ${contentShown(element, content)}`;
    if (shown !== null && shown === measured.current) return;
    fit.current();
    // What was on screen when it was measured: a new level is measured again once it's drawn.
    measured.current = shown;
  });
  // And whenever the toolbar is resized (a window or a side column resized), or a font loads:
  // watched from when it's drawn, which may be after the first render (a column's tab strip,
  // drawn once the column has a panel).
  const watched = useRef<{ readonly element: HTMLElement; readonly stop: () => void } | null>(null);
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
 * What decides how wide `element`'s content is, read without a layout (`textContent`, not
 * `innerText`): its content key, how many elements it holds, and its text. A change of these
 * alone, at the same size, can change the width; a control that changes width with none of them
 * (an icon swapped for a wider one) is fitted again at the next resize or render that does.
 */
function contentShown(element: HTMLElement, content: string | undefined): string {
  return JSON.stringify([content ?? "", element.childElementCount, element.textContent ?? ""]);
}

/** Calls `fit` as `element` is resized and as a font loads, until the returned stop. */
function watch(element: HTMLElement, fit: RefObject<() => void>): () => void {
  const changed = () => fit.current();
  const observer = new ResizeObserver(changed);
  observer.observe(element);
  const fonts: FontFaceSet | undefined = element.ownerDocument.fonts;
  fonts?.addEventListener("loadingdone", changed);
  return () => {
    observer.disconnect();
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
