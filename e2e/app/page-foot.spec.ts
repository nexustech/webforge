import type { Page } from "@playwright/test";
import { componentSelector } from "@webforge/engine/puck-dom";
import { chooseZoom, settledFit, showDevice } from "./canvas-click.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expect, type SiteFile, test } from "./test.js";

// A page shorter than the window on the canvas (#2809), as the export lays it out: its Footer at
// the window's foot, a coloured last section on top of it, and the space above that section. The
// canvas's frame grows with its page, so a height that followed the frame's would keep growing.

/** A page of `content` between a Header and a Footer. */
const shortPage = (content: Readonly<Record<string, unknown>>[]): SiteFile => ({
  name: "Short",
  build: (site) => {
    site.layout.header = [{ type: "Header", props: { id: "header", siteName: "Short" } }];
    site.layout.footer = [{ type: "Footer", props: { id: "footer", text: "The foot" } }];
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = content.map(({ type, ...props }) => ({
      type: String(type),
      props: { ...props, id: String(props.id) },
    }));
  },
});

// Little room inside, so the page is shorter than the window on Tablet and Mobile too, with the place
// to add columns over the Footer's text on the canvas (#2983).
const padding = { top: 8, bottom: 8 };
const story = {
  type: "TextSection",
  id: "story",
  title: "Our story",
  text: "<p>Hello.</p>",
  padding,
};
const band = {
  type: "CallToAction",
  id: "band",
  colors: "inverse",
  title: "Like what you see?",
  text: "Say hello.",
  buttonLabel: "",
  padding,
};

type Box = { readonly top: number; readonly bottom: number };

/** Where each of the page's sections and its Footer is, the window's height and the page's. */
const read = (page: Page, ids: readonly string[]) =>
  editor(page)
    .canvas.locator("body")
    .evaluate(
      (body, selectors) => {
        const doc = body.ownerDocument;
        const boxes = selectors.map((selector): Box => {
          const box = doc.querySelector(`${selector} > *`)?.getBoundingClientRect();
          return { top: box?.top ?? Number.NaN, bottom: box?.bottom ?? Number.NaN };
        });
        return {
          boxes,
          window: Number.parseFloat(
            getComputedStyle(doc.documentElement).getPropertyValue("--wf-viewport-h"),
          ),
          page: doc.documentElement.scrollHeight,
        };
      },
      ids.map((id) => componentSelector(id)),
    );

/** How far the band is from the Footer, and the Footer from the window's foot; and the page's height. */
async function foot(page: Page) {
  const { boxes, window, page: height } = await read(page, ["story", "band", "footer"]);
  const [above, last, footer] = boxes;
  if (above === undefined || last === undefined || footer === undefined) throw new Error("no box");
  return {
    space: last.top - above.bottom,
    strip: Math.round(footer.top - last.bottom),
    below: Math.round(window - footer.bottom),
    window,
    height,
  };
}

/** Waits for the band and the Footer at the window's foot, then checks the page's height holds. */
async function expectAtFoot(page: Page, what: string, extra = 0) {
  await expect
    .poll(async () => {
      const { strip, below, space, window, height } = await foot(page);
      // The canvas's frame follows its page a moment after the window's height does.
      const steady = Math.abs(height - window - extra) < 2;
      return { strip, below, space: space > 20, steady };
    }, what)
    .toEqual({ strip: 0, below: 0, space: true, steady: true });
  const before = await foot(page);
  // Longer than the canvas takes to follow its page: one that fed itself would have grown.
  await editor(page)
    .canvas.locator("body")
    .evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
  expect(await foot(page), `${what}, a moment later`).toEqual(before);
  return before;
}

test.describe("a short page that ends in a coloured section", () => {
  test.use({ siteFile: shortPage([story, band]) });

  test("has it on the Footer at the window's foot, steady at each size, zoom and view", async ({
    app,
    page,
  }) => {
    const { canvas, toolbar } = editor(page);
    await expect(canvas.locator(".site-cta")).toBeVisible();
    // Settled first: the canvas fits its page again a moment after the window has its size.
    const resize = async (width: number, height: number) => {
      await sizeWindow(app, page, { width, height });
      await settledFit(page);
    };
    await resize(1366, 768);
    await expectAtFoot(page, "1366 × 768");

    // Shorter, then as it was: the page follows the window down as well as up.
    await resize(1366, 700);
    const short = await expectAtFoot(page, "1366 × 700");
    await resize(1366, 768);
    await expect.poll(async () => (await foot(page)).window).toBeGreaterThan(short.window);
    await expectAtFoot(page, "1366 × 768 again");

    for (const scale of ["50%", "75%"] as const) {
      await chooseZoom(page, scale);
      await expectAtFoot(page, scale);
    }
    await chooseZoom(page, "fit");
    for (const device of ["Tablet", "Mobile", "Desktop"] as const) {
      await showDevice(page, device);
      await expectAtFoot(page, device);
    }

    // Its room is below the window's height, so nothing on the page moves.
    await toolbar.getByRole("button", { name: "View" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Extra Space at the Bottom" }).click();
    await page.keyboard.press("Escape");
    await expectAtFoot(page, "Extra Space at the Bottom", 320);
  });
});

test.describe("a short page of only coloured sections", () => {
  test.use({ siteFile: shortPage([band]) });

  test("grows the last one down to the Footer, its content in the middle", async ({ page }) => {
    const { canvas } = editor(page);
    const middle = () =>
      canvas.locator(".site-cta").evaluate((section) => {
        const box = section.getBoundingClientRect();
        const inner = section.querySelector(":scope > div")?.getBoundingClientRect();
        if (inner === undefined) return Number.NaN;
        return Math.round(Math.abs(box.top + box.bottom - inner.top - inner.bottom) / 2);
      });
    await expect
      .poll(async () => {
        const { boxes, window } = await read(page, ["header", "band", "footer"]);
        const [header, last, footer] = boxes;
        if (header === undefined || last === undefined || footer === undefined) return undefined;
        return {
          above: Math.round(last.top - header.bottom),
          strip: Math.round(footer.top - last.bottom),
          below: Math.round(window - footer.bottom),
          middle: await middle(),
        };
      })
      .toEqual({ above: 0, strip: 0, below: 0, middle: 0 });
  });
});
