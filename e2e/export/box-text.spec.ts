import { basename } from "node:path";
import {
  BOX_TEXT_SITE,
  BOX_TEXT_THEMED_SITES,
  GROUND_SITES,
  HOVERED,
  PHONE_ONLY,
  STYLED,
} from "./sites/box-text.js";
import { expect, openSite, pageSection, test } from "./test.js";
import { readTexts } from "./text-reader.js";

// Text in a box over a picture with a Neutral overlay (#2965): every section and element, with each
// of its choices, in the page's colours and Reversed. The section's text is Neutral's text colour,
// for the overlay; a card, a question or a form's field is one of the page's surfaces, on which
// that colour can't be read. And text on a Background someone chose, for a section or an element,
// which takes the colour the theme pairs with it, or one that reads on it (#2974), its boxes the
// page's again.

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

for (const site of [BOX_TEXT_SITE, ...BOX_TEXT_THEMED_SITES]) {
  test(`keeps every text readable over a picture, in a box or not, in ${basename(site.dir)} (#2965)`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "export-chromium" && site !== BOX_TEXT_SITE,
      "Chromium reads every theme; the others, one",
    );
    await openSite(page, site, "index.html");

    const texts = await readTexts(page, KNOWN_BOXES);

    expect(texts.missing).toEqual([]);
    expect(texts.failures).toEqual([]);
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

for (const site of GROUND_SITES) {
  for (const path of site.pages) {
    test(`keeps every text readable on a chosen Background, in ${basename(site.dir)}/${path} (#2974)`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== "export-chromium" && site !== GROUND_SITES[0],
        "Chromium reads every theme; the others, one",
      );
      await openSite(page, site, path);
      // A Carousel's arrows are there to be read, once its script has shown them.
      await expect(page.locator("[data-wf-carousel-next]:visible").first()).toBeAttached();

      const texts = await readTexts(page);

      expect(texts.read).toBeGreaterThan(200);
      expect(texts.failures).toEqual([]);
    });
  }
}

test("keeps the text readable on a colour chosen for when it's hovered, and in the boxes on it (#2974)", async ({
  page,
}) => {
  await openSite(page, GROUND_SITES[0], "hovered.html");
  for (const title of HOVERED) {
    const section = pageSection(page, title);
    const background = () =>
      section.evaluate((each) => {
        const { backgroundColor, backgroundImage } = getComputedStyle(each);
        return `${backgroundColor} ${backgroundImage}`;
      });
    const before = await background();
    await section.locator("h2").first().hover();
    await expect.poll(background, { message: title }).not.toBe(before);
    await section.evaluate((each) =>
      Promise.all(each.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
    const texts = await readTexts(page);
    expect(texts.read, title).toBeGreaterThan(10);
    expect(texts.failures, title).toEqual([]);
  }
});

test("wins over the site's own stylesheet on a chosen Background, !important or not (#2974)", async ({
  page,
}) => {
  await openSite(page, GROUND_SITES[0], "styled.html");
  for (const name of [STYLED.plain, STYLED.marked]) {
    const colours = await page.locator(`main > section.${name}`).evaluate((section) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-primary-content)";
      section.append(probe);
      const paired = getComputedStyle(probe).color;
      probe.remove();
      return { paired, text: getComputedStyle(section).color };
    });
    expect(colours.text, name).toBe(colours.paired);
    expect(colours.text, name).not.toBe(STYLED.color);
  }
  // The site's own stylesheet is there: it colours what has no Background.
  await expect(page.locator(`main > section.${STYLED.free}`)).toHaveCSS("color", STYLED.color);
});
