import { basename } from "node:path";
import type { Page } from "@playwright/test";
import { AA_TEXT, type Srgb, srgbContrast } from "@webforge/themes";
import { BOX_TEXT_SITE, BOX_TEXT_THEMED_SITES, PHONE_ONLY } from "./sites/box-text.js";
import { expect, openSite, pageSection, test } from "./test.js";

// Text in a box over a picture with a Neutral overlay (#2965): every section and element, with each
// of its choices, in the page's colours and Reversed. The section's text is Neutral's text colour,
// for the overlay; a card, a question or a form's field is one of the page's surfaces, on which
// that colour can't be read.

/** The boxes known to be on the page, so the walk can't pass by finding none. */
const KNOWN_BOXES = [
  ".site-faq-item",
  ".site-accordion-item",
  ".site-feature.wf-card",
  ".site-stat.wf-card",
  ".site-team-member.wf-card",
  ".site-testimonial.wf-card",
  ".site-pricing-plan[data-featured].ring-1",
  ".site-pricing-plan[data-featured].border-l-4",
  ".site-contact-form input.input",
  ".site-contact-form textarea.textarea",
  ".site-form select.select",
  ".site-hero input.input",
  ".modal-box",
] as const;

/**
 * Every text on a solid background inside its section, as the browser draws it: the nearest such
 * background is its box, and a fade between the two counts. What a visitor types is read on its
 * field, and what the script writes (a lightbox's caption) where it will be. Returns those under
 * AA's contrast for text, and the known boxes none was read in.
 */
async function readBoxes(page: Page) {
  const { texts, missing } = await page.evaluate(
    (known) => {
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
      const found = new Set<string>();
      const drawn: { text: Srgb; ground: Srgb; where: string }[] = [];
      const check = (element: Element, section: Element, words: string) => {
        let fade = 1;
        let box: Element | null = element;
        while (box !== null && box !== section) {
          const style = getComputedStyle(box);
          const ground = pixel(style.backgroundColor);
          if (ground[3] === 255) {
            const text = pixel(getComputedStyle(element).color);
            for (const selector of known) if (box.closest(selector) !== null) found.add(selector);
            drawn.push({
              text: over(text, ground, ((text[3] ?? 0) / 255) * fade),
              ground: over(ground, ground),
              where: `"${words.slice(0, 40)}" in ${box.localName}.${box.className}${section.hasAttribute("data-theme") ? ", Reversed" : ""}`,
            });
            return;
          }
          fade *= Number(style.opacity);
          box = box.parentElement;
        }
      };
      for (const section of document.querySelectorAll("main > section")) {
        const texts = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
        for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
          const words = node.textContent?.trim() ?? "";
          const parent = node.parentElement;
          if (words === "" || parent === null) continue;
          if (parent.closest("script, style, noscript, template, option, [hidden]") !== null)
            continue;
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
      }
      return { texts: drawn, missing: known.filter((selector) => !found.has(selector)) };
    },
    [...KNOWN_BOXES],
  );
  const failures = texts
    .map(({ text, ground, where }) => ({ contrast: srgbContrast(text, ground), where }))
    .filter(({ contrast }) => contrast < AA_TEXT)
    .map(({ contrast, where }) => `${contrast.toFixed(2)}: ${where}`);
  return { failures: [...new Set(failures)], missing };
}

for (const site of [BOX_TEXT_SITE, ...BOX_TEXT_THEMED_SITES]) {
  test(`keeps the text in every box readable over a picture, in ${basename(site.dir)} (#2965)`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "export-chromium" && site !== BOX_TEXT_SITE,
      "Chromium reads every theme; the others, one",
    );
    await openSite(page, site, "index.html");

    const boxes = await readBoxes(page);

    expect(boxes.missing).toEqual([]);
    expect(boxes.failures).toEqual([]);
  });
}

test("keeps a Text colour chosen for a phone in the boxes there, and the page's elsewhere (#2965)", async ({
  page,
}) => {
  await openSite(page, BOX_TEXT_SITE, "index.html");
  const item = pageSection(page, PHONE_ONLY).locator(".site-accordion-item").first();
  /** The item's text colour, and the page's own and main ones beside it. */
  const colours = () =>
    item.evaluate((element) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-primary)";
      element.append(probe);
      const primary = getComputedStyle(probe).color;
      probe.remove();
      return {
        text: getComputedStyle(element).color,
        page: getComputedStyle(document.body).color,
        primary,
      };
    });

  await page.setViewportSize({ width: 390, height: 800 });
  const phone = await colours();
  expect(phone.text).toBe(phone.primary);
  expect(phone.text).not.toBe(phone.page);

  await page.setViewportSize({ width: 1280, height: 800 });
  const desktop = await colours();
  expect(desktop.text).toBe(desktop.page);
});
