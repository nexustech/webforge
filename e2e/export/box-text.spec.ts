import { basename } from "node:path";
import { readEdges } from "./edge-reader.js";
import {
  BOX_TEXT_SITE,
  BOX_TEXT_THEMED_SITES,
  GROUND_SITES,
  HOVERED,
  MARKS_HOVERED,
  MARKS_SITES,
  MARKS_THEMED_SITES,
  PHONE_ONLY,
  STYLED,
} from "./sites/box-text.js";
import { colourOf, expect, openSite, pageSection, test } from "./test.js";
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

test("reads a picture's Neutral from its section, and stops at one that isn't a plain colour (#3175)", async ({
  page,
}) => {
  const read = async (neutral: string) => {
    await page.setContent(
      `<main><section class="isolate" style="--color-neutral: ${neutral}"><p>Words</p></section></main>`,
    );
    return readTexts(page);
  };
  expect((await read("rgb(0 0 255)")).drawn).toMatchObject([
    { words: "Words", ground: { r: 0, g: 0, b: 1 } },
  ]);
  await expect(read("currentcolor")).rejects.toThrow('Not a colour: "currentcolor"');
  await expect(read("nonsense")).rejects.toThrow('Not a colour: "nonsense"');
});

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

/** What's in the main colour on paper: a mark, or an outlined button and its line. */
const BRAND_MARKS = [
  { selector: "main > section .site-list-item svg", part: "", property: "color" },
  { selector: "main > section .site-icon svg", part: "", property: "color" },
  { selector: "main > section .site-feature svg", part: "", property: "color" },
  { selector: "main > section .site-pricing-plan svg", part: "", property: "color" },
  { selector: "main > section .wf-ticks ul > li", part: "::before", property: "background-color" },
  { selector: "main > section .site-step", part: "::before", property: "background-color" },
  { selector: ".site-button .btn-outline", part: "", property: "color" },
  { selector: ".site-button .btn-outline", part: "", property: "border-top-color" },
] as const;

for (const site of [...MARKS_SITES, ...MARKS_THEMED_SITES]) {
  test.describe(`buttons and marks on a chosen Background, in ${basename(site.dir)} (#2979)`, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name !== "export-chromium" && MARKS_THEMED_SITES.includes(site),
        "Chromium reads every theme; the others, two",
      );
      await openSite(page, site, "index.html");
    });

    test("can be read", async ({ page }) => {
      const read = await readTexts(page);

      expect(read.read).toBeGreaterThan(300);
      expect(read.failures).toEqual([]);
    });

    test("can be read with the pointer on each button", async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name !== "export-chromium",
        "a minute or more a site: one browser",
      );
      test.slow();
      const buttons = page.locator("main > section .btn:visible");
      const count = await buttons.count();
      expect(count).toBeGreaterThan(100);
      const failures: string[] = [];
      for (let at = 0; at < count; at += 1) {
        const button = buttons.nth(at);
        await button.hover();
        const read = await readTexts(page, [], { within: ".btn:hover" });
        expect(read.read, `button ${at}`).toBeGreaterThan(0);
        failures.push(...read.failures);
      }
      expect(failures).toEqual([]);
    });

    test("can be read with the pointer on an Icon whose Background changes then (#3009)", async ({
      page,
    }) => {
      const icons = page.locator("main > section .site-icon svg[class*='hover:bg-']:visible");
      const count = await icons.count();
      expect(count).toBeGreaterThan(20);
      const failures: string[] = [];
      for (let at = 0; at < count; at += 1) {
        const icon = icons.nth(at);
        const before = await icon.evaluate((each) => getComputedStyle(each).backgroundColor);
        await icon.hover();
        const after = await icon.evaluate((each) => getComputedStyle(each).backgroundColor);
        expect(after, `icon ${at}`).not.toBe(before);
        const read = await readTexts(page, [], { within: "svg:hover" });
        expect(read.read, `icon ${at}`).toBeGreaterThan(0);
        failures.push(...read.failures);
      }
      expect(failures).toEqual([]);
    });

    test("can be read in a section whose Background changes when it's hovered", async ({
      page,
    }) => {
      for (const title of MARKS_HOVERED) {
        const section = page.locator("main > section").filter({
          has: page.getByRole("heading", { name: title, exact: true }),
        });
        const background = () => section.evaluate((each) => getComputedStyle(each).backgroundColor);
        const before = await background();
        await section.locator("h2").hover();
        expect(await background(), title).not.toBe(before);
        const read = await readTexts(page, [], { within: "section:hover" });
        expect(read.read, title).toBeGreaterThan(5);
        expect(read.failures, title).toEqual([]);
      }
    });

    test("are as they were on paper, which has no Background", async ({ page }) => {
      await page.emulateMedia({ media: "print" });
      const wrong = await page.evaluate((marks) => {
        const found: string[] = [];
        for (const { selector, part, property } of marks) {
          const each = [...document.querySelectorAll(selector)];
          if (each.length === 0) found.push(`none is ${selector}`);
          for (const mark of each) {
            const probe = document.createElement("i");
            probe.style.color = "var(--color-primary)";
            (mark.parentElement ?? mark).append(probe);
            const brand = getComputedStyle(probe).color;
            probe.remove();
            const drawn = getComputedStyle(mark, part || null).getPropertyValue(property);
            if (drawn !== brand) found.push(`${selector}: ${drawn}, not ${brand}`);
          }
        }
        return [...new Set(found)];
      }, BRAND_MARKS);
      expect(wrong).toEqual([]);
    });

    test("have an edge where a button's fill looks like the Background, and nowhere else (#3015)", async ({
      page,
    }) => {
      const read = await readEdges(page);
      expect(read.read).toBeGreaterThan(100);
      expect(read.lines.length).toBeGreaterThan(10);
      expect(read.failures).toEqual([]);

      await page.emulateMedia({ media: "print" });
      const paper = await readEdges(page, undefined, { paper: true });
      expect(paper).toMatchObject({ failures: [], lines: [] });

      // A border that the site's own stylesheet gives its buttons, which is in no layer, stays.
      await page.emulateMedia({ media: "screen" });
      const gold = "rgb(255, 215, 0)";
      await page.addStyleTag({
        content: `.btn { border-color: ${gold}; }`,
      });
      const borders = await page
        .locator("main .btn[class*='wf-edge']")
        .evaluateAll((all) => all.map((each) => getComputedStyle(each).borderTopColor));
      expect([...new Set(borders)]).toEqual([gold]);
    });

    test("have it as a section is hovered, and lose it after, with nothing moved (#3015)", async ({
      page,
    }) => {
      const atRest: string[][] = [];
      for (const title of MARKS_HOVERED) {
        const section = page.locator("main > section").filter({
          has: page.getByRole("heading", { name: title, exact: true }),
        });
        await section.evaluate((each) => each.setAttribute("data-read", ""));
        const read = () => readEdges(page, "[data-read]");
        const sizes = () =>
          section
            .locator(".btn")
            .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().width));
        const before = [await read(), await sizes()] as const;
        await section.locator("h2").hover();
        const during = [await read(), await sizes()] as const;
        await page.mouse.move(0, 0);
        const after = [await read(), await sizes()] as const;
        expect(before[0].failures, title).toEqual([]);
        expect(during[0].failures, title).toEqual([]);
        // Those like the colour it has then: `readEdges` has compared each with that.
        expect(during[0].lines, title).not.toEqual([]);
        atRest.push(before[0].lines.map(({ label }) => label));
        expect(after, title).toEqual(before);
        expect(during[1], title).toEqual(before[1]);

        // Something whose Background goes by a group round it isn't what's hovered.
        await section.evaluate((each) => {
          const classes = each.getAttribute("class") ?? "";
          each.setAttribute("class", classes.replace("hover:bg-", "md:group-hover:bg-"));
        });
        await section.locator("h2").hover();
        expect((await read()).lines, title).toEqual(before[0].lines);
        await page.mouse.move(0, 0);
        await section.evaluate((each) => each.removeAttribute("data-read"));
      }
      // The first has no Background until it's hovered, but for the Form's own in Brand, which its Send
      // button is lost on where the theme fills it. The second's may look like the one it has then, as
      // Atelier's Second accent looks like its Brand, and the same buttons have an edge on both.
      const send = page.locator("main form").getByRole("button", { name: "Send", exact: true });
      const isFilled = await send
        .last()
        .evaluate((each) => getComputedStyle(each).backgroundColor !== "rgba(0, 0, 0, 0)");
      expect(atRest[0]).toEqual(isFilled ? ["Send"] : []);
    });

    test("in the Header joined to the section, follow it until the page scrolls", async ({
      page,
    }) => {
      const button = page.locator("header.site-header .btn:visible").first();
      const header = page.locator("header.site-header");
      const section = await colourOf(header, "var(--color-primary-content)");
      const brand = await colourOf(header, "var(--color-primary)");
      const drawn = () =>
        button.evaluate((each) => {
          const { backgroundColor, color } = getComputedStyle(each);
          return { fill: backgroundColor, label: color };
        });
      const atTop = await drawn();
      const isFilled = atTop.fill !== "rgba(0, 0, 0, 0)";
      // An outlined one's label is the section's colour; a filled one's is what's read on Brand.
      expect(atTop).toEqual({ fill: isFilled ? brand : "rgba(0, 0, 0, 0)", label: section });
      await page.mouse.wheel(0, 600);
      await expect(header).toHaveAttribute("data-scrolled", "");
      expect(await drawn()).toEqual({ fill: atTop.fill, label: isFilled ? section : brand });
    });
  });
}
