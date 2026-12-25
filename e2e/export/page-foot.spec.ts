import type { Page } from "@playwright/test";
import { PAGE_FOOT_SITE } from "./sites/page-foot.js";
import { expect, openSite, test } from "./test.js";

// A page shorter than the window, on an exported site opened from disk (#2809): the Footer is at
// the window's foot, a coloured last section sits on it, and the space is above that section, in
// the page's own colour. A page taller than the window is as it falls.

/** Each section of the page and its Footer, top and height, with the window's and page's height. */
async function placed(page: Page, folder: string) {
  await openSite(page, PAGE_FOOT_SITE, `${folder}/index.html`);
  return page.evaluate(() => {
    const box = (element: Element) => {
      const { top, width, height } = element.getBoundingClientRect();
      return { top: top + scrollY, width, height, bottom: top + scrollY + height };
    };
    const footer = document.querySelector("footer.site-footer");
    const title = document.querySelector("#main > section:last-child :is(h1, h2)");
    return {
      sections: [...document.querySelectorAll("#main > section")].map(box),
      headings: [...document.querySelectorAll("#main h2, #main h1")].map(box),
      footer: footer === null ? undefined : box(footer),
      title: title === null ? undefined : box(title),
      window: innerHeight,
      page: document.documentElement.scrollHeight,
    };
  });
}

type Placed = Awaited<ReturnType<typeof placed>>;
const last = ({ sections }: Placed) => {
  const found = sections.at(-1);
  if (found === undefined) throw new Error("No sections");
  return found;
};
/** The gap between the last section and the Footer, or the window's foot without one. */
const strip = (now: Placed) => Math.round((now.footer?.top ?? now.window) - last(now).bottom);

for (const [width, height] of [
  [2560, 1440],
  [1920, 1080],
  [390, 1200],
] as const) {
  test.describe(`${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test("puts the space above the coloured section, which keeps its height", async ({ page }) => {
      const tall = await placed(page, "band-tall");
      expect(tall.page).toBeGreaterThan(height);
      for (const folder of ["band", "no-footer", "none", "zero-px"]) {
        const now = await placed(page, folder);
        expect.soft(strip(now), folder).toBe(0);
        expect.soft(now.page, folder).toBe(height);
        expect.soft(last(now).height, folder).toBeCloseTo(last(tall).height, 0);
        expect
          .soft(last(now).top - (now.sections[0]?.bottom ?? 0), `${folder}: the space`)
          .toBeGreaterThan(20);
      }
    });

    test("leaves a page taller than the window as it falls", async ({ page }) => {
      const { sections, footer } = await placed(page, "band-tall");
      for (const [at, section] of sections.entries()) {
        const next = sections[at + 1] ?? footer;
        expect.soft(next?.top, `after section ${at + 1}`).toBeCloseTo(section.bottom, 0);
      }
    });

    test("grows the last section of a page of only coloured ones, its content in the middle", async ({
      page,
    }) => {
      const now = await placed(page, "only-band");
      expect(strip(now)).toBe(0);
      const { top, bottom, height: grown } = last(now);
      const natural = last(await placed(page, "band")).height;
      expect(grown).toBeGreaterThan(natural + 20);
      // As much more above the title as below its text.
      const title = (now.title?.top ?? 0) - top;
      const within = await placed(page, "band");
      const usual = (within.title?.top ?? 0) - last(within).top;
      expect(title - usual).toBeCloseTo((bottom - top - natural) / 2, 0);
    });

    test("leaves a last section in the page's own colour at the top", async ({ page }) => {
      const now = await placed(page, "plain");
      expect(last(now).top).toBeCloseTo(now.sections[0]?.bottom ?? 0, 0);
      expect(now.footer?.bottom).toBeCloseTo(height, 0);
    });

    test("keeps two sections' merged space outside", async ({ page }) => {
      const { sections } = await placed(page, "margins");
      const [first, second] = sections;
      // Large: 16 of Tailwind's units, once, not twice.
      expect((second?.top ?? 0) - (first?.bottom ?? 0)).toBeCloseTo(64, 0);
    });

    test("keeps sections as wide as the site's own code and classes make them", async ({
      page,
    }) => {
      const code = await placed(page, "code");
      expect(code.sections).toHaveLength(3);
      for (const section of code.sections)
        expect(section.width).toBeCloseTo(Math.min(960, width), 0);
      const { sections } = await placed(page, "classes");
      expect(sections[0]?.width).toBeCloseTo(Math.min(896, width), 0);
      // `mt-8`, and no more.
      expect(last({ ...code, sections }).top - (sections[0]?.bottom ?? 0)).toBeCloseTo(32, 0);
    });

    test("keeps margins merged through sections with no space inside", async ({ page }) => {
      const [above, below] = (await placed(page, "through")).headings;
      expect((below?.top ?? 0) - (above?.bottom ?? 0)).toBeCloseTo(64, 0);
    });
  });
}
