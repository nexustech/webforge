import { CUSTOM_CODE_CLASS, OWN_DRAWING_CLASS, RING_INSIDE_CLASS } from "@webforge/model";
import { expect, userEvent } from "storybook/test";

/** What a keyboard user can reach with Tab: links, form controls, a `<details>`' summary. */
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/**
 * Whether `element` is a tab that isn't chosen, in a row with one that is and that Tab reaches: the
 * row is one stop, and the arrow keys move along it. In a row with none, Tab must reach each.
 */
function isOtherTab(element: HTMLElement): boolean {
  if (!element.matches("[role='tab'][aria-selected='false'][tabindex='-1']")) return false;
  const row = element.closest("[role='tablist']");
  const chosen = [
    ...(row?.querySelectorAll<HTMLElement>("[role='tab'][aria-selected='true']") ?? []),
  ];
  return chosen.length === 1 && chosen[0]?.tabIndex === 0;
}

/** What can show the focus: an outline or ring, or a change of colour or underline. */
const FOCUS_STYLES = [
  "outline-style",
  "outline-width",
  "outline-color",
  "box-shadow",
  "background-color",
  "color",
  "border-color",
  "text-decoration-line",
] as const;

/**
 * How `control` looks, with what draws its ring, which can be the picture inside it, and its two
 * nearest ancestors: daisyUI shows some controls' focus on what holds them (an FAQ question's box),
 * and some by a change of colour (a menu's links), not a ring.
 */
function looks(control: HTMLElement): string {
  const { parentElement } = control;
  const elements = [control, ringedBy(control), parentElement, parentElement?.parentElement];
  return JSON.stringify(
    elements.map((element) => {
      if (element === null || element === undefined) return null;
      const style = getComputedStyle(element);
      return FOCUS_STYLES.map((name) => style.getPropertyValue(name));
    }),
  );
}

/** `value`, a colour, as `getComputedStyle` writes it for `element`. */
function computed(element: HTMLElement, value: string): string {
  const probe = document.createElement("span");
  probe.style.color = value;
  element.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

/** What draws `control`'s focus: the picture inside a link that opens it larger, a question's box. */
function ringedBy(control: HTMLElement): Element {
  if (control.matches(`.${RING_INSIDE_CLASS}`)) return control.querySelector("img") ?? control;
  return control.matches(".collapse > summary") ? (control.parentElement ?? control) : control;
}

/**
 * What's wrong with the line round `control`, which has the focus (#3087): it's the browser's own two
 * colours, which are seen on anything, or, round words alone, in the words' colour. Words in what the
 * site's own code wrote have the browser's ring.
 */
function ringFault(control: HTMLElement): string | undefined {
  const by = ringedBy(control);
  const line = getComputedStyle(by);
  const own = `:is(.${OWN_DRAWING_CLASS}, .${CUSTOM_CODE_CLASS}) *`;
  if (line.outlineStyle === "auto" && control.matches(own)) return undefined;
  if (line.outlineStyle !== "solid" || line.outlineWidth !== "2px") {
    return `its line is ${line.outlineWidth} ${line.outlineStyle}`;
  }
  const holder = by.parentElement ?? control;
  const [dark, light] = [computed(holder, "CanvasText"), computed(holder, "Canvas")];
  const both = [line.boxShadow, `${line.borderTopColor} ${line.borderTopWidth}`];
  if (line.outlineColor === dark && both.some((beside) => beside.includes(light))) return undefined;
  const isWords =
    (control.textContent ?? "").trim() !== "" && control.querySelector("img, svg") === null;
  return isWords && line.outlineColor === getComputedStyle(control).color
    ? undefined
    : `its line is ${line.outlineColor}, with ${both.join(" and ")} beside it`;
}

/** Whether `element` is inside a closed `<details>`, not its summary: hidden until it opens. */
function shut(element: Element): boolean {
  for (let details = element.closest("details"); details !== null; ) {
    const summary = details.querySelector(":scope > summary");
    if (!details.open && !(summary?.contains(element) ?? false)) return true;
    details = details.parentElement?.closest("details") ?? null;
  }
  return false;
}

/** No transitions while checking, so a control's look is read as it ends, not halfway. */
const STILL = "*, *::before, *::after { transition: none !important; animation: none !important; }";

/**
 * The keyboard check every site component's story ends with (2.16, standards §5), the way a
 * visitor without a mouse meets the export, before its script runs:
 * - Tab reaches every control on the page, in the page's order, and nothing hidden (a closed
 *   menu's links), nor a tab that isn't chosen;
 * - each control shows that it has the focus, by a line that can be seen on anything (#3087);
 * - a `<details>` (an FAQ question, a dropdown, the phone menu) opens and closes from its summary,
 *   which browsers do with Enter and Space as with a click. Synthetic key presses can't do that,
 *   so the check makes sure the summary is its `<details>`' own, then clicks it.
 *
 * It leaves the story as it found it, so the screenshot that follows is the story's own.
 */
export async function checkKeyboard(root: HTMLElement): Promise<void> {
  const controls = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    // Not hidden: a closed menu's links, or the lightbox, which daisyUI hides by its visibility.
    (element) =>
      element.checkVisibility({ visibilityProperty: true }) &&
      element.closest("[inert]") === null &&
      !isOtherTab(element),
  );
  // A browser's Tab skips what a closed `<details>` hides (the phone menu's links); the simulated
  // one doesn't know it is hidden and stops there, so it is out of its way while checking: the
  // phone menu's summary is then followed by the page's next control, as it is in a browser (HF-10).
  const skipped = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
    .filter(shut)
    .map((element) => ({ element, tabIndex: element.getAttribute("tabindex") }));
  for (const { element } of skipped) element.tabIndex = -1;
  const openAtFirst = [...root.querySelectorAll<HTMLDetailsElement>("details[open]")];
  // A strip of slides, which the browser scrolls to each link in turn.
  const strips = [...root.querySelectorAll("[data-wf-carousel-track]")].map((strip) => ({
    strip,
    left: strip.scrollLeft,
  }));
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur();
  const still = document.createElement("style");
  still.textContent = STILL;
  document.head.append(still);
  try {
    for (const control of controls) {
      const before = looks(control);
      await userEvent.tab();
      await expect(document.activeElement, "Tab reaches the next control").toBe(control);
      await expect(looks(control), `${describe(control)} shows its focus`).not.toBe(before);
      await expect(ringFault(control), `${describe(control)}'s focus is seen`).toBeUndefined();
      if (control.tagName === "SUMMARY") {
        const details = control.parentElement;
        await expect(
          details instanceof HTMLDetailsElement && details.querySelector(":scope > summary"),
          `${describe(control)} is its <details>' own summary`,
        ).toBe(control);
        if (details instanceof HTMLDetailsElement) {
          const open = details.open;
          control.click();
          await expect(details.open, `${describe(control)} opens and closes`).toBe(!open);
          control.click();
          await expect(details.open).toBe(open);
          // Opening one of a set of which only one is open closes the one that was (#1542).
          for (const other of openAtFirst) other.open = true;
        }
      }
    }
  } finally {
    for (const { element, tabIndex } of skipped) {
      if (tabIndex === null) element.removeAttribute("tabindex");
      else element.setAttribute("tabindex", tabIndex);
    }
    still.remove();
    const focused = document.activeElement;
    if (focused instanceof HTMLElement) focused.blur();
    for (const { strip, left } of strips) strip.scrollTo({ left, behavior: "instant" });
    window.scrollTo(0, 0);
  }
}

/** `element` named for a failure message: its tag and text. */
function describe(element: HTMLElement): string {
  return `<${element.tagName.toLowerCase()}> "${(element.textContent ?? "").trim().slice(0, 40)}"`;
}
