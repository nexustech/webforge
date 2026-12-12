// CommonJS: the module is the function, with `default` pointing at itself. TypeScript sees the
// module as the namespace's `default`, so the function is its `default` again.
import { type Browser, chromium, type ElectronApplication, type Page } from "@playwright/test";
import * as jsqr from "jsqr";
import { expectMedianWithin, hotSwapBudgetMs, UNTIL_SAVED } from "./budget.js";
import { editOnCanvas } from "./canvas-click.js";
import { selectText } from "./caret.js";
import { chooseColour } from "./colour-picker.js";
import { editor } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { openPreview } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Preview (3.2, F-PV-1): the title bar's Preview opens the site in the default browser (stubbed:
// the address it would open is kept, and opened here in Chromium), served by the preview server
// from the open site, unsaved edits included. Each edit reaches the browser: a page reloads, a
// colour of the theme swaps the stylesheet in place, and a page switch takes the browser along.

/**
 * The app specs' fixture (test.ts), with Chromium for the pages Preview opens: one for the worker,
 * as it holds nothing of an app's, so each test's app is its own (#2375).
 */
const test = fixture.extend<object, { readonly browser: Browser }>({
  browser: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
    async ({}, use) => {
      const browser = await chromium.launch();
      await use(browser);
      await browser.close();
    },
    { scope: "worker" },
  ],
});

/** The addresses Preview would open in the default browser, kept instead of opened. */
async function keepOpenedAddresses(app: Pick<ElectronApplication, "evaluate">): Promise<void> {
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    Object.assign(shell, {
      openExternal: async (url: string) => {
        opened.push(url);
      },
    });
  });
}

// Each test's app keeps them from its start.
test.use({ launch: { afterStart: keepOpenedAddresses } });

/** The fixture's window, its app launched for each test. */
let page: Page;
let app: WebforgeApp;

test.beforeEach(({ app: launched, page: window }) => {
  app = launched;
  page = window;
});

const canvas = () => editor(page).canvas;

/** The theme's brand colour as the page in the browser has it, from its stylesheet. */
const brand = (site: Page) =>
  site.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim(),
  );

/** What Preview asked the system to open. */
const opened = () =>
  app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.slice());

/** Opens the site with the title bar's Preview; the address it asked the system to open. */
async function previewAddress(): Promise<string> {
  const before = (await opened()).length;
  await page.getByRole("banner").getByRole("button", { name: "Preview", exact: true }).click();
  await expect.poll(async () => (await opened()).length).toBeGreaterThan(before);
  return (await opened()).at(-1) ?? "";
}

test("opens the site in the browser, and every edit reaches it", async ({ browser }) => {
  const url = await previewAddress();
  expect(await opened()).toHaveLength(1);
  // This computer only, under the preview's secret path.
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/index\.html$/);

  const site = await browser.newPage();
  await openPreview(site, url);
  await expect(site.locator("h1")).toHaveText("Welcome to our business");
  // Nothing without the secret path.
  const { origin } = new URL(url);
  expect((await openPreview(await browser.newPage(), `${origin}/index.html`))?.status()).toBe(404);

  // A word changed on the canvas: the page reloads with it. Every letter on the canvas before the
  // click that ends the edit: one typed as the click came was lost once under load (#1147).
  const heading = canvas().locator("h1 [contenteditable]");
  await editOnCanvas(heading);
  await selectText(heading);
  await page.keyboard.type("Fresh bread daily");
  await expect(canvas().locator("h1")).toHaveText("Fresh bread daily");
  await canvas()
    .locator("body")
    .click({ position: { x: 5, y: 5 } });
  await expect(site.locator("h1")).toHaveText("Fresh bread daily", { timeout: 15_000 });

  // A colour of the theme: the stylesheet is swapped in place, the page not reloaded.
  await site.evaluate(() => Object.assign(window, { stillHere: true }));
  const before = await brand(site);
  await editor(page).right.getByRole("tab", { name: "Theme", exact: true }).click();
  // Its picker: Simple mode's Theme tab shows no hex code (LF-16). At once, nothing asked (LF-15).
  await chooseColour(
    page,
    page.locator('[data-field="color.primary"]').getByRole("button", { name: "Brand" }),
    "#b0306a",
  );
  await expect.poll(() => brand(site), UNTIL_SAVED).not.toBe(before);
  expect(await site.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(
    true,
  );

  // Another page shown in the editor: the browser goes there. Out of the colour's field first,
  // where Ctrl/Cmd+K could be the field's; the Commands dialog's own search, among the panels' many.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("ControlOrMeta+k");
  await page
    .getByRole("dialog", { name: "Commands" })
    .getByRole("combobox")
    .pressSequentially("page not found");
  await page
    .getByRole("dialog", { name: "Commands" })
    .getByRole("option", { name: "Page not found" })
    .click();
  await expect(site).toHaveURL(/\/404\.html$/, { timeout: 15_000 });
  await expect(site.locator("h1")).toHaveText("Sorry, this page doesn't exist");
});

/**
 * Times each stylesheet swap in the page (Phase 3 exit, #622): from the preview's `css` event
 * reaching it to the new stylesheet's `load`, which fires once its rules apply. That is the page's
 * own part of a hot swap: the edit, the build and the server's event before it aren't in it, nor
 * the frame drawn after. The live reload script listens to the events; this wraps
 * `EventSource`'s `addEventListener` to time its `css` listener and the stylesheet it adds.
 */
function timeSwaps() {
  const times: number[] = [];
  Object.assign(window, { stylesheetSwaps: times });
  const add = EventTarget.prototype.addEventListener;
  const timed = function (
    this: EventSource,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void {
    if (type !== "css" || typeof listener !== "function") {
      add.call(this, type, listener, options);
      return;
    }
    add.call(
      this,
      type,
      (event) => {
        const reached = performance.now();
        const before = new Set(document.querySelectorAll('link[rel="stylesheet"]'));
        listener.call(this, event);
        for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
          if (before.has(link)) continue;
          link.addEventListener("load", () => times.push(performance.now() - reached), {
            once: true,
          });
        }
      },
      options,
    );
  };
  Object.defineProperty(EventSource.prototype, "addEventListener", { value: timed });
}

test("swaps the stylesheet in place in under 100 ms, the median of five (#622)", async ({
  browser,
}) => {
  const url = await previewAddress();
  const site = await browser.newPage();
  await site.addInitScript(timeSwaps);
  await openPreview(site, url);
  await expect(site.locator("h1")).toBeVisible();
  await editor(page).right.getByRole("tab", { name: "Theme", exact: true }).click();
  const swaps = () =>
    site.evaluate(
      () => (window as unknown as { stylesheetSwaps: number[] }).stylesheetSwaps.length,
    );

  // The buttons' style is in the stylesheet's rules, not its values: each change is a swap.
  for (const style of ["Outline", "Filled", "Outline", "Filled", "Outline"]) {
    const done = await swaps();
    await page.getByRole("combobox", { name: "Button style" }).selectOption({ label: style });
    // A token change asks nothing (`setToken` asks no D7 question, and the person's own copy of a
    // built-in theme is saved unasked, LF-15). A question fails the test, named, rather than being
    // answered.
    const ask = page.getByRole("alertdialog");
    await expect
      .poll(async () => {
        if (await ask.isVisible()) {
          throw new Error(`An unexpected question: ${await ask.textContent()}`);
        }
        return swaps();
      }, UNTIL_SAVED)
      .toBe(done + 1);
  }

  const times = await site.evaluate(
    () => (window as unknown as { stylesheetSwaps: number[] }).stylesheetSwaps,
  );
  console.log(`[work] stylesheet swaps: ${times.map((ms) => Math.round(ms)).join(", ")} ms`);
  expect(times).toHaveLength(5);
  expectMedianWithin(times, hotSwapBudgetMs(), "The preview's stylesheet swap");
});

/** Pixels per module when a drawn code is read back: a camera sees it larger than one pixel. */
const SCALE = 4;

/**
 * What a QR code drawn as `path` (one `M‹x› ‹y›h1v1h-1z` square per dark module, on white) in a
 * `size`-module square says, as a reader decodes it from its pixels; undefined if it can't.
 */
function decode(path: string, size: number): string | undefined {
  const width = size * SCALE;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let dy = 0; dy < SCALE; dy++) {
      for (let dx = 0; dx < SCALE; dx++) {
        const at = ((Number(y) * SCALE + dy) * width + Number(x) * SCALE + dx) * 4;
        pixels.fill(0, at, at + 3);
      }
    }
  }
  return jsqr.default.default(pixels, width, width)?.data;
}

test("shows the preview's address on the local network as a QR code a phone reads (3.2)", async () => {
  // The E2E launch keeps the phone's listener on 127.0.0.1 (WEBFORGE_E2E_PHONE, #748), so no test
  // listens beyond this computer and Windows Firewall never asks; the app chooses a private
  // network's address otherwise, as main's unit tests check.
  await chooseFromMenu(app, page, "File", "Preview on Phone…");
  const dialog = page.getByRole("dialog", { name: "Preview on your phone" });
  const code = dialog.getByRole("img", { name: "QR code of the preview's address" });
  await expect(code).toBeVisible({ timeout: 15_000 });
  const drawn = await code.evaluate((svg) => ({
    size: Number(svg.getAttribute("viewBox")?.split(" ")[2]),
    path: svg.querySelector("path")?.getAttribute("d") ?? "",
  }));

  const read = decode(drawn.path, drawn.size);
  // What the camera reads is the address written under it: the phone listener's, under the
  // preview's secret path, at the page shown, which it serves.
  await expect(dialog).toContainText(read ?? "(unreadable)");
  expect(read).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/[\w/-]+\.html$/);
  const served = await fetch(read ?? "");
  expect(served.status).toBe(200);
  expect(await served.text()).toContain("<html");
  await page.keyboard.press("Escape");
});

test("moves the page's sections in once the Theme tab's Animations are on (5.46)", async ({
  browser,
}) => {
  const url = await previewAddress();
  const site = await browser.newPage();
  await openPreview(site, url);
  // The page's own sections, set to no entrance of their own, follow the theme: Off, still.
  const moving = site.locator("main [data-wf-entrance]");
  await expect(moving).toHaveCount(0);

  const right = editor(page).right;
  await right.getByRole("tab", { name: "Theme", exact: true }).click();
  await right.getByRole("combobox", { name: "Animations", exact: true }).selectOption("lively");
  // The page reloads with them: its sections slide up as visitors scroll to them.
  await expect(moving.first()).toHaveAttribute("data-wf-entrance", "slideUp", { timeout: 15_000 });
  await site.close();
});
