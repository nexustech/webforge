import { expect, type Locator, type Page, test } from "@playwright/test";
import { cutText } from "./cut-text.js";
import { sizeWindow } from "./fits.js";
import { launchDesktopApp, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";

// Long names in the smallest window and at 125% text (#1731, #1769; UI rules §8.4, §8.5): a site
// and a page of 60 characters can be read whole in each place that shows them. Pages and Menu wrap
// them; the command box, the breadcrumb and the page picker cut them, and show them whole in a
// tooltip, on pointing and on the keyboard's focus.

/** As `LONG_NAMES` in the renderer's fixtures, which the suite can't import. */
const SITE = "Hightown Plumbing, Heating, and Bathroom Renovations Limited";
const PAGE = "Boiler Servicing, Repairs and Emergency Callouts Across Town";

const ROUNDS = [
  { name: "960 × 600", width: 960, height: 600, zoom: 1 },
  { name: "1366 × 768 at 125%", width: 1366, height: 768, zoom: 1.25 },
] as const;

let app: WebforgeApp;
let page: Page;

test.beforeAll(async () => {
  app = await launchDesktopApp();
  page = await app.firstWindow();
  // The site's name, in Site Settings.
  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("textbox", { name: "Site name" }).fill(SITE);
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings).toHaveCount(0);
  // The page's, from its menu in Pages, the Site tab of the right column.
  await page
    .getByRole("region", { name: "Right panels" })
    .getByRole("tab", { name: "Site" })
    .click();
  await pages().getByRole("button", { name: "Actions for My site" }).click();
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  await page.keyboard.type(PAGE);
  await page.keyboard.press("Enter");
  await expect(pages().getByRole("button", { name: new RegExp(`^${PAGE}`) })).toBeVisible();
});

test.afterAll(async () => {
  await app.close();
});

const pages = () => page.getByRole("list", { name: "Pages" });

/** The tooltip `target` shows on pointing at it, and then on the keyboard's focus. */
async function tooltipOf(target: Locator): Promise<{ pointing: string; focus: string }> {
  const tooltip = page.getByRole("tooltip");
  await target.hover();
  await expect(tooltip).toBeVisible();
  const pointing = (await tooltip.textContent()) ?? "";
  await page.mouse.move(0, 0);
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  // The keyboard's focus: Tab from the control before it, so it's `:focus-visible`.
  await target.evaluate((element) => {
    const all = [...document.querySelectorAll<HTMLElement>("button, select, [tabindex='0']")];
    all[all.indexOf(element as HTMLElement) - 1]?.focus();
  });
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
  await expect(tooltip).toBeVisible();
  const focus = (await tooltip.textContent()) ?? "";
  await page.keyboard.press("Escape");
  return { pointing, focus };
}

for (const round of ROUNDS) {
  test(`shows a long site's and page's names whole, at ${round.name}`, async () => {
    await sizeWindow(app, page, round);

    // Pages and Menu wrap them: no word cut, none wider than its row.
    for (const list of [pages(), page.getByRole("list", { name: "Menu items" })]) {
      const { checked, cut } = await cutText(list, "button > span:not(.sr-only)");
      expect(checked, "names measured").toBeGreaterThan(0);
      expect(cut).toEqual([]);
    }
    await expect(pages().getByText(PAGE, { exact: true })).toBeVisible();

    // The command box cuts the site's name: whole in its tooltip.
    const box = page.getByRole("banner").getByRole("button", { name: new RegExp(SITE) });
    expect(await tooltipOf(box)).toEqual({ pointing: SITE, focus: SITE });

    // The breadcrumb's page step, cut at 12 rem: whole in its tooltip.
    const step = page
      .getByRole("navigation", { name: "Where the selection is" })
      .getByRole("button", { name: PAGE });
    expect(await tooltipOf(step)).toEqual({ pointing: PAGE, focus: PAGE });

    // The page picker: 20 characters whole at least, the rest in its tooltip (#1769). Its text
    // has no box of its own for `cutText`, so its inner width is measured against 20 of its
    // average characters.
    const picker = page.getByRole("combobox", { name: "Page shown" });
    const room = await picker.evaluate((select) => {
      const context = document.createElement("canvas").getContext("2d");
      if (context === null) return { inner: 0, twenty: 1 };
      context.font = getComputedStyle(select).font;
      const style = getComputedStyle(select);
      const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
      return { inner: select.clientWidth - padding, twenty: context.measureText("0").width * 20 };
    });
    expect(room.inner, "the picker's room for its title").toBeGreaterThanOrEqual(room.twenty);
    expect(await tooltipOf(picker)).toEqual({ pointing: PAGE, focus: PAGE });
  });
}
