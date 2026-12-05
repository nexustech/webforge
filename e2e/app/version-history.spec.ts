import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { createSite, type PageId } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { UNTIL_SAVED } from "./budget.js";
import { expectGone } from "./gone.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";

// Version History (F-SITE-4, 4.6): Save Version…, the version saved before a confirmed change to
// every page, and Restore as one undo step.

let dir: string;
let sitePath: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "webforge-versions-"));
  sitePath = join(dir, "Versions.wforge");
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const about = "page-about" as PageId;
  site.pages[about] = { ...structuredClone(home), id: about, slug: "about", title: "About" };
  site.pageOrder.splice(1, 0, about);
  const store = ProjectStore.create(sitePath, { name: "Bakery" });
  store.saveSite(site);
  store.close();
  app = await launchDesktopApp({ args: [sitePath] });
  page = await app.firstWindow();
  await waitForCanvas(page);
});

test.afterEach(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const left = () => page.getByRole("region", { name: "Left panels" });
const right = () => page.getByRole("region", { name: "Right panels" });
const versions = () => page.getByRole("list", { name: "Versions" });
const aboutPage = () =>
  page.getByRole("list", { name: "Pages" }).getByRole("button", { name: /^About/ });

test("a version saved before a page is deleted brings it back, as one undo step", async () => {
  // The person's own version, by its name.
  await page.keyboard.press("ControlOrMeta+Alt+s");
  const naming = page.getByRole("dialog", { name: "Save Version" });
  await naming.getByLabel("Version name").fill("Before the change");
  await naming.getByRole("button", { name: "Save Version" }).click();
  await expect(naming).toHaveCount(0);

  // A page deleted once the person agrees: a version is saved first.
  await right().getByRole("tab", { name: "Site" }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Actions for “About”" })
    .click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete Page" }).click();
  await expect(aboutPage()).toHaveCount(0, UNTIL_SAVED);

  // Newest first; the day's first saved change took the daily version too, in between.
  await left().getByRole("tab", { name: "Version History" }).click();
  await expect(versions().getByRole("listitem").first()).toContainText("Before: Delete Page");
  await expect(versions().getByRole("listitem").last()).toContainText("Before the change");

  await versions().getByRole("button", { name: "More for “Before: Delete Page”" }).click();
  await page.getByRole("menuitem", { name: "Restore…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Restore Version" }).click();
  await expect(aboutPage()).toHaveCount(1);
  // The site as it was before the restore is a version too.
  await expect(versions().getByRole("listitem").first()).toContainText("Before a restore");

  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(page.locator(".undo-history__step").first()).toHaveText(
    "Restored version “Before: Delete Page”",
  );
  await page.locator(".editor__canvas").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(aboutPage()).toHaveCount(0);
});

/** The app opened again on the site, as after closing it. */
async function reopen(): Promise<void> {
  await app.close();
  app = await launchDesktopApp({ args: [sitePath] });
  page = await app.firstWindow();
  await waitForCanvas(page);
  await left().getByRole("tab", { name: "Version History" }).click();
}

test("renames a version and keeps one Webforge saved, both there once the site opens again (#1484, #1494)", async () => {
  // A version Webforge saved and one of the person's, in the file before it opens.
  await app.close();
  const store = ProjectStore.open(sitePath);
  store.saveVersion("", "daily");
  store.saveVersion("Mine", "manual");
  store.close();
  app = await launchDesktopApp({ args: [sitePath] });
  page = await app.firstWindow();
  await waitForCanvas(page);
  await left().getByRole("tab", { name: "Version History" }).click();
  const row = (name: string) => versions().getByRole("listitem").filter({ hasText: name });

  await versions().getByRole("button", { name: "More for “Start of the day”" }).click();
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  const renaming = page.getByRole("dialog", { name: "Rename Version" });
  await expect(renaming.getByLabel("Version name")).toHaveValue("Start of the day");
  await renaming.getByLabel("Version name").fill("Spring opening");
  await renaming.getByRole("button", { name: "Rename" }).click();
  await expect(row("Spring opening")).toHaveCount(1);

  await versions().getByRole("button", { name: "More for “Spring opening”" }).click();
  await page.getByRole("menuitem", { name: "Keep This Version" }).click();
  await expect(row("Spring opening")).toContainText("Kept");
  // The person's own are kept anyway: no Keep in their menu.
  await versions().getByRole("button", { name: "More for “Mine”" }).click();
  await expect(page.getByRole("menuitem", { name: "Rename…" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Keep This Version" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await reopen();
  await expect(row("Spring opening")).toContainText("Kept");

  // An empty name puts back the one it was saved with; it's still kept.
  await versions().getByRole("button", { name: "More for “Spring opening”" }).click();
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  await page.getByRole("dialog", { name: "Rename Version" }).getByLabel("Version name").fill("");
  await expect(page.getByText("It will be called “Start of the day” again.")).toBeVisible();
  await page
    .getByRole("dialog", { name: "Rename Version" })
    .getByRole("button", { name: "Rename" })
    .click();
  await expect(row("Start of the day")).toContainText("Kept");

  await versions().getByRole("button", { name: "More for “Start of the day”" }).click();
  await page.getByRole("menuitem", { name: "Stop Keeping" }).click();
  await expect(row("Start of the day")).not.toContainText("Kept");
  await reopen();
  await expect(row("Start of the day")).toHaveCount(1);
  await expect(row("Start of the day")).not.toContainText("Kept");
});

test("Clean Up gives free space back, and Undo still brings back what it changed (P3)", async () => {
  await right().getByRole("tab", { name: "Site" }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Actions for “About”" })
    .click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete Page" }).click();
  await expect(aboutPage()).toHaveCount(0, UNTIL_SAVED);
  // Says what kept it, if it stays: never closed, still animating out, or no drawing (#1777).
  await expectGone(page.getByRole("alertdialog"), "The Delete Page confirmation");

  await left().getByRole("tab", { name: "Version History" }).click();
  await left().getByRole("button", { name: "Clean Up" }).click();
  await expect(page.getByText(/^Cleaned up: /)).toBeVisible();

  await page.locator(".editor__canvas").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(aboutPage()).toHaveCount(1);
});

test("previews a version in the browser as it was, the site as it is untouched (F-SITE-4)", async () => {
  // The addresses Preview would open in the default browser, instead of opening them.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    Object.assign(globalThis, { opened });
    Object.assign(shell, {
      openExternal: async (url: string) => {
        opened.push(url);
      },
    });
  });
  const opened = () =>
    app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.slice());
  await page.keyboard.press("ControlOrMeta+Alt+s");
  const naming = page.getByRole("dialog", { name: "Save Version" });
  await naming.getByLabel("Version name").fill("With About");
  await naming.getByRole("button", { name: "Save Version" }).click();
  await right().getByRole("tab", { name: "Site" }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Actions for “About”" })
    .click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete Page" }).click();
  await expect(aboutPage()).toHaveCount(0, UNTIL_SAVED);

  await left().getByRole("tab", { name: "Version History" }).click();
  await versions().getByRole("button", { name: "More for “With About”" }).click();
  await page.getByRole("menuitem", { name: "Preview" }).click();

  await expect.poll(opened).toHaveLength(1);
  const [url = ""] = await opened();
  expect(url).toMatch(
    /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/__webforge\/version\/index\.html$/,
  );
  const fetched = (path: string) =>
    app.evaluate(
      async (_, address) => {
        const response = await fetch(address);
        return { status: response.status, body: await response.text() };
      },
      url.replace(/index\.html$/, path),
    );
  // The version's About page, which the site no longer has, without the live preview's script.
  const about = await fetched("about.html");
  expect(about.status).toBe(200);
  expect(about.body).toContain("About");
  expect(about.body).not.toContain("live.js");
  await expect(aboutPage()).toHaveCount(0);
});
