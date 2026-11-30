import type { Locator } from "@playwright/test";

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
 *   "/", "–" or "—" ("Full-/width"), so those part words.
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
        for (const match of words.matchAll(/[^\s\-/–—]+/g)) {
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
