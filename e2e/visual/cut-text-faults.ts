/**
 * A text drawn cut short with no tooltip to read the rest, or squeezed narrower than its first
 * letter: what {@link cutTextFaults} finds.
 */
export type CutTextFault = {
  /** The element's text, trimmed. */
  readonly text: string;
  /** How wide its text is drawn, and how much of that shows, in CSS pixels. */
  readonly width: number;
  readonly box: number;
  /**
   * Its box is narrower than its first letter and the ellipsis (#1880): nothing of it can be read
   * where it stands, so it's a fault whether a tooltip shows it whole or not. With the room it has,
   * from where its text starts to its clip, and the room they need, in CSS pixels.
   */
  readonly squeezed: false | { readonly room: number; readonly needs: number };
  /**
   * The box round it that cuts it from outside (#1887), as its tag and first class (`ol.m-0`): its
   * own box fits it, or cuts it with an ellipsis, but a box round it clips that.
   */
  readonly clippedBy?: string;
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
 * Text can be cut from outside, too (#1887): its own box fits it, or cuts it with an ellipsis, but
 * a box round it whose sideways overflow is hidden or clipped is narrower and cuts that (a list
 * round a breadcrumb's steps). Each element with text of its own is drawn as far as that text goes,
 * or as far as a box round it that cuts its text itself; what shows is the part inside every box
 * round it that clips. Less than that by more than 1 px is cut, under the same rules as the rest.
 * The 1 px lets a card's `overflow-hidden`, kept to round its corners, touch a pixel of text at its
 * edge. The walk stops at the first scroll area, whose overflow can be scrolled to, and at a fixed
 * box; a box placed absolutely is clipped only from its containing block out. Text wholly out of
 * sight (a closed drawer's, a carousel's next slide) is left out.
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
   * How wide the first letter of `text` and an ellipsis are, measured in a hidden span inside
   * `element`, so in the font the page draws it in: a canvas can resolve `system-ui` to another
   * font than the page does.
   */
  const firstLetterWidth = (element: HTMLElement, text: string) => {
    const probe = document.createElement("span");
    probe.style.cssText = "position: absolute; visibility: hidden; white-space: pre; padding: 0";
    probe.textContent = `${Array.from(text)[0] ?? ""}…`;
    element.append(probe);
    const needs = probe.offsetWidth;
    probe.remove();
    return needs;
  };
  /**
   * The room `element` has and the room the first letter of `text` and an ellipsis need, when it
   * has less; otherwise false.
   */
  const squeezed = (element: HTMLElement, style: CSSStyleDeclaration, text: string) => {
    const needs = firstLetterWidth(element, text);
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
  /** How many viewport pixels a CSS pixel of `element` is: more than 1 under CSS zoom. */
  const scaleOf = (element: HTMLElement) =>
    element.offsetWidth > 0 ? element.getBoundingClientRect().width / element.offsetWidth : 1;
  /** The span sideways of `element`'s own text nodes, in the viewport, or undefined. */
  const ownTextSpan = (element: Element) => {
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    for (const node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || (node.textContent ?? "").trim() === "") continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width === 0) continue;
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
      }
    }
    return left < right ? { left, right } : undefined;
  };
  /** `element`'s padding box sideways, in the viewport: the edges its overflow is clipped at. */
  const paddingBox = (element: Element, style: CSSStyleDeclaration) => {
    const rect = element.getBoundingClientRect();
    const scale = element instanceof HTMLElement ? scaleOf(element) : 1;
    return {
      left: rect.left + Number.parseFloat(style.borderLeftWidth) * scale,
      right: rect.right - Number.parseFloat(style.borderRightWidth) * scale,
    };
  };
  /** How a fault names the box that clips it: its tag and its first class. */
  const named = (element: Element) =>
    [element.tagName.toLowerCase(), element.classList[0]]
      .filter((each) => each !== undefined)
      .join(".");
  /**
   * What shows of `element`'s own text when a box round it cuts it from outside (#1887): how far it's
   * drawn and how much shows (in the viewport), where its text starts, and the box that cuts it.
   * Undefined when it all shows, or none of it does.
   */
  const cutFromOutside = (element: HTMLElement) => {
    const own = ownTextSpan(element);
    if (own === undefined) return undefined;
    const ownStyle = getComputedStyle(element);
    let position = ownStyle.position;
    if (position === "fixed") return undefined;
    const drawn = { ...own };
    if (ownStyle.overflowX !== "visible") {
      // Its own clip, or its own ellipsis: drawn no further than its own box.
      const box = paddingBox(element, ownStyle);
      drawn.left = Math.max(drawn.left, box.left);
      drawn.right = Math.min(drawn.right, box.right);
    }
    const shown = { ...drawn };
    let clippedBy: Element | undefined;
    for (
      let at = element.parentElement;
      at !== null && at !== document.body;
      at = at.parentElement
    ) {
      const style = getComputedStyle(at);
      // A box placed absolutely is clipped only from its containing block out.
      if (position === "absolute" && style.position === "static") continue;
      if (style.overflowX === "auto" || style.overflowX === "scroll") break;
      if (style.overflowX === "hidden" || style.overflowX === "clip") {
        const box = paddingBox(at, style);
        if (drawnToCut(style)) {
          // It cuts its text itself, as the first pass checks: drawn no further than it.
          drawn.left = Math.max(drawn.left, box.left);
          drawn.right = Math.min(drawn.right, box.right);
        } else if (box.left > shown.left || box.right < shown.right) {
          clippedBy = at;
        }
        shown.left = Math.max(shown.left, box.left);
        shown.right = Math.min(shown.right, box.right);
      }
      position = style.position;
      if (position === "fixed") break;
    }
    if (clippedBy === undefined) return undefined;
    const scale = scaleOf(element);
    const width = (drawn.right - drawn.left) / scale;
    const box = (shown.right - shown.left) / scale;
    if (box <= 0 || box >= width - 1) return undefined;
    return { width, box, start: own.left, shown, scale, clippedBy };
  };
  type Cut = {
    readonly element: HTMLElement;
    readonly text: string;
    readonly squeezed: CutTextFault["squeezed"];
    readonly width: number;
    readonly box: number;
    readonly clippedBy?: string;
  };
  const cut: Cut[] = [];
  for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
    if (!element.checkVisibility() || element.closest(HIDDEN) !== null) continue;
    const style = getComputedStyle(element);
    if (!drawnToCut(style) || element.scrollWidth <= element.clientWidth + 1) continue;
    const text = shownText(element);
    if (text === "" || hiddenWhole(element)) continue;
    cut.push({
      element,
      text,
      squeezed: squeezed(element, style, text),
      width: element.scrollWidth,
      box: element.clientWidth,
    });
  }
  // Text a box round it cuts from outside (#1887).
  const outside: Cut[] = [];
  for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
    if (!element.checkVisibility() || element.closest(HIDDEN) !== null) continue;
    const clip = cutFromOutside(element);
    if (clip === undefined) continue;
    const text = shownText(element);
    if (text === "" || hiddenWhole(element)) continue;
    // Squeezed when what shows starts after its first letter, or ends before the first letter and
    // an ellipsis would; less 1 px for rounding.
    const needs = firstLetterWidth(element, text);
    const room = (clip.shown.right - Math.max(clip.start, clip.shown.left)) / clip.scale;
    const late = clip.shown.left > clip.start + clip.scale;
    outside.push({
      element,
      text,
      squeezed: late || room < needs - 1 ? { room, needs } : false,
      width: clip.width,
      box: clip.box,
      clippedBy: named(clip.clippedBy),
    });
  }
  return [
    ...cut.filter(
      (each) =>
        !cut.some((inner) => inner !== each && each.element.contains(inner.element)) &&
        !outside.some((other) => other.element === each.element),
    ),
    ...outside,
  ]
    .filter((each) => each.squeezed !== false || !tipped(each.element, each.text))
    .map(({ text, width, box, squeezed, clippedBy }) => ({
      text,
      width,
      box,
      squeezed,
      ...(clippedBy === undefined ? {} : { clippedBy }),
    }));
}
