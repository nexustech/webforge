import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { COMPONENT, EXAMPLE_ATTRIBUTE } from "@webforge/engine/puck-dom";
import type { Oklch } from "@webforge/model";
import { brandedTheme, brandFromImage, themePreset } from "@webforge/themes";
import { OPEN_WAIT } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import {
  APP_START_TIMEOUT_MS,
  launchDesktopApp,
  removeWhenFree,
  type WebforgeApp,
  waitForCanvas,
} from "./launch.js";
import { type RendererWindow, stubFileDialogs } from "./sites.js";

// The quick start (QS-1…QS-4, 3.11b): from the start screen's Start a site, through its four steps,
// into the editor on a site that is already the person's.

let dir: string;
let app: WebforgeApp | undefined;

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "webforge-quick-start-"));
});

test.afterEach(async () => {
  await app?.close();
  app = undefined;
  void removeWhenFree(dir);
});

test("starts a site from the quick start's answers: the business, a look, pages, colours and details", async () => {
  app = await launchDesktopApp({ userDataDir: join(dir, "user-data"), site: false });
  const page = await app.firstWindow();
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(dir, "Rosa's Bakery.wforge"));

  // The welcome's card, its name the start of what it says (#1167: the actions show once).
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });

  // Your business.
  await quickStart.getByRole("radio", { name: "Food and drink" }).click();
  // Empty, not filled in with a name to delete; an empty one makes "My site" (#1167), as its
  // hint says: no placeholder, which would read as a name typed in (#1453).
  const name = quickStart.getByRole("textbox", { name: "Business or site name" });
  await expect(name).toHaveValue("");
  await expect(name).not.toHaveAttribute("placeholder");
  await expect(name).toHaveAccessibleDescription(
    "Leave it empty to call it “My site”. You can rename it any time.",
  );
  await name.fill("Rosa's Bakery");
  await quickStart.getByRole("textbox", { name: "What you do" }).fill("Bread and cakes");
  await quickStart.getByRole("button", { name: "Next" }).click();

  // A look: the type's template, in its theme.
  await expect(quickStart.getByRole("radio", { name: /^Café \/ Restaurant/ })).toBeChecked();
  await expect(quickStart.getByRole("radio", { name: "Bistro", exact: true })).toBeChecked();
  await quickStart.getByRole("button", { name: "Next" }).click();

  // Pages: one of the template's left out, one suggested page added.
  await quickStart.getByRole("checkbox", { name: "About us" }).uncheck();
  await quickStart.getByRole("checkbox", { name: "Private hire" }).check();
  await quickStart.getByRole("button", { name: "Next" }).click();

  // Colours and details.
  // Another curated theme's brand colours, fitted to Bistro's surfaces.
  // Its label: the radio itself is visually hidden.
  await quickStart.getByText("Workshop", { exact: true }).click();
  await expect(quickStart.getByRole("radio", { name: "Workshop" })).toBeChecked();
  await quickStart.getByRole("textbox", { name: "Phone" }).fill("+44 113 496 0000");
  await quickStart.getByRole("textbox", { name: "Web address" }).fill("https://rosas.example");
  await quickStart.getByRole("button", { name: "Create site" }).click();

  // The editor, on the café's home page, as the person's own.
  await expect(
    page.frameLocator(".editor__canvas iframe").locator("h1", {
      hasText: "Good coffee and proper breakfasts",
    }),
  ).toBeVisible({ timeout: OPEN_WAIT });
  // What they do, in the Hero, not the sample café's line (#1167).
  const hero = page.frameLocator(".editor__canvas iframe");
  await expect(hero.getByText("Bread and cakes", { exact: true })).toBeVisible();
  await expect(hero.getByText(/A small café by the river/)).toHaveCount(0);
  const { site } = (await page.evaluate(() =>
    (window as unknown as RendererWindow).webforge.project.readSite(),
  )) as {
    site: {
      settings: {
        general: { name: string; description?: string; businessType?: string };
        address: { url?: string };
        contact: { phone?: string };
      };
      theme: { preset: string; colors: Record<string, Oklch> };
      pages: Record<string, { title: string }>;
    };
  };
  expect(site.settings.general).toMatchObject({
    name: "Rosa's Bakery",
    description: "Bread and cakes",
  });
  expect(site.settings.contact.phone).toBe("+44 113 496 0000");
  expect(site.settings.address.url).toBe("https://rosas.example");
  // The business type, for search engines (SEO-9).
  expect(site.settings.general.businessType).toBe("food");
  expect(site.theme.preset).toBe("bistro");
  // Workshop's brand colours fitted to Bistro's surfaces, as the palette's swatches showed them:
  // its Brand, Accent and Second accent, as an image of those three would give them.
  const bistro = themePreset("bistro");
  const workshop = themePreset("workshop");
  if (bistro === undefined || workshop === undefined) throw new Error("no preset");
  const roles = ["primary", "secondary", "accent"] as const;
  // Shares 3, 2, 1: the quick start weights a palette's Brand, Accent and Second accent that way
  // (`brandFor` in quick-start.ts), so a change there shows here as a weighting, not a theme bug.
  const proposal = brandFromImage(
    roles.map((role, index) => ({ color: workshop.colors[role], share: 3 - index })),
    bistro,
  );
  if (proposal === undefined) throw new Error("no palette");
  const expected = brandedTheme(bistro, proposal);
  for (const role of [...roles, "primary-content"] as const) {
    expect(site.theme.colors[role], role).toEqual(expected.colors[role]);
  }
  expect(site.theme.colors.primary).not.toEqual(bistro.colors.primary);
  // The name on the canvas, and the phone where the café writes it out: Visit us's contact
  // details. The café's own, not its sample business's.
  const canvas = page.frameLocator(".editor__canvas iframe");
  // The first shown: the phone menu keeps a copy of the name, hidden on a wide screen.
  const shown = async (text: string) => {
    const first = canvas.getByText(text).filter({ visible: true }).first();
    await first.scrollIntoViewIfNeeded();
    await expect(first, text).toBeVisible();
  };
  await shown("Rosa's Bakery");
  await page
    .getByRole("region", { name: "Right panels" })
    .getByRole("tab", { name: "Site", exact: true })
    .click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: /^Visit us/ })
    .click();
  await shown("+44 113 496 0000");
  await expect(canvas.getByText("The Copper Kettle")).toHaveCount(0);
  const titles = Object.values(site.pages).map((each) => each.title);
  expect(titles).toContain("Private hire");
  expect(titles).not.toContain("About us");
  expect(titles).toContain("Visit us");
});

test("starts a one-page site: every page a section of the home page, the menu scrolling to each (GA10, 5.9)", async () => {
  app = await launchDesktopApp({ userDataDir: join(dir, "user-data"), site: false });
  const page = await app.firstWindow();
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(dir, "Brightside.wforge"));

  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Trades" }).click();
  await quickStart.getByRole("textbox", { name: "Business or site name" }).fill("Brightside");
  await quickStart.getByRole("button", { name: "Next" }).click();
  await quickStart.getByRole("button", { name: "Next" }).click();

  // Pages: one page, of every page the template has.
  await expect(quickStart.getByRole("radio", { name: /^Separate pages/ })).toBeChecked();
  await quickStart.getByText("One page", { exact: true }).click();
  await expect(quickStart.getByRole("radio", { name: /^One page/ })).toBeChecked();
  await quickStart.getByRole("button", { name: "Create site" }).click();

  const canvas = page.frameLocator(".editor__canvas iframe");
  await expect(canvas.locator("h1").first()).toBeVisible({ timeout: OPEN_WAIT });
  const { site } = (await page.evaluate(() =>
    (window as unknown as RendererWindow).webforge.project.readSite(),
  )) as {
    site: {
      homePageId: string;
      pageOrder: string[];
      menu: {
        follows: string;
        items: { kind: string; label?: string; link?: { pageId: string; anchor?: string } }[];
      };
      layout: { header: { type: string; props: { sticky?: boolean } }[] };
    };
  };
  // The home page and "Page not found"; a section link for each of the template's other pages.
  expect(site.pageOrder).toHaveLength(2);
  expect(site.menu.follows).toBe("custom");
  const sections = site.menu.items.filter((item) => item.kind === "section");
  expect(sections.map((item) => item.label)).toEqual([
    "Services",
    "Our work",
    "About us",
    "Contact",
  ]);
  for (const item of sections) expect(item.link?.pageId).toBe(site.homePageId);
  expect(site.layout.header[0]?.props.sticky).toBe(true);
  // The Contact page's section, now on the home page, where the menu's link goes.
  const contact = canvas.locator(`#${sections.at(-1)?.link?.anchor}`);
  await contact.scrollIntoViewIfNeeded();
  await expect(contact).toBeVisible();
  await expect(contact.getByText("Get a free quote")).toBeVisible();
});

test("marks a template's sample reviews as examples: outlined, opened from their chip, and confirmed (#1228)", async () => {
  app = await launchDesktopApp({ userDataDir: join(dir, "user-data"), site: false });
  const page = await app.firstWindow();
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(dir, "Rosa's Cafe.wforge"));
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Food and drink" }).click();
  await quickStart.getByRole("textbox", { name: "Business or site name" }).fill("Rosa's Cafe");
  const create = quickStart.getByRole("button", { name: "Create site" });
  // Through the steps as they come, nothing else given.
  while (!(await create.isVisible())) {
    await quickStart.getByRole("button", { name: "Next" }).click();
  }
  await create.click();
  await waitForCanvas(page);

  // The café's sample reviews, outlined on the canvas as examples.
  const canvas = page.frameLocator(".editor__canvas iframe");
  // A Testimonial is drawn by a view of its own: Puck's wrapper is outlined, by its hidden marker.
  const review = canvas.locator(`${COMPONENT}:has(> [${EXAMPLE_ATTRIBUTE}])`).first();
  await expect(review).toBeAttached({ timeout: OPEN_WAIT });
  // The notice that says it worked waits while the tour is offered (#1740).
  const ready = page.getByText("Your site is ready");
  await expect(ready).toHaveCount(0);
  // The tour a new site offers, declined: its card sits over the canvas.
  await page.getByRole("button", { name: "Not Now" }).click();
  // Then it says where the site is saved, and what to do next.
  await expect(ready).toBeVisible();
  await expect(
    page.getByText(
      /^Saved as “Rosa's Cafe\.wforge” in .+\. When it's ready to go online, choose Publish\.$/,
    ),
  ).toBeVisible();
  await review.scrollIntoViewIfNeeded();
  await clickOnCanvas(review);
  // Its bar's Example chip opens the text for editing.
  await canvas.getByRole("button", { name: "Example", exact: true }).click();
  // Its first text, focused for typing: plain text is editable as `plaintext-only`.
  const typing = canvas.locator("[contenteditable]:focus");
  await expect(typing).toHaveCount(1);
  await expect(typing).not.toHaveAttribute("contenteditable", "false");
  await page.keyboard.press("Escape");

  // Site Check lists each review once, and This Is Correct takes one off the list.
  await page.getByRole("button", { name: "Show or Hide Bottom Panel" }).click();
  const examples = page
    .getByRole("region", { name: "Bottom panel" })
    .locator('[data-rule="sampleDetails"]');
  const confirm = examples.getByRole("button", { name: /^This is correct: / });
  await expect(confirm.first()).toBeVisible();
  const before = await confirm.count();
  await confirm.first().click();
  await expect(confirm).toHaveCount(before - 1);
});
