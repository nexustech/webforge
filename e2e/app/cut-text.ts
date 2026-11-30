import type { Locator } from "@playwright/test";

/**
 * The text of each element matching `selector` inside `root` that's cut short: wider than its own
 * box, as `truncate` (an ellipsis) or a hidden overflow cuts it (#1719, docs/ui-rules.md §6.2).
 * One drawn nowhere (no width) isn't counted. Empty when every one shows whole.
 */
export function cutText(root: Locator, selector: string): Promise<string[]> {
  return root
    .locator(selector)
    .evaluateAll((elements) =>
      elements
        .filter(
          (element) => element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1,
        )
        .map((element) => element.textContent ?? ""),
    );
}
