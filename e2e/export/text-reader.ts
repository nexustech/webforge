import type { Page } from "@playwright/test";
import { AA_TEXT, type Srgb, srgbContrast } from "@webforge/themes";

// Reads every text on an exported page with what's behind it, as the browser draws both, for the
// tests that a chosen colour leaves it readable (#2965, #2974).

/** The contrast an icon or a control's mark needs with what's behind it (WCAG 1.4.11). */
const AA_MARK = 3;

/** What the page draws in a colour, as `readTexts` finds it. */
type Drawn = {
  readonly words: string;
  /** Its own colour, before any fade. */
  readonly colour: Srgb;
  readonly ink: Srgb;
  readonly ground: Srgb;
  readonly mark: boolean;
  readonly where: string;
};

/**
 * Every text in the page's sections, and every tick, dot and icon, on the nearest solid
 * background behind it, a fade between the two counted. That's its box, or its section's own
 * Background, or its gradient, read at both ends. A section over a picture has one gone from Media, under a Neutral overlay, which
 * is read at full strength: the least a picture under it can do to a text. What a visitor types is
 * read on its field, and what the script writes (a lightbox's caption) where it will be. Returns
 * those under AA's contrast, how many were read, and which of the `boxes` hold none. With `within`,
 * only what's in an element it matches; with `rings`, each button's focus ring too; with
 * `everywhere`, the Header and Footer too. And all that was `drawn`, for a test of its own.
 */
export async function readTexts(
  page: Page,
  boxes: readonly string[] = [],
  {
    within,
    rings = false,
    everywhere = false,
  }: { readonly within?: string; readonly rings?: boolean; readonly everywhere?: boolean } = {},
) {
  const { drawn, missing } = await page.evaluate(
    ({ known, within, rings, everywhere }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) throw new Error("No canvas to read colours with");
      const pixels = new Map<string, readonly number[]>();
      // As a pixel: browsers write the same colour in different spaces.
      const pixel = (color: string): readonly number[] => {
        const kept = pixels.get(color);
        if (kept !== undefined) return kept;
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const read = [...context.getImageData(0, 0, 1, 1).data];
        pixels.set(color, read);
        return read;
      };
      /** `top` over `under` at `strength`, as channels from 0 to 1. */
      const over = (top: readonly number[], under: readonly number[], strength = 1): Srgb => {
        const [r = 0, g = 0, b = 0] = top.map(
          (channel, at) => (channel * strength + (under[at] ?? 0) * (1 - strength)) / 255,
        );
        return { r, g, b };
      };
      const neutrals = new Map<Element, readonly number[]>();
      /** The theme's Neutral as `section` has it, Reversed or not, read once: it draws the page again. */
      const neutralIn = (section: Element) => {
        const kept = neutrals.get(section);
        if (kept !== undefined) return kept;
        const probe = document.createElement("i");
        probe.style.color = "var(--color-neutral)";
        section.append(probe);
        const read = pixel(getComputedStyle(probe).color);
        probe.remove();
        neutrals.set(section, read);
        return read;
      };
      const found = new Set<string>();
      const drawn: Drawn[] = [];
      const check = (
        element: Element,
        section: Element,
        words: string,
        ink = getComputedStyle(element).color,
        mark = false,
      ) => {
        if (within !== undefined && element.closest(within) === null) return;
        const colour = pixel(ink);
        const add = (ground: readonly number[], fade: number, box: Element) => {
          const reversed = section.hasAttribute("data-theme") ? ", Reversed" : "";
          drawn.push({
            words,
            colour: over(colour, colour),
            ink: over(colour, ground, ((colour[3] ?? 0) / 255) * fade),
            ground: over(ground, ground),
            mark,
            where: `"${words.slice(0, 40)}" in ${element.localName}.${element.getAttribute("class")} on ${box.localName}.${box.className}${reversed}`,
          });
        };
        // A picture's layers are in a stacking context of the section's own.
        const picture = section.matches(".isolate");
        let fade = 1;
        // A see-through Background, nearest first: it tints whatever solid one is behind it.
        // A gradient with a see-through end is two at once.
        const tints: (readonly (readonly number[])[])[] = [];
        const addTinted = (ground: readonly number[], box: Element) => {
          const grounds = tints.reduceRight<readonly (readonly number[])[]>(
            (unders, ends) =>
              ends.flatMap((tint) =>
                // A solid end hides what's under it.
                (tint[3] === 255 ? unders.slice(0, 1) : unders).map((under) => {
                  const { r, g, b } = over(tint, under, (tint[3] ?? 0) / 255);
                  return [r * 255, g * 255, b * 255, 255];
                }),
              ),
            [ground],
          );
          for (const each of grounds) add(each, fade, box);
        };
        for (let box: Element | null = element; box !== null; box = box.parentElement) {
          const style = getComputedStyle(box);
          const ground = pixel(style.backgroundColor);
          // A Hero's overlay is a layer of its own over the section's colours, under the text (HH-3).
          const layer = box === section && section.querySelector(":scope > div.absolute.inset-0");
          if (layer) tints.push([pixel(getComputedStyle(layer).backgroundColor)]);
          const ends = style.backgroundImage.startsWith("linear-gradient")
            ? (style.backgroundImage.match(/\b(?:oklch|oklab|rgba?|color)\([^()]*\)/g) ?? []).map(
                pixel,
              )
            : [];
          if (ends.length === 2 && ends.every((end) => end[3] === 255)) {
            for (const end of ends) addTinted(end, box);
            return;
          }
          // A Carousel's current dot is filled with its own colour: what's behind it is what counts.
          const itself =
            box === element && element.matches("[data-wf-carousel-dots] .border-current");
          if (ends.length === 2 && !(picture && box === section)) tints.push(ends);
          if (ground[3] === 255 && !itself && !(picture && box === section)) {
            for (const selector of known) if (box.matches(selector)) found.add(selector);
            addTinted(ground, box);
            return;
          }
          const covered = picture && box === section;
          if (!itself && !covered && ground[3] !== 0 && ground[3] !== 255) tints.push([ground]);
          // A fading Carousel's slides wait at no strength: each is read as it is on its turn.
          if (!box.matches(".site-carousel-slide")) fade *= Number(style.opacity);
          if (box === section && picture) {
            addTinted(neutralIn(section), section);
            return;
          }
        }
        // A page with no colour of its own is white.
        addTinted([255, 255, 255, 255], section);
      };
      const unseen = "script, style, noscript, template, option, [hidden], :disabled";
      for (const section of document.querySelectorAll(
        `main > section${everywhere ? ", .site-header, .site-footer" : ""}`,
      )) {
        // Read once for each button, a page of them takes minutes: only the section that has it.
        if (within !== undefined && !section.matches(within) && !section.querySelector(within)) {
          continue;
        }
        const texts = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
        for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
          const words = node.textContent?.trim() ?? "";
          const parent = node.parentElement;
          if (words === "" || parent === null) continue;
          // A lightbox's backdrop has a Close for screen readers, which nobody sees.
          if (parent.closest(`${unseen}, .modal-backdrop`) !== null) continue;
          check(parent, section, words);
        }
        for (const written of section.querySelectorAll("p:empty, figcaption:empty")) {
          if (written.closest("[hidden]") === null)
            check(written, section, "written by the script");
        }
        for (const field of section.querySelectorAll(
          "input:not([type=hidden], [type=checkbox]), textarea, select",
        )) {
          if (field.closest("[hidden]") === null) check(field, section, "typed");
        }
        // An Icon element's colour is one someone chose.
        for (const icon of section.querySelectorAll("svg, .btn-ghost .border-current")) {
          if (icon.closest(`${unseen}, .site-icon`) === null) {
            check(icon, section, "an icon", undefined, true);
          }
        }
        for (const item of section.querySelectorAll(".wf-ticks ul > li, .site-step.border-s-2")) {
          const ink = getComputedStyle(item, "::before").backgroundColor;
          check(item, section, "a mark", ink, true);
        }
        for (const button of rings ? section.querySelectorAll(".btn") : []) {
          const { parentElement } = button;
          if (parentElement === null || button.closest(unseen) !== null) continue;
          const ring = getComputedStyle(button).outlineColor;
          check(parentElement, section, `the ring of ${button.className}`, ring, true);
        }
        for (const tick of section.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) {
          tick.checked = true;
          const ink = getComputedStyle(tick, "::before").backgroundColor;
          check(tick, section, "a tick", ink, true);
        }
      }
      return { drawn, missing: known.filter((selector) => !found.has(selector)) };
    },
    { known: [...boxes], within, rings, everywhere },
  );
  const failures = drawn
    .map(({ ink, ground, mark, where }) => ({ contrast: srgbContrast(ink, ground), mark, where }))
    .filter(({ contrast, mark }) => contrast < (mark ? AA_MARK : AA_TEXT))
    .map(({ contrast, where }) => `${contrast.toFixed(2)}: ${where}`);
  return { drawn, failures: [...new Set(failures)], missing, read: drawn.length };
}
