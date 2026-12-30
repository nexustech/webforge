import type { Page } from "@playwright/test";
import { RING_INSIDE_CLASS } from "@webforge/model";
import { colourReader } from "../drawn-colour.js";

// Puts the focus on every control of an exported page and reads what shows it (#3087), as the browser
// draws it: which kind of line, and that it's whole, moves nothing and covers nothing beside it.

/** What a visitor's keyboard can reach. */
const CONTROLS =
  "a[href], button:not(:disabled), input:not([type=hidden], :disabled), select, textarea, summary, [tabindex='0']";

/** A kind of control, by the first of these that it is. */
const KINDS = {
  "a picture that opens larger": `.${RING_INSIDE_CLASS}`,
  "a question": ".collapse > summary",
  "a carousel's control": "[data-wf-carousel-controls] *, [data-wf-carousel-dots] *",
  "a tick box": ".checkbox",
  "a field": ".input, .textarea, .select",
  "a menu's link": ".menu a, .menu summary",
  "a button": ".btn",
  "a link": "a",
} as const;
export type Kind = keyof typeof KINDS | "another";

/** What `readRings` found: what's wrong, each once, and how many of each kind it read. */
export type Rings = {
  readonly failures: readonly string[];
  readonly read: Readonly<Partial<Record<Kind, number>>>;
};

/**
 * Focuses each control in what matches `within`, as with a keyboard, and reads its line. It's a dark
 * and a light line of the browser's own two colours, or, for words alone, one in their colour.
 */
export async function readRings(page: Page, within = "body"): Promise<Rings> {
  const pixel = await colourReader(page);
  // The keyboard in use, or no focus is shown. Nothing moves on its way there: the tests' own `page`
  // stops that (`test.ts`).
  await page.keyboard.press("Tab");
  return page.evaluate(
    ({ pixel, within, controls, insideClass, kinds }) => {
      const failures = new Set<string>();
      const read: Partial<Record<string, number>> = {};
      const same = (one: string, other: string) => String(pixel(one)) === String(pixel(other));
      const seen = (element: Element) =>
        element.checkVisibility({ visibilityProperty: true, opacityProperty: false }) &&
        element.closest("[inert], .modal-backdrop") === null;
      const all = [
        ...document.querySelectorAll<HTMLElement>(`:is(${within}) :is(${controls})`),
      ].filter(seen);
      type Box = { left: number; top: number; right: number; bottom: number };
      const boxOf = (element: Element | Range, by = 0): Box => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left: left - by, top: top - by, right: right + by, bottom: bottom + by };
      };
      const areOver = (one: Box, other: Box, by = 0.5) =>
        Math.min(one.right, other.right) - Math.max(one.left, other.left) > by &&
        Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > by;
      /** The words of `root`, each with its own box. */
      const wordsIn = (root: Element) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const found: { readonly node: Node; readonly box: Box }[] = [];
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const parent = node.parentElement;
          if (node.textContent?.trim() === "" || parent === null || !seen(parent)) continue;
          if (parent.closest("script, style, option, .sr-only") !== null) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          found.push({ node, box: boxOf(range) });
        }
        return found;
      };
      /** The browser's own two colours in `parent`, which only its color-scheme decides. */
      const lines = new Map<string, { readonly dark: string; readonly light: string }>();
      const linesIn = (parent: Element) => {
        const { colorScheme } = getComputedStyle(parent);
        const known = lines.get(colorScheme);
        if (known !== undefined) return known;
        const probe = document.createElement("i");
        parent.append(probe);
        const colourOf = (name: string) => {
          probe.style.color = name;
          return getComputedStyle(probe).color;
        };
        const found = { dark: colourOf("CanvasText"), light: colourOf("Canvas") };
        probe.remove();
        lines.set(colorScheme, found);
        return found;
      };
      // Read once: a focus moves nothing, which is checked too.
      // A question, a tab's text and a link of words are only words, which are read as such; a
      // Carousel's dot is drawn smaller than it's pressed, and a question with an icon is its icon:
      // the next one's room above its words is there to be drawn on.
      const boxes = all
        .filter((element) =>
          element.matches(".btn, .input, .textarea, .select, .checkbox, :has(img, svg)"),
        )
        .map((element) => ({
          element,
          box: boxOf(
            element.querySelector(
              element.matches("summary") ? "img, svg" : ":scope > .border-current",
            ) ?? element,
          ),
        }));
      const words = new Map<Element, ReturnType<typeof wordsIn>>();
      const wordsBy = (root: Element) => {
        const found = words.get(root) ?? wordsIn(root);
        words.set(root, found);
        return found;
      };

      for (const control of all) {
        const kind =
          Object.entries(kinds).find(([, selector]) => control.matches(selector))?.[0] ?? "another";
        // What draws the ring: the picture in a link that has it inside, a question's box.
        const holder =
          (control.matches(`.${insideClass}`) && control.querySelector("img")) ||
          (control.matches(".collapse > summary") && control.parentElement) ||
          control;
        const fail = (what: string) => {
          const section = control.closest("section, header, footer");
          failures.add(
            `${kind} <${control.localName} class="${control.className}"> "${control.textContent.trim().slice(0, 30)}" in ${section?.className.split(" ")[0]}: ${what}`,
          );
        };
        const before = boxOf(holder);
        const long = document.documentElement.scrollHeight;
        control.focus({ preventScroll: true });
        if (document.activeElement !== control) {
          fail("doesn't take the focus");
          continue;
        }
        read[kind] = (read[kind] ?? 0) + 1;
        const style = getComputedStyle(holder);
        const { outlineStyle, outlineWidth, outlineColor, boxShadow } = style;
        const after = boxOf(holder);
        const moved =
          Object.entries(before).some(
            ([side, at]) => Math.abs(after[side as keyof Box] - at) > 0.5,
          ) || Math.abs(document.documentElement.scrollHeight - long) > 0.5;
        if (moved) fail(`moves: ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
        if (outlineStyle !== "solid" || outlineWidth !== "2px") {
          fail(`its line is ${outlineWidth} ${outlineStyle}`);
          continue;
        }
        const { dark, light } = linesIn(holder.parentElement ?? document.body);
        let reach = 0;
        const isWords = control.textContent.trim() !== "" && !control.querySelector("img, svg");
        const hasShadow = boxShadow.includes(" 0px 0px 0px ");
        const inWords = isWords && same(outlineColor, getComputedStyle(control).color);
        if (same(outlineColor, dark) && !(inWords && !hasShadow)) {
          // The shadow with no blur that isn't part of a Shadow someone chose: its spread.
          const spreads = [
            ...boxShadow.matchAll(/(rgba?\([^)]*\)|\w+\([^)]*\)) 0px 0px 0px ([\d.]+)px/g),
          ]
            .filter(([, colour = ""]) => same(colour, light))
            .map(([, , spread]) => Number(spread));
          reach = Math.max(0, ...spreads);
          const isBorder = style.borderTopWidth === "6px" && same(style.borderTopColor, light);
          if (reach < 4 && !isBorder) fail(`has no light line beside its dark one: ${boxShadow}`);
        } else if (inWords) {
          reach = Math.max(0, Number.parseFloat(style.outlineOffset) + 2);
        } else {
          fail(`its line is ${outlineColor}`);
        }

        const ring = boxOf(holder, reach);
        // Cut off by what it's in: a strip that scrolls, a picture's frame.
        for (
          let at = holder.parentElement;
          at !== null && at !== document.body;
          at = at.parentElement
        ) {
          const { overflowX, overflowY, overflowClipMargin, position } = getComputedStyle(at);
          const spare = overflowX === "clip" ? Number.parseFloat(overflowClipMargin) || 0 : 0;
          const frame = boxOf(at, spare);
          const cutX =
            overflowX !== "visible" &&
            (ring.left < frame.left - 0.5 || ring.right > frame.right + 0.5);
          const cutY =
            overflowY !== "visible" &&
            (ring.top < frame.top - 0.5 || ring.bottom > frame.bottom + 0.5);
          // Out of sight in a strip altogether, which scrolls to it when the keyboard gets there.
          if ((cutX || cutY) && areOver(boxOf(holder), frame))
            fail(`is cut off by .${at.className}`);
          if (position === "fixed") break;
        }
        // A link among the words of a text has them right beside it, whatever is drawn round it; and
        // how far apart things are in a component of the site's own is its author's to say.
        const isClose = inWords || control.closest(".wf-own") !== null;
        const box = boxOf(holder);
        for (const { element, box: other } of isClose ? [] : boxes) {
          if (holder.contains(element) || element.contains(holder) || areOver(box, other)) continue;
          if (areOver(ring, other)) {
            fail(`covers <${element.localName} class="${element.className}">`);
          }
        }
        const root = control.closest("section, header, footer") ?? document.body;
        for (const { node, box: other } of isClose ? [] : wordsBy(root)) {
          if (holder.contains(node) || areOver(box, other)) continue;
          // The box of a line of words has that much room above and under the letters.
          if (areOver(ring, other, 2)) {
            fail(`covers the words "${node.textContent?.trim().slice(0, 30)}"`);
          }
        }
        control.blur();
      }
      return { failures: [...failures], read };
    },
    { pixel, within, controls: CONTROLS, insideClass: RING_INSIDE_CLASS, kinds: KINDS },
  );
}
