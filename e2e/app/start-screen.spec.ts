import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { coloursOf, type Point } from "../screen-colour.js";
import { expectWorkWithin, measureWork, OPEN_WAIT, openBudget, UNTIL_SAVED } from "./budget.js";
import { canvasAxe } from "./canvas-axe.js";
import { placeCaret } from "./caret.js";
import { cutText } from "./cut-text.js";
import { editor } from "./editor.js";
import { sizeWindow, titleBarFaults, titleBarLayout } from "./fits.js";
import { expectGone } from "./gone.js";
import { APP_START_TIMEOUT_MS, userDataOf, waitForCanvas } from "./launch.js";
import { chooseFromMenu, chooseFromSubmenu, openTitleBarMenu, submenuItems } from "./menus.js";
import { answerQuestion } from "./questions.js";
import { saveStatus } from "./save-status.js";
import { closeSite, closeWindow, type RendererWindow, stubFileDialogs } from "./sites.js";
import { createFromTemplate, TEMPLATES } from "./templates.js";
import { expect, test, writeSite } from "./test.js";

// The start screen (F-SITE-1, F-SITE-2): new → edit → quit → reopen from the Recent list.

// The Blank template's home page (2.15c).
const STARTER_HEADING = "Welcome";

// Each test's app starts without a site, on the start screen; a restart keeps its user data
// (test.ts' relaunch), so its Recent list.
test.use({ launch: { site: false } });

const canvas = (page: Page) => editor(page).canvas;

/**
 * The templates whose home pages take longest to picture (#2129): Shop's, the largest page of the
 * largest site, and Salon's, with the largest image any template's home page has (230 KB).
 */
const SLOWEST_PICTURES = [TEMPLATES[5], TEMPLATES[1]] as const;

/** `page`, the window of an app started without a site, once it shows the start screen. */
async function startScreen(page: Page): Promise<Page> {
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  return page;
}

test("opens Settings on the start screen, and File › Close Site goes back to it, saved (#1016)", async ({
  app,
  page: start,
  folder,
}) => {
  const page = await startScreen(start);
  // Its keys: Settings… is in File here, and in the app's menu on a Mac.
  await page.keyboard.press("ControlOrMeta+Comma");
  const settings = page.getByRole("dialog", { name: "Settings" });
  // AI apps too, to connect an app before any site exists (#1244).
  await expect(settings.getByRole("tab")).toHaveText([
    "Interface",
    "Devices",
    "Updates",
    "AI apps",
  ]);
  await settings.getByRole("button", { name: "Cancel" }).click();
  await expect(settings).toBeHidden();

  const sitePath = join(folder, "Rosa's Bakery.wforge");
  await stubFileDialogs(app, sitePath);
  await page
    .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
    .first()
    .click();
  const newSite = page.getByRole("dialog", { name: "New Site" });
  await newSite.getByRole("textbox", { name: "Site name" }).fill("Rosa's Bakery");
  await newSite.getByRole("button", { name: "Create" }).click();
  await waitForCanvas(page);

  // Saved, and its picture taken for the Recent list (#1175): up to a few seconds on a cold start.
  await closeSite(app, page);
  // On the Recent list, and no longer the open one: it opens again from there.
  const card = page.getByRole("listitem").filter({ hasText: "Rosa's Bakery" });
  // A picture of its home page, taken as it closed (#1175).
  await expect(card.locator("img")).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await card.getByRole("button").first().click();
  await waitForCanvas(page);
});

test("pictures the home page for the Recent list, not the editor with its selection (#1175)", async ({
  app,
  page: start,
  folder,
}) => {
  const page = await startScreen(start);
  await stubFileDialogs(app, join(folder, "Rosa's Bakery.wforge"));
  await page
    .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
    .first()
    .click();
  const newSite = page.getByRole("dialog", { name: "New Site" });
  await newSite.getByRole("textbox", { name: "Site name" }).fill("Rosa's Bakery");
  await newSite.getByRole("button", { name: "Create" }).click();
  await waitForCanvas(page);
  // A section selected, with its outline and grips on the canvas.
  await canvas(page).locator("h1").first().click();
  await expect(page.getByRole("navigation", { name: "Where the selection is" })).toBeVisible();

  // Saved, and its picture taken for the Recent list (#1175): up to a few seconds on a cold start.
  await closeSite(app, page);
  const picture = page.getByRole("listitem").filter({ hasText: "Rosa's Bakery" }).locator("img");
  await expect(picture).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  // The home page's top 1280 × 800, as the export draws it: never the canvas, whose shape is the
  // window's, with the panels around it.
  const size = await picture.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  });
  expect(size.width).toBe(480);
  expect(Math.abs(size.height - 300)).toBeLessThanOrEqual(1);
  // Drawn, and with the site's CSS: more than one colour, and the Footer's band at the bottom of
  // the page as tall as the window, which only the site's CSS lays out (a blank or unstyled
  // capture has neither).
  const grid: Point[] = [];
  for (let x = 20; x < size.width; x += 40) {
    for (let y = 15; y < size.height; y += 30) grid.push([x, y]);
  }
  const points: Point[] = [
    [size.width / 2, Math.round(size.height * 0.66)],
    [size.width / 2, size.height - 6],
    ...grid,
  ];
  const [pagePoint, footerPoint, ...gridColours] = await picture.evaluate(coloursOf, points);
  if (pagePoint === undefined || footerPoint === undefined) throw new Error("No colours read");
  expect(new Set(gridColours.map((colour) => colour.join(","))).size).toBeGreaterThan(1);
  const apart = pagePoint.reduce(
    (sum, value, at) => sum + Math.abs(value - (footerPoint[at] ?? 0)),
    0,
  );
  expect(apart).toBeGreaterThan(6);
});

for (const template of SLOWEST_PICTURES) {
  test(`pictures the ${template.title} site's home page off screen in time for the Recent list (#2129)`, async ({
    app,
    page: start,
    folder,
  }) => {
    const page = await startScreen(start);
    await stubFileDialogs(app, join(folder, "Mine.wforge"));
    await createFromTemplate(page, template);
    await waitForCanvas(page);

    const started = Date.now();
    await closeSite(app, page);
    const ms = Date.now() - started;
    // Saved, then its home page built alone and drawn off screen: the site switch waits 5 s for the
    // picture, and goes on without one after that (`site-switch.ts`). The time is reported, not
    // judged (a shared machine's isn't a measure): the picture below shows it came within the 5 s.
    const line = `File › Close Site with the ${template.title} site's picture: ${ms} ms`;
    test.info().annotations.push({ type: "timing", description: line });
    console.log(`[timing] ${line}`);
    await expect(page.getByRole("listitem").first().locator("img")).toHaveAttribute(
      "src",
      /^data:image\/jpeg;base64,/,
    );
  });
}

/** Opens the Theme tab, for its Animations row (5.46). */
async function animationsRow(page: Page) {
  const { right } = editor(page);
  await right.getByRole("tab", { name: "Theme", exact: true }).click();
  return right.getByRole("combobox", { name: "Animations", exact: true });
}

test("creates a blank site, keeps an edit and reopens it from the Recent list", async ({
  app,
  page: start,
  folder,
  relaunch,
}) => {
  let page = await startScreen(start);
  await expect(page.getByText("Sites you open or create appear here.")).toBeVisible();
  await expect(page).toHaveTitle("Webforge");

  // New Site, Blank: the save dialog (stubbed) names the file, and the editor opens on it.
  const sitePath = join(folder, "Rosa's Bakery.wforge");
  await stubFileDialogs(app, sitePath);
  // The start screen's own: the welcome offers it too.
  await page
    .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
    .first()
    .click();
  const newSite = page.getByRole("dialog", { name: "New Site" });
  await newSite.getByRole("textbox", { name: "Site name" }).fill("Rosa's Bakery");
  await newSite.getByRole("button", { name: "Create" }).click();
  await waitForCanvas(page);
  await expect(saveStatus(page)).toHaveText("Saved");
  // The window's title names the site (#1016).
  await expect(page).toHaveTitle("Rosa's Bakery - Webforge");
  // The Blank template: Home, About and Contact, and its "Page not found" page.
  const blank = await page.evaluate(async () => {
    const read = await (window as unknown as RendererWindow).webforge.project.readSite();
    return read as { site: { pageOrder: string[]; theme: { animations?: string } } };
  });
  expect(blank.site.pageOrder).toHaveLength(4);
  // Blank starts still (MO-2): no Animations, which the Theme tab's row shows as Off (5.46).
  expect(blank.site.theme.animations).toBeUndefined();
  await expect(await animationsRow(page)).toHaveValue("off");

  const heading = canvas(page).locator("h1 [contenteditable]");
  await heading.hover();
  await heading.click();
  await placeCaret(heading, "end");
  await page.keyboard.type(" today", { delay: 20 });
  await expect(canvas(page).locator("h1")).toHaveText(`${STARTER_HEADING} today`);
  await closeWindow(app);

  // Next launch: the start screen lists the site with its thumbnail and when it was edited.
  page = await startScreen((await relaunch()).page);
  const card = page.getByRole("listitem").filter({ hasText: "Rosa's Bakery" });
  await expect(card).toContainText("Edited");
  await expect(card).toContainText("Rosa's Bakery.wforge");
  await expect(card.locator("img")).toHaveAttribute("src", /^data:image\/jpeg;base64,/);

  await card.getByRole("button").first().click();
  await expect(canvas(page).locator("h1")).toHaveText(`${STARTER_HEADING} today`, {
    timeout: 30_000,
  });
});

test("makes a site from a template, named as typed and in the chosen theme, within its opening budget", async ({
  app,
  page: start,
  folder,
}) => {
  const page = await startScreen(start);
  await stubFileDialogs(app, join(folder, "Rosa's Bakery.wforge"));

  // New Site (2.14a, F-SITE-1): the name, a template (which brings its theme), then another theme.
  // The start screen's own: the welcome offers it too.
  await page
    .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
    .first()
    .click();
  const newSite = page.getByRole("dialog", { name: "New Site" });
  await newSite.getByRole("textbox", { name: "Site name" }).fill("Rosa's Bakery");
  await newSite.getByText("Café", { exact: true }).click();
  await expect(newSite.getByRole("radio", { name: "Bistro" })).toBeChecked();
  await newSite.getByText("Atelier", { exact: true }).click();

  const opened = await measureWork(app);
  await newSite.getByRole("button", { name: "Create" }).click();
  // Opening (F-SITE-1): the template's home page on the canvas. Nearly all of it is the editor
  // starting again on the new site, as for every site opened; the fill itself is quick. Checked
  // here by its CPU time and a wall-clock backstop; its 3 s by `pnpm e2e:perf` (ADR 0014).
  const hero = canvas(page).locator("h1", { hasText: "Good coffee and proper breakfasts" });
  await expect(hero).toBeVisible({ timeout: OPEN_WAIT });
  await expectWorkWithin(await opened(), await openBudget(app), "Opening the new Café site", () =>
    openBudget(app, { fresh: true }),
  );
  // With its photo, which came into the site's Media.
  await expect(canvas(page).locator("section img").first()).toHaveJSProperty("complete", true);
  await expect(canvas(page).locator("section img").first()).not.toHaveJSProperty("naturalWidth", 0);

  const site = await page.evaluate(async () => {
    const read = await (window as unknown as RendererWindow).webforge.project.readSite();
    return read as {
      site: {
        settings: { general: { name: string } };
        theme: { preset: string; animations?: string };
      };
    };
  });
  expect(site.site.settings.general.name).toBe("Rosa's Bakery");
  expect(site.site.theme.preset).toBe("atelier");
  // A template's site starts with Animations on Subtle (MO-2), as the Theme tab's row shows (5.46).
  expect(site.site.theme.animations).toBe("subtle");
  await expect(await animationsRow(page)).toHaveValue("subtle");
});

test("makes a Personal / CV site within its opening budget, accessible on the canvas (2.15c)", async ({
  app,
  page: start,
  folder,
}) => {
  const page = await startScreen(start);
  await stubFileDialogs(app, join(folder, "Sam Lee.wforge"));

  await page
    .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
    .first()
    .click();
  const newSite = page.getByRole("dialog", { name: "New Site" });
  await newSite.getByRole("textbox", { name: "Site name" }).fill("Sam Lee");
  await newSite.getByText("Personal / CV", { exact: true }).click();
  await expect(newSite.getByRole("radio", { name: "Studio" })).toBeChecked();

  const opened = await measureWork(app);
  await newSite.getByRole("button", { name: "Create" }).click();
  // The name typed, in place of the template's sample person (QS-2, 3.11a).
  const hero = canvas(page).locator("h1", { hasText: "Hello, I'm Sam Lee" });
  await expect(hero).toBeVisible({ timeout: OPEN_WAIT });
  await expectWorkWithin(
    await opened(),
    await openBudget(app),
    "Opening the new Personal / CV site",
    () => openBudget(app, { fresh: true }),
  );
  await expect(canvas(page).locator("section img").first()).not.toHaveJSProperty("naturalWidth", 0);

  // The page as the canvas draws it, inside its frame, what the editor adds to it included (#465):
  // the frame's title and language, the inline editors' names and the elements' wrappers.
  const results = await canvasAxe(page);
  expect(
    results.violations.map(
      (violation) => `${violation.id}: ${violation.help} (${violation.targets.join(", ")})`,
    ),
  ).toEqual([]);
  // It checked the page: rules passed inside the frame.
  expect(results.passes).toBeGreaterThan(5);
});

test("tries the example: a pre-filled site named after it, within its opening budget (2.14b, PG-3)", async ({
  app,
  page: start,
  folder,
}) => {
  const page = await startScreen(start);
  await stubFileDialogs(app, join(folder, "Café.wforge"));

  const opened = await measureWork(app);
  // Straight from the start screen: no New Site dialog, the example's own name and theme.
  // Exactly: the first start's welcome has a Try an example card too.
  await page.getByRole("button", { name: /^Try an Example/ }).click();
  // The first example the app ships: Café (Trades is the second).
  const hero = canvas(page).locator("h1", { hasText: "Good coffee and proper breakfasts" });
  await expect(hero).toBeVisible({ timeout: OPEN_WAIT });
  await expectWorkWithin(await opened(), await openBudget(app), "Opening the example", () =>
    openBudget(app, { fresh: true }),
  );

  const site = await page.evaluate(async () => {
    const read = await (window as unknown as RendererWindow).webforge.project.readSite();
    return read as {
      site: { settings: { general: { name: string; language: string } }; pageOrder: string[] };
    };
  });
  expect(site.site.settings.general.name).toBe("Café");
  // The language of the computer the tests stand in for (`electronCommand`), not the template's
  // plain `en`, which writes times and dates as Americans do (#3092).
  expect(site.site.settings.general.language).toBe("en-GB");
  expect(site.site.pageOrder.length).toBeGreaterThan(1);
});

test("pins a site to the top of the Recent list, which it keeps after a restart (2.14b)", async ({
  app: first,
  page: start,
  folder,
  relaunch,
}) => {
  // Four launches, as in Open Recent's test below: two to make the sites, then the start screen
  // twice. It ran out of the one-launch time under load (#1147).
  test.slow();
  let app = first;
  let page = start;
  // Two sites on the list, the newer first, each made in a launch of its own on the same user data.
  for (const name of ["Older", "Newer"]) {
    if (name === "Newer") ({ app, page } = await relaunch());
    await stubFileDialogs(app, join(folder, `${name}.wforge`));
    await page
      .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
      .first()
      .click();
    const newSite = page.getByRole("dialog", { name: "New Site" });
    await newSite.getByRole("textbox", { name: "Site name" }).fill(name);
    await newSite.getByRole("button", { name: "Create" }).click();
    await waitForCanvas(page);
    await closeWindow(app);
  }

  ({ app, page } = await relaunch());
  page = await startScreen(page);
  const cards = page.getByRole("listitem");
  await expect(cards.first()).toContainText("Newer");
  await page.getByRole("button", { name: "Pin “Older”" }).click();
  await expect(cards.first()).toContainText("Older");
  await closeWindow(app);

  page = await startScreen((await relaunch()).page);
  await expect(page.getByRole("listitem").first()).toContainText("Older");
  await expect(page.getByRole("button", { name: "Pin “Older”" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Search finds a site by its name.
  const search = page.getByRole("searchbox", { name: "Search sites" });
  await search.fill("newer");
  await expect(page.getByRole("listitem")).toHaveCount(1);

  // In Chromium's own accessibility tree, not the DOM's roles (#1741): the search's status is
  // there, empty, while it finds sites, and the same node holds the words once it finds none, so a
  // screen reader hears them.
  const cdp = await page.context().newCDPSession(page);
  const statuses = async () => {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const textOf = (id: string): string => {
      const node = byId.get(id);
      if (node === undefined) return "";
      const own = node.role?.value === "StaticText" ? String(node.name?.value ?? "") : "";
      return own + (node.childIds ?? []).map(textOf).join("");
    };
    return nodes
      .filter((node) => !node.ignored && node.role?.value === "status")
      .map((node) => ({ dom: node.backendDOMNodeId, text: textOf(node.nodeId) }));
  };
  const before = (await statuses()).filter((status) => status.text === "");
  expect(before.length).toBeGreaterThan(0);
  await search.fill("florist");
  await expect(page.getByText(/^No site matches/)).toBeVisible();
  await expect
    .poll(async () => (await statuses()).find((status) => /^No site matches/.test(status.text)))
    .toBeDefined();
  const found = (await statuses()).find((status) => /^No site matches/.test(status.text));
  expect(before.map((status) => status.dom)).toContain(found?.dom);
  await cdp.detach();
});

test("opens a site from File › Open Recent, and Clear Recent keeps the pinned ones (3.18)", async ({
  app: first,
  page: start,
  folder,
  relaunch,
}) => {
  // Four launches: two to make the sites, then the start screen twice.
  test.slow();
  let app = first;
  let page = start;
  // Two sites on the list, the newer first, each made in a launch of its own on the same user data.
  for (const name of ["Older", "Newer"]) {
    if (name === "Newer") ({ app, page } = await relaunch());
    await stubFileDialogs(app, join(folder, `${name}.wforge`));
    await page
      .getByRole("button", { name: "Choose a Template Yourself…", exact: true })
      .first()
      .click();
    const newSite = page.getByRole("dialog", { name: "New Site" });
    await newSite.getByRole("textbox", { name: "Site name" }).fill(name);
    await newSite.getByRole("button", { name: "Create" }).click();
    await waitForCanvas(page);
    await closeWindow(app);
  }

  // Newer pinned, and open in the editor from the start screen.
  ({ app, page } = await relaunch());
  page = await startScreen(page);
  await page.getByRole("button", { name: "Pin “Newer”" }).click();
  await page
    .getByRole("button", { name: /^Newer/ })
    .first()
    .click();
  await waitForCanvas(page);
  // While the window starts over with another site, there is no page to ask.
  const current = () =>
    page
      .evaluate(async () => {
        const summary = await (window as unknown as RendererWindow).webforge.project.getCurrent();
        return summary?.name;
      })
      .catch(() => undefined);
  expect(await current()).toBe("Newer");

  // Most recently opened first, pinned or not; the open site can't be opened again, and says why
  // under its name (#1714, #2187).
  await expect
    .poll(() => submenuItems(app, page, "File", "Open Recent"))
    .toEqual([
      { label: "Newer", enabled: false, reason: "This site is open now." },
      { label: "Older", enabled: true },
      { label: "Clear Recent…", enabled: true },
    ]);
  // The window starts over with the site chosen, the open one saved first: a renderer of its own,
  // so nothing the first site's editor kept (its services, made once per window, #2006) carries
  // over. A mark left on the first site's page is gone from the second's. The new page has loaded
  // before anything is asked of it: until then, the old one still answers.
  await page.evaluate(() => {
    document.documentElement.dataset.firstSiteMark = "";
  });
  const reloaded = page.waitForEvent("load", { timeout: OPEN_WAIT });
  await chooseFromSubmenu(app, page, "File", "Open Recent", "Older");
  await reloaded;
  await expect.poll(current, { timeout: OPEN_WAIT }).toBe("Older");
  await waitForCanvas(page);
  expect(await page.evaluate(() => document.documentElement.dataset.firstSiteMark)).toBeUndefined();

  // Clear Recent asks, then keeps the pinned site only, in the menu and on the start screen.
  await chooseFromSubmenu(app, page, "File", "Open Recent", "Clear Recent…");
  const question = page.getByRole("alertdialog", { name: "Clear the list of recent sites?" });
  await expect(question).toContainText("Sites you've pinned stay");
  await answerQuestion(question, "Clear Recent", "The question to clear the list");
  await expect
    .poll(() => submenuItems(app, page, "File", "Open Recent"))
    .toEqual([
      { label: "Newer", enabled: true },
      {
        label: "Clear Recent…",
        enabled: false,
        reason: "Only pinned sites are listed: unpin one to clear it.",
      },
    ]);
  await closeWindow(app);

  page = await startScreen((await relaunch()).page);
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("listitem")).toContainText("Newer");
});

test("keeps the command box whole, and Open Recent's long names in the window, at 150% text on a small laptop (#3080)", async ({
  app: first,
  page: start,
  relaunch,
}) => {
  await startScreen(start);
  // Three sites of one long name, two of them in one folder, and a name that's one long word.
  const userData = await userDataOf(first);
  await closeWindow(first);
  // The text size set before the app starts: this screen has none of the keys that change it.
  const preferences = join(userData, "preferences.json");
  writeFileSync(
    preferences,
    JSON.stringify({ ...JSON.parse(readFileSync(preferences, "utf8")), interfaceZoom: 1.5 }),
  );
  const long = "Hightown Plumbing, Heating, and Bathroom Renovations Limited";
  const word = "W".repeat(50);
  const folder = process.platform === "win32" ? String.raw`C:\Sites` : "/sites";
  const recent = (id: string, name: string, path: string) => ({
    id: id.repeat(32),
    path: join(folder, path),
    name,
    lastOpened: `2026-12-27T0${id.charCodeAt(0) - 96}:00:00.000Z`,
    lastEdited: null,
    pinned: false,
  });
  writeFileSync(
    join(userData, "recent.json"),
    JSON.stringify({
      version: 1,
      sites: [
        recent("a", long, "Hightown Plumbing Heating & Bathroom Renovations 2026.wforge"),
        recent("b", long, "Plumbing.wforge"),
        recent("c", long, join("Customer websites 2026 and after", "Plumbing.wforge")),
        recent("d", word, "W.wforge"),
      ],
    }),
  );
  const { app, page: again } = await relaunch();
  const page = await startScreen(again);

  for (const width of [1093, 1024]) {
    await sizeWindow(app, page, { width, height: 700, zoom: 1.5 });
    // The bar has the menus and the command box alone here, so the box gives nothing up.
    await expect(async () => {
      const layout = await titleBarLayout(page);
      expect(titleBarFaults(layout)).toEqual([]);
      expect(layout.step).toBe(0);
      expect(layout.searchWidth).toBeGreaterThanOrEqual(140);
    }).toPass({ timeout: OPEN_WAIT });

    // macOS's menus are in the system's menu bar.
    if (process.platform === "darwin") continue;
    await openTitleBarMenu(page, "File");
    await page.getByRole("menuitem", { name: "Open Recent", exact: true }).click();
    const menu = page.getByRole("menu", { name: "Open Recent" });
    await expect(menu.getByRole("menuitem")).toHaveCount(5);
    await expect
      .poll(
        () =>
          menu.evaluate((element) => {
            const { left, right } = element.getBoundingClientRect();
            return left >= 0 && right <= window.innerWidth;
          }),
        `Open Recent inside the window, ${width} px wide`,
      )
      .toBe(true);
    // Every name whole, on as many lines as it needs: only the one long word is split.
    const { checked, cut } = await cutText(menu, '[role="menuitem"]');
    expect(checked).toBe(5);
    expect(cut.filter((each) => !each.startsWith(`${word} (split`))).toEqual([]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
});

test("calls a renamed site by its new name in Open Recent, its ZIP and the start screen (#3147)", async ({
  app,
  page: start,
  folder,
}) => {
  const page = await startScreen(start);
  const site = join(folder, "bakery.wforge");
  writeSite(site, { name: "Rosa's Bakery", build: () => undefined });
  await stubFileDialogs(app, site);
  await page.getByRole("button", { name: "Open a Site…" }).click();
  await waitForCanvas(page);
  const openRecent = async () =>
    (await submenuItems(app, page, "File", "Open Recent")).map(({ label }) => label);
  await expect.poll(openRecent).toEqual(["Rosa's Bakery", "Clear Recent…"]);

  await chooseFromMenu(app, page, "Site", "Site Settings…");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByLabel("Site name").fill("Rosa's Café");
  await settings.getByRole("button", { name: "Save" }).click();
  await expectGone(settings, "The Settings dialog");

  await expect.poll(openRecent).toEqual(["Rosa's Café", "Clear Recent…"]);
  await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
  // The name the save dialog offers, then cancelled.
  await app.evaluate(({ dialog }) => {
    const offered: unknown[] = [];
    Object.assign(globalThis, { offered });
    Object.assign(dialog, {
      showSaveDialog: async (...asked: { defaultPath?: string }[]) => {
        offered.push(asked.at(-1)?.defaultPath);
        return { canceled: true, filePath: "" };
      },
    });
  });
  await chooseFromMenu(app, page, "File", "Save a Copy as ZIP");
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { offered: unknown[] }).offered))
    .toEqual(["Rosa's Café.zip"]);

  await closeSite(app, page);
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("listitem")).toContainText("Rosa's Café");
});

test.describe(() => {
  // Its first launch opens a new site, as the app does without `site: false`.
  test.use({ launch: {} });

  test("says when a site can't be opened, and removes sites from the list", async ({
    app: first,
    folder,
    relaunch,
  }) => {
    // Open a site once, so it is on the list, then lose the file: the launch's new site goes as the
    // app closes (launch.ts), and it starts again on the same user data, without a site (test.ts).
    await first.firstWindow();
    const { app, page: start } = await relaunch({ site: false });

    const page = await startScreen(start);
    const card = page.getByRole("listitem");
    await expect(card).toHaveCount(1);
    await page.getByRole("button", { name: /^Remove .+ from the list$/ }).click();
    // With none left, the first start's welcome says what to do next (SC-3).
    await expect(page.getByRole("heading", { name: "Welcome to Webforge" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remove .+ from the list$/ })).toHaveCount(0);

    // A file that isn't a site.
    const notes = join(folder, "notes.wforge");
    writeFileSync(notes, "just text");
    await stubFileDialogs(app, notes);
    // The welcome's card: its actions show once, as cards, until there are recent sites (#1167).
    await page.getByRole("button", { name: /^Open a Site…/ }).click();
    // Where the person is looking, saying what to choose, and offering another (#1167).
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText(
      "This file isn't a Webforge site. Choose a file ending in .wforge.",
    );
    await expect(alert.getByRole("button", { name: "Choose Another File…" })).toBeVisible();

    // With nothing to save, the window closes. That it doesn't sit out the save request's 5 s
    // timeout is the unit tests': the start screen answers the request (StartScreen.test.tsx), and
    // the window closes on the answer (flush-on-close.test.ts). Timed here, a busy disk's wait for
    // the store gate (ADR 0013) looked the same (ADR 0014).
    await closeWindow(app);
  });
});

for (const size of [
  { width: 960, height: 600 },
  { width: 1366, height: 768 },
]) {
  test(`New Site at ${size.width} × ${size.height}: Sort beside its list, no name cut, its scrollbar shown (#1448)`, async ({
    app,
    page: start,
  }) => {
    const page = await startScreen(start);
    await sizeWindow(app, page, size);
    await chooseFromMenu(app, page, "File", "New Site…");
    const newSite = page.getByRole("dialog", { name: "New Site" });
    await expect(newSite.getByRole("combobox", { name: "Sort" })).toBeVisible();

    // Sort and its list on one row: their middles level, whichever row they wrap to.
    const middle = async (box: Promise<{ y: number; height: number } | null>) => {
      const found = await box;
      if (found === null) throw new Error("Not drawn");
      return found.y + found.height / 2;
    };
    const label = await middle(newSite.getByText("Sort", { exact: true }).boundingBox());
    const list = await middle(newSite.getByRole("combobox", { name: "Sort" }).boundingBox());
    expect(Math.abs(label - list)).toBeLessThan(4);

    // No template's name cut: each title, clamped to two lines, holds all of its text.
    const cut = await newSite
      .locator("[data-card-title]")
      .evaluateAll((titles) =>
        titles
          .filter(
            (title) =>
              title.scrollHeight > title.clientHeight + 1 ||
              title.scrollWidth > title.clientWidth + 1,
          )
          .map((title) => title.textContent),
      );
    expect(await newSite.locator("[data-card-title]").count()).toBeGreaterThan(1);
    expect(cut).toEqual([]);

    // The theme list longer than its box shows its scrollbar with no pointer over it: the pointer
    // is moved off the dialog first, so a hover left over can't show it.
    await page.mouse.move(2, 2);
    const themes = newSite.getByRole("group", { name: "Theme" });
    const longer = await themes
      .locator('[data-slot="scroll-area-viewport"]')
      .evaluate((viewport) => viewport.scrollHeight > viewport.clientHeight + 1);
    // At 960 × 600 it is longer than its box: the case this checks.
    if (size.width === 960) expect(longer).toBe(true);
    if (longer) {
      await expect(themes.locator('[data-slot="scroll-area-scrollbar"]')).toHaveAttribute(
        "data-state",
        "visible",
      );
    }
  });
}
