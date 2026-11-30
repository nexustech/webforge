import type { Locator } from "@playwright/test";

/**
 * The text of each element matching `selector` inside `root` that's cut short (#1719,
 * docs/ui-rules.md §6, item 2), with how:
 * - wider than its own box, as `truncate` (an ellipsis) or a hidden overflow cuts it;
 * - a word of it split across two lines, as `overflow-wrap` breaks one too long for its line
 *   ("element / s"): the word's Range then has a box on each line.
 *
 * One drawn nowhere (no width) isn't counted. Empty when every one shows whole.
 */
export function cutText(root: Locator, selector: string): Promise<string[]> {
  return root.locator(selector).evaluateAll((elements) => {
    const cut: string[] = [];
    for (const element of elements) {
      if (element.clientWidth === 0) continue;
      const text = element.textContent ?? "";
      if (element.scrollWidth > element.clientWidth + 1) {
        cut.push(`${text} (wider than its box)`);
        continue;
      }
      // Each word of each of its text nodes: a mark (a search's match) splits a label's text.
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const split: string[] = [];
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const words = node.textContent ?? "";
        for (const match of words.matchAll(/\S+/g)) {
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
    return cut;
  });
}
