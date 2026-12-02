/** A text drawn cut short with no tooltip to read the rest: what {@link cutTextFaults} finds. */
export type CutTextFault = {
  /** The element's text, trimmed. */
  readonly text: string;
  /** How wide its text is, and the box it's cut to, in CSS pixels. */
  readonly width: number;
  readonly box: number;
};

/**
 * Text cut short with no tooltip to read the rest (#1865; docs/ui-rules.md §1, §8.4), in the page:
 * run it as `page.evaluate(cutTextFaults)`, so it's self-contained.
 *
 * It counts only an element shown that holds text itself (a text node of its own) and is drawn to
 * cut it: its sideways overflow hidden or clipped, with an ellipsis (`truncate`) or on one line
 * (`whitespace-nowrap`). An overflow hidden for rounding, a scroll area or a clip around blocks
 * holds no text of its own, so isn't counted. One is cut when its text is wider than its box by
 * more than 1 px, which allows for rounding at 125%.
 *
 * A cut one passes when a tooltip can show it whole: it, or an ancestor up to the control that
 * holds it, is a tooltip's trigger (`WithTooltip`, `whenCut` or not), or the control's own wrapper
 * is (`WithTooltip disableable`). Left out:
 * - text for screen readers only: `sr-only`, or any box 1 px wide or less, as a visually hidden
 *   heading is (the command box's "Commands");
 * - a decoration hidden from screen readers (`aria-hidden`), as a theme card's sample text is: a
 *   preview of the theme's look, not something to read;
 * - a tooltip's own text.
 */
export function cutTextFaults(): CutTextFault[] {
  const TRIGGER = '[data-slot="tooltip-trigger"]';
  const CONTROL =
    "button, a[href], input, select, textarea, label, summary, [tabindex], [role='option'], [role='tab'], [role='menuitem'], [role='treeitem']";
  const holdsText = (element: Element) =>
    [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
    );
  const drawnToCut = (style: CSSStyleDeclaration) =>
    (style.overflowX === "hidden" || style.overflowX === "clip") &&
    (style.textOverflow === "ellipsis" || style.whiteSpace === "nowrap");
  const tipped = (element: Element) => {
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
      if (at.matches(TRIGGER)) return true;
      if (at.matches(CONTROL)) return at.parentElement?.matches(TRIGGER) === true;
    }
    return false;
  };
  const faults: CutTextFault[] = [];
  for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
    if (!holdsText(element) || !element.checkVisibility()) continue;
    const hidden = '.sr-only, [aria-hidden="true"], [data-slot="tooltip-content"]';
    if (element.closest(hidden) !== null || element.clientWidth <= 1) continue;
    if (!drawnToCut(getComputedStyle(element))) continue;
    if (element.scrollWidth <= element.clientWidth + 1 || tipped(element)) continue;
    faults.push({
      text: (element.textContent ?? "").trim(),
      width: element.scrollWidth,
      box: element.clientWidth,
    });
  }
  return faults;
}
