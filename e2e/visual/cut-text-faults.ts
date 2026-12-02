/**
 * A text drawn cut short with no tooltip to read the rest, or squeezed narrower than its first
 * letter: what {@link cutTextFaults} finds.
 */
export type CutTextFault = {
  /** The element's text, trimmed. */
  readonly text: string;
  /** How wide its text is, and the box it's cut to, in CSS pixels. */
  readonly width: number;
  readonly box: number;
  /**
   * Its box is narrower than its first letter and the ellipsis (#1880): nothing of it can be read
   * where it stands, so it's a fault whether a tooltip shows it whole or not. With the room it has,
   * from where its text starts to its clip, and the room they need, in CSS pixels.
   */
  readonly squeezed: false | { readonly room: number; readonly needs: number };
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
 * A tooltip saying something else (a button's action, over a cut name) doesn't pass it.
 *
 * One squeezed narrower than its first letter and the ellipsis, in its own font, never passes: a
 * tooltip doesn't make a name readable where it stands (#1880). Left out:
 * - text for screen readers only: `sr-only`, or a box clipped away whole (`clip: rect(0 0 0 0)`, or
 *   a `clip-path` that shows none of it), as a visually hidden label is (the command box's
 *   "Commands"). A clip that shows part of the box hides nothing, so its text is checked;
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
  /** A length of `size` px, or a percentage of it: what `clip` and `clip-path` give. */
  const length = (value: string, size: number) =>
    value.endsWith("%") ? (Number.parseFloat(value) / 100) * size : Number.parseFloat(value) || 0;
  /** Whether `element` is clipped away whole: `clip` or `clip-path` shows none of its box. */
  const clippedAway = (element: Element) => {
    const style = getComputedStyle(element);
    const { width, height } = element.getBoundingClientRect();
    const rect = /^rect\((.*)\)$/.exec(style.clip);
    if (rect !== null) {
      // rect(top, right, bottom, left); `auto` is the box's own edge.
      const edge = (value: string | undefined, auto: number) =>
        value === undefined || value === "auto" ? auto : Number.parseFloat(value) || 0;
      const [top, right, bottom, left] = (rect[1] ?? "").split(/,\s*|\s+/);
      if (edge(right, width) <= edge(left, 0) || edge(bottom, height) <= edge(top, 0)) return true;
    }
    const shape = /^(inset|circle|ellipse)\((.*)\)$/.exec(style.clipPath);
    if (shape === null) return false;
    const values =
      (shape[2] ?? "").split(" round ")[0]?.split(" at ")[0]?.trim().split(/\s+/) ?? [];
    if (shape[1] === "inset") {
      // inset(top right bottom left), as margins are given: one to four values.
      const [top = "0", right = top, bottom = top, left = right] = values;
      return (
        length(top, height) + length(bottom, height) >= height ||
        length(left, width) + length(right, width) >= width
      );
    }
    // A circle or an ellipse with no radius.
    return values.some((radius) => /^0(\.0+)?(px|%)?$/.test(radius));
  };
  /** Whether `element`, or a box round it, is clipped away whole. */
  const hiddenWhole = (element: Element) => {
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
      if (clippedAway(at)) return true;
    }
    return false;
  };
  /**
   * The room `element` has and the room the first letter of `text` and an ellipsis need, when it
   * has less; otherwise false. They're measured in a hidden span inside it, so in the font the page
   * draws it in: a canvas can resolve `system-ui` to another font than the page does.
   */
  const squeezed = (element: HTMLElement, style: CSSStyleDeclaration, text: string) => {
    const probe = document.createElement("span");
    probe.style.cssText = "position: absolute; visibility: hidden; white-space: pre; padding: 0";
    probe.textContent = `${Array.from(text)[0] ?? ""}…`;
    element.append(probe);
    const needs = probe.offsetWidth;
    probe.remove();
    // From where its text starts to the edge it's clipped at: the browser draws the first letter
    // and the ellipsis into the padding on the right when the content box is too narrow for them.
    const room = element.clientWidth - Number.parseFloat(style.paddingLeft);
    // Less 1 px for rounding, as at 125%.
    return room < needs - 1 ? { room, needs } : false;
  };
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
  const cut: {
    readonly element: HTMLElement;
    readonly text: string;
    readonly squeezed: CutTextFault["squeezed"];
  }[] = [];
  for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
    if (!element.checkVisibility() || element.closest(HIDDEN) !== null) continue;
    const style = getComputedStyle(element);
    if (!drawnToCut(style) || element.scrollWidth <= element.clientWidth + 1) continue;
    const text = shownText(element);
    if (text === "" || hiddenWhole(element)) continue;
    cut.push({ element, text, squeezed: squeezed(element, style, text) });
  }
  return cut
    .filter(
      (each) =>
        !cut.some((inner) => inner !== each && each.element.contains(inner.element)) &&
        (each.squeezed !== false || !tipped(each.element, each.text)),
    )
    .map(({ element, text, squeezed }) => ({
      text,
      width: element.scrollWidth,
      box: element.clientWidth,
      squeezed,
    }));
}
