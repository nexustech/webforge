import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type PageId, UNPUBLISHED_BADGE_CLASS } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { OPEN_WAIT, UNTIL_SAVED } from "./budget.js";
import { editor } from "./editor.js";
import { waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion } from "./questions.js";
import { CANVAS_AREA, CANVAS_FRAME } from "./selectors.js";
import { saveVersion } from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// Version History (F-SITE-4, 4.6): Save Version…, the version saved before a confirmed change to
// every page, and Restore as one undo step.

let dir: string;
let sitePath: string;
/** The test's window: the fixture's (test.ts), or the relaunched app's after a relaunch. */
let page: Page;

/**
 * The fixture (test.ts), each test given Versions, the Bakery with an About page, which the app
 * opens, in the test's folder, which the fixture removes once the app has closed.
 */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    dir = folder;
    sitePath = join(folder, "Versions.wforge");
    writeSite(sitePath, {
      name: "Bakery",
      notFoundTitle: "Not found",
      build: (site) => {
        const home = site.pages[site.homePageId];
        if (home === undefined) throw new Error("no home page");
        const about = "page-about" as PageId;
        site.pages[about] = { ...structuredClone(home), id: about, slug: "about", title: "About" };
        site.pageOrder.splice(1, 0, about);
      },
    });
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

// The fixture's window, its app launched on Versions and closed for each test.
test.beforeEach(({ page: window }) => {
  page = window;
});

const left = () => editor(page).left;
const right = () => editor(page).right;
const versions = () => page.getByRole("list", { name: "Versions" });
const aboutPage = () =>
  page.getByRole("list", { name: "Pages" }).getByRole("button", { name: /^About/ });

test("a version saved before a page is deleted brings it back, as one undo step", async () => {
  // The person's own version, by its name.
  await saveVersion(page, "Before the change");

  // A page deleted once the person agrees: a version is saved first.
  await right().getByRole("tab", { name: "Site" }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Actions for “About”" })
    .click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Delete Page",
    "The confirmation “Delete Page “About”?”",
  );
  await expect(aboutPage()).toHaveCount(0, UNTIL_SAVED);

  // Newest first; the day's first saved change took the daily version too, in between.
  await left().getByRole("tab", { name: "Version History" }).click();
  await expect(versions().getByRole("listitem").first()).toContainText("Before: Delete Page");
  await expect(versions().getByRole("listitem").last()).toContainText("Before the change");

  await versions().getByRole("button", { name: "More for “Before: Delete Page”" }).click();
  await page.getByRole("menuitem", { name: "Restore…" }).click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Restore Version",
    "The question to restore the version",
  );
  await expect(aboutPage()).toHaveCount(1);
  // The site as it was before the restore is a version too.
  await expect(versions().getByRole("listitem").first()).toContainText("Before a restore");

  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps.first()).toHaveText("Restored version “Before: Delete Page”");
  await page.locator(CANVAS_AREA).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(aboutPage()).toHaveCount(0);
});

/**
 * How many pixels of the picture at `src` are near each of `colours` (`#rrggbb`), each channel
 * within 24: read in the window, from a canvas the picture is drawn on.
 */
function colourCounts(src: string, colours: readonly string[]): Promise<number[]> {
  return page.evaluate(
    async ([url, wanted]) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("no 2D context");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const rgb = wanted.map((hex) =>
        [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)),
      );
      return rgb.map(([r = 0, g = 0, b = 0]) => {
        let near = 0;
        for (let at = 0; at < data.length; at += 4) {
          const close =
            Math.abs((data[at] ?? 0) - r) <= 24 &&
            Math.abs((data[at + 1] ?? 0) - g) <= 24 &&
            Math.abs((data[at + 2] ?? 0) - b) <= 24;
          if (close) near++;
        }
        return near;
      });
    },
    [src, colours] as const,
  );
}

test("a version's picture is the page alone, without the canvas's marks (#1561)", async ({
  app,
  relaunch,
}) => {
  test.fixme(process.platform === "win32", "#3152: the version's picture never came on Windows");
  // A page with the marks: a note's outline, an element set to Don't Publish with its badge, and
  // the selection's outline and bar.
  await app.close();
  const marked = join(dir, "Marked.wforge");
  writeSite(marked, {
    name: "Bakery",
    notFoundTitle: "Not found",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        { type: "Heading", props: { id: "title", text: "Fresh bread daily" } },
        { type: "Heading", props: { id: "noted", text: "Order ahead", note: "Check the times" } },
        { type: "Heading", props: { id: "soon", text: "Opening soon", hidden: true } },
      ];
    },
  });
  // Started again on Marked, on new user data, its canvas waited for (test.ts).
  ({ app, page } = await relaunch({ args: [marked], freshUserData: true }));
  const canvas = editor(page).canvas;
  await canvas.getByText("Fresh bread daily").click();
  await expect(canvas.locator('.wf-outline[data-state="selected"]')).toHaveCount(1);
  await expect(canvas.locator(`.${UNPUBLISHED_BADGE_CLASS}`)).toHaveCount(1);
  const outline = await canvas
    .locator("html")
    .evaluate((root) => getComputedStyle(root).getPropertyValue("--wf-outline-color").trim());
  const marks = [outline, "#f59e0b"];

  // The canvas has the marks: the check below finds them where they are.
  const shot = await page.locator(CANVAS_FRAME).screenshot();
  const onCanvas = await colourCounts(`data:image/png;base64,${shot.toString("base64")}`, marks);
  expect(onCanvas.every((count) => count > 20)).toBe(true);

  // From the menu: the heading's text has the keys while it's being edited.
  await chooseFromMenu(app, page, "File", "Save Version");
  const naming = page.getByRole("dialog", { name: "Save Version" });
  await naming.getByLabel("Version name").fill("With marks");
  await naming.getByRole("button", { name: "Save Version" }).click();
  await expect(naming).toHaveCount(0);

  // Its picture comes a moment after the version, drawn off screen from its own site.
  await left().getByRole("tab", { name: "Version History" }).click();
  const picture = versions().getByRole("listitem").filter({ hasText: "With marks" }).locator("img");
  await expect(picture).toHaveCount(1, { timeout: 60_000 });
  const src = (await picture.getAttribute("src")) ?? "";
  expect(await colourCounts(src, marks)).toEqual([0, 0]);
  // The canvas was left as it was: still selected.
  await expect(canvas.locator('.wf-outline[data-state="selected"]')).toHaveCount(1);
});

/**
 * The app opened again on the site, as after closing it, with `relaunch` (test.ts), on new user
 * data: what it shows of the site's versions can only come from the site file.
 */
async function reopen(
  relaunch: (options: { readonly freshUserData: true }) => Promise<{ readonly page: Page }>,
): Promise<void> {
  ({ page } = await relaunch({ freshUserData: true }));
  await left().getByRole("tab", { name: "Version History" }).click();
}

test("renames a version and keeps one Webforge saved, both there once the site opens again (#1484, #1494)", async ({
  app,
  relaunch,
}) => {
  // A version Webforge saved and one of the person's, in the file before it opens: the app closed
  // first, which the relaunch's own close then waits for.
  await app.close();
  const store = ProjectStore.open(sitePath);
  store.saveVersion("", "daily");
  store.saveVersion("Mine", "manual");
  store.close();
  // On new user data: the versions shown can only come from the site file.
  ({ page } = await relaunch({ freshUserData: true }));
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

  await reopen(relaunch);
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
  await reopen(relaunch);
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
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Delete Page",
    "The confirmation “Delete Page “About”?”",
  );
  await expect(aboutPage()).toHaveCount(0, UNTIL_SAVED);

  await left().getByRole("tab", { name: "Version History" }).click();
  await left().getByRole("button", { name: "Clean Up" }).click();
  await expect(page.getByText(/^Cleaned up: /)).toBeVisible();

  await page.locator(CANVAS_AREA).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(aboutPage()).toHaveCount(1);
});

test("previews a version in the browser as it was, the site as it is untouched (F-SITE-4)", async ({
  app,
}) => {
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
  await saveVersion(page, "With About");
  await right().getByRole("tab", { name: "Site" }).click();
  await page
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Actions for “About”" })
    .click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Delete Page",
    "The confirmation “Delete Page “About”?”",
  );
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

test("opens a version as a new site, as it was, the open one's file untouched (P5, #2751)", async ({
  app,
  folder,
}) => {
  const copy = join(folder, "Copy.wforge");
  await saveVersion(page, "Before the change");
  await app.evaluate(({ dialog }, filePath) => {
    Object.assign(dialog, { showSaveDialog: async () => ({ canceled: false, filePath }) });
  }, copy);
  await left().getByRole("tab", { name: "Version History" }).click();
  const version = versions().getByRole("listitem").filter({ hasText: "Before the change" });
  const reloaded = page.waitForEvent("load", { timeout: OPEN_WAIT });

  await version.getByRole("button", { name: "More for “Before the change”" }).click();
  await page.getByRole("menuitem", { name: "Open as New Site…" }).click();

  await reloaded;
  await waitForCanvas(page);
  await app.close();
  const [before, after] = [sitePath, copy].map((path) =>
    ProjectStore.open(path, { readOnly: true }),
  );
  if (before === undefined || after === undefined) throw new Error("A site didn't open");
  try {
    expect(after.readDocuments()).toEqual(before.readDocuments());
    expect(before.listVersions().map(({ name }) => name)).toContain("Before the change");
    // A site of its own, with none of the first one's versions.
    expect(after.listVersions()).toEqual([]);
  } finally {
    before.close();
    after.close();
  }
});
