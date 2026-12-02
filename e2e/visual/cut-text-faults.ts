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
 * It counts an element shown that is drawn to cut its text: its sideways overflow hidden or
 * clipped, with an ellipsis (`truncate`) or on one line (`whitespace-nowrap`), and with text in it,
 * its own or its children's (`<div class="truncate"><span>…</span></div>`, #1731). One is cut when
 * its text is wider than its box by more than 1 px, which allows for rounding at 125%. Of a cut one
 * inside another, only the inner one is counted. A scroll area or a clip around blocks isn't drawn
 * to cut text, so isn't counted.
 *
 * A cut one passes when a tooltip shows it whole: it, or an ancestor up to the control that holds
 * it, or the control's own wrapper (`WithTooltip disableable`), is a tooltip's trigger whose text
 * (`data-tooltip-text`, which `WithTooltip` sets from a string tooltip) holds the cut text (#1731).
 * A tooltip saying something else (a button's action, over a cut name) doesn't pass it. Left out:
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
  const HIDDEN = '.sr-only, [aria-hidden="true"], [data-slot="tooltip-content"]';
  const words = (text: string) => text.replace(/\s+/g, " ").trim();
  /** The text `element` shows: its text nodes', less what's for screen readers only. */
  const shownText = (element: Element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.parentElement?.closest(HIDDEN) === null) parts.push(node.textContent ?? "");
    }
    return words(parts.join(""));
  };
  const drawnToCut = (style: CSSStyleDeclaration) =>
    (style.overflowX === "hidden" || style.overflowX === "clip") &&
    (style.textOverflow === "ellipsis" || style.whiteSpace === "nowrap");
  /** Whether a tooltip on `element`, or on the control that holds it, shows `text` whole. */
  const tipped = (element: Element, text: string) => {
    const says = (trigger: Element | null | undefined) =>
      trigger?.matches(TRIGGER) === true &&
      words(trigger.getAttribute("data-tooltip-text") ?? "").includes(text);
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
      if (says(at)) return true;
      if (at.matches(CONTROL)) return says(at.parentElement);
    }
    return false;
  };
  const cut: { readonly element: HTMLElement; readonly text: string }[] = [];
  for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
    if (!element.checkVisibility() || element.closest(HIDDEN) !== null) continue;
    if (element.clientWidth <= 1 || !drawnToCut(getComputedStyle(element))) continue;
    if (element.scrollWidth <= element.clientWidth + 1) continue;
    const text = shownText(element);
    if (text !== "") cut.push({ element, text });
  }
  return cut
    .filter(
      (each) =>
        !cut.some((inner) => inner !== each && each.element.contains(inner.element)) &&
        !tipped(each.element, each.text),
    )
    .map(({ element, text }) => ({ text, width: element.scrollWidth, box: element.clientWidth }));
}
