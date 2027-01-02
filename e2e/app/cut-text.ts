import type { Locator } from "@playwright/test";
import { FIELD_SELECT_CHROME_PX } from "@webforge/editor-ui/select-chrome";

/** What {@link cutText} found. */
export type CutText = {
  /** How many of the elements it measured: drawn, with a box. */
  readonly checked: number;
  /** The text of each one cut short, with how. Empty when every one shows whole. */
  readonly cut: readonly string[];
};

/**
 * Measures each element matching `selector` inside `root` for text cut short (#1719,
 * docs/ui-rules.md §6, item 2):
 * - wider than its own box, as `truncate` (an ellipsis) or a hidden overflow cuts it;
 * - a word of it split across two lines, as `overflow-wrap` breaks one too long for its line
 *   ("element / s"): the word's Range then has a box on each line. A line may break after "-",
 *   "/", "–", "—" or "…" ("Full-/width"), so those part words; an
 *   ellipsis stays with the word before it, so one alone on the next line is a split.
 *
 * Give it a box (a block, a flex or grid item), not an inline element, whose width is 0: the
 * Edit panel's label cells are `[data-field-label]`. One not drawn (no box) isn't counted.
 */
export function cutText(root: Locator, selector: string): Promise<CutText> {
  return root.locator(selector).evaluateAll((elements) => {
    let checked = 0;
    const cut: string[] = [];
    for (const element of elements) {
      if (element.getClientRects().length === 0) continue;
      checked++;
      const text = element.textContent ?? "";
      if (element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1) {
        cut.push(`${text} (wider than its box)`);
        continue;
      }
      // Each word of each of its text nodes: a mark (a search's match) splits a label's text.
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const split: string[] = [];
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const words = node.textContent ?? "";
        for (const match of words.matchAll(/[^\s\-/–—…]+…?/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          // Lines, not boxes: one line can give a word more than one box.
          const tops = new Set([...range.getClientRects()].map((box) => Math.round(box.top)));
          if (tops.size > 1) split.push(match[0]);
        }
      }
      if (split.length > 0) cut.push(`${text} (split: ${split.join(", ")})`);
    }
    return { checked, cut };
  });
}

/**
 * Measures each native select inside `root` for a shown choice cut short with no way to read it
 * whole (#1781, docs/ui-rules.md §1). A select's text has no box of its own, so `cutText` can't:
 * its chosen option's text is measured in the select's font, against the select's width less its
 * own padding, edge and arrow (editor-ui's `FIELD_SELECT_CHROME_PX`). A cut one passes only
 * with a tooltip saying the choice whole (`data-tooltip-text`, as `WithTooltip` marks it). One not
 * drawn isn't counted. A cut one is reported with what was measured (#2149): "Page colours (no
 * tooltip: its text 96 px, the select 120 px, 84 px of room)".
 */
export function cutSelects(root: Locator): Promise<CutText> {
  return root.locator("select").evaluateAll((elements, chromePx) => {
    const context = document.createElement("canvas").getContext("2d");
    let checked = 0;
    const cut: string[] = [];
    if (context === null) return { checked, cut };
    for (const element of elements) {
      if (!(element instanceof HTMLSelectElement) || element.getClientRects().length === 0) {
        continue;
      }
      checked++;
      const text = element.selectedOptions[0]?.textContent ?? "";
      context.font = getComputedStyle(element).font;
      const room = element.offsetWidth - chromePx;
      const width = context.measureText(text).width;
      if (width <= room + 1) continue;
      if (element.getAttribute("data-tooltip-text") !== text) {
        cut.push(
          `${text} (no tooltip: its text ${Math.round(width)} px, the select ${element.offsetWidth} px, ${Math.round(room)} px of room)`,
        );
      }
    }
    return { checked, cut };
  }, FIELD_SELECT_CHROME_PX);
}
