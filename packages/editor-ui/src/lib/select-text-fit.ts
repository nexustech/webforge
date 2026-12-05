import { type RefObject, useLayoutEffect, useState } from "react";

/**
 * A native select's shown text against its room, in CSS pixels: what {@link useSelectTextFit}
 * measures. A select's text has no box of its own, so it's measured in the select's font.
 */
export type SelectTextFit = {
  /** How wide the shown text is. */
  readonly text: number;
  /** How wide an average character ("0") is, for a limit set in characters. */
  readonly average: number;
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
 * Whether `fit`'s text is cut: wider than its room, or than `limit` while there's no room yet.
 * A pixel's leeway, as the canvas and the select round apart. False while nothing could measure.
 */
export function isSelectTextCut(fit: SelectTextFit | null, limit = Number.POSITIVE_INFINITY) {
  return fit !== null && fit.text > (fit.room ?? limit) + 1;
}

/**
 * How wide `text` is in `select`'s font, and the room `select` has for it: its width less
 * `chromePx`, its own padding, edge and arrow. Kept up to date as it's resized. Measured with a
 * canvas (#1769, #1781). Null where nothing can measure (a test's page).
 */
export function useSelectTextFit(
  select: RefObject<HTMLSelectElement | null>,
  text: string,
  chromePx: number,
): SelectTextFit | null {
  const [fit, setFit] = useState<SelectTextFit | null>(null);
  useLayoutEffect(() => {
    const element = select.current;
    const context = element?.ownerDocument.createElement("canvas").getContext("2d");
    if (element === null || element === undefined || context === null || context === undefined) {
      return;
    }
    const measure = () => {
      context.font = getComputedStyle(element).font;
      const measured: SelectTextFit = {
        text: context.measureText(text).width,
        average: context.measureText("0").width,
        room: element.offsetWidth === 0 ? null : element.offsetWidth - chromePx,
      };
      setFit((last) =>
        last?.text === measured.text &&
        last.average === measured.average &&
        last.room === measured.room
          ? last
          : measured,
      );
    };
    measure();
    const Observer = element.ownerDocument.defaultView?.ResizeObserver;
    if (Observer === undefined) return;
    const resized = new Observer(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, [select, text, chromePx]);
  return fit;
}
