import { type RefObject, useCallback, useLayoutEffect, useState } from "react";

/**
 * A native select's shown text against its room, in CSS pixels: what {@link useSelectTextFit}
 * measures. A select's text has no box of its own, so it's measured in the select's font.
 */
export type SelectTextFit = {
  /** How wide the shown text is. */
  readonly text: number;
  /** The most room the select keeps for its text (`maxCharacters` "0"s); infinite without one. */
  readonly limit: number;
  /** The text's room in the select as drawn; null before it's laid out (a test's page). */
  readonly room: number | null;
};

/**
 * A field's select's own width beside its text (`fieldControlClass`): its padding, its edge and
 * the browser's arrow. At 80 px the page picker showed "My sit" of "My site" (#1769), so it's 33
 * to 37 px; 36 keeps the canvas toolbar's last fold inside 960 px with the starter's page shown.
 */
export const FIELD_SELECT_CHROME_PX = 36;

/**
 * Whether `fit`'s text is cut: wider than its room, or than its limit while there's no room yet.
 * A pixel's leeway, as the canvas and the select round apart. False while nothing could measure.
 */
export function isSelectTextCut(fit: SelectTextFit | null): boolean {
  return fit !== null && fit.text > (fit.room ?? fit.limit) + 1;
}

/**
 * Measures `text` in `select`'s font, with a canvas (#1769, #1781), and gives `report` the fit:
 * again as the select is resized (its room only) and once a font loads (the text's width too).
 * Nothing where nothing can measure (a test's page).
 */
function useSelectMeasure(
  select: RefObject<HTMLSelectElement | null>,
  text: string,
  chromePx: number,
  maxCharacters: number | undefined,
  report: (fit: SelectTextFit) => void,
): void {
  useLayoutEffect(() => {
    const element = select.current;
    const context = element?.ownerDocument.createElement("canvas").getContext("2d");
    if (element === null || element === undefined || context === null || context === undefined) {
      return;
    }
    let widths = { text: 0, limit: Number.POSITIVE_INFINITY };
    const measureText = () => {
      context.font = getComputedStyle(element).font;
      widths = {
        text: context.measureText(text).width,
        limit:
          maxCharacters === undefined
            ? Number.POSITIVE_INFINITY
            : context.measureText("0").width * maxCharacters,
      };
    };
    const measure = () =>
      report({
        ...widths,
        room: element.offsetWidth === 0 ? null : element.offsetWidth - chromePx,
      });
    const loaded = () => {
      measureText();
      measure();
    };
    loaded();
    const fonts: FontFaceSet | undefined = element.ownerDocument.fonts;
    fonts?.addEventListener("loadingdone", loaded);
    const Observer = element.ownerDocument.defaultView?.ResizeObserver;
    const resized = Observer === undefined ? undefined : new Observer(measure);
    resized?.observe(element);
    return () => {
      resized?.disconnect();
      fonts?.removeEventListener("loadingdone", loaded);
    };
  }, [select, text, chromePx, maxCharacters, report]);
}

/**
 * How wide `text` is in `select`'s font, the most room the select keeps for it (`maxCharacters`
 * average characters, if given), and the room it has: its width less `chromePx`, its own padding,
 * edge and arrow. Kept up to date as it's resized. Null where nothing can measure. For a select
 * whose width follows its text, as the page picker's does; one that only needs to know whether
 * it's cut takes {@link useSelectTextCut}.
 */
export function useSelectTextFit(
  select: RefObject<HTMLSelectElement | null>,
  text: string,
  chromePx: number,
  maxCharacters?: number,
): SelectTextFit | null {
  const [fit, setFit] = useState<SelectTextFit | null>(null);
  const report = useCallback(
    (measured: SelectTextFit) =>
      setFit((last) =>
        last?.text === measured.text && last.limit === measured.limit && last.room === measured.room
          ? last
          : measured,
      ),
    [],
  );
  useSelectMeasure(select, text, chromePx, maxCharacters, report);
  return fit;
}

/**
 * Whether `select` is too narrow for `text` ({@link isSelectTextCut}), kept up to date as it's
 * resized. Draws again only when that changes, not at each pixel of a column being dragged.
 */
export function useSelectTextCut(
  select: RefObject<HTMLSelectElement | null>,
  text: string,
  chromePx: number,
): boolean {
  const [cut, setCut] = useState(false);
  const report = useCallback((fit: SelectTextFit) => setCut(isSelectTextCut(fit)), []);
  useSelectMeasure(select, text, chromePx, undefined, report);
  return cut;
}
