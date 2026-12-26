import { existsSync } from "node:fs";
import { join } from "node:path";
import type { MediaId } from "@webforge/model";
import { blackPng } from "@webforge/test-utils";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion } from "./questions.js";
import {
  beginExport,
  exportFromEditor,
  openPreview,
  previewAddress,
  stubFileDialogs,
} from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// An image taller than a WebP can be (#2851, #2859): the preview, a page being saved and an export
// each name it as Media does and say what to do, and cropping it, as they say, mends all three.

/** The fixture (test.ts), its app opening a site whose Hero shows a very tall screenshot. */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    const path = join(folder, "Tall.wforge");
    writeSite(path, {
      name: "Tall",
      build: (site, store) => {
        site.settings.general.language = "en-GB";
        const id = "menu" as MediaId;
        const size = { width: 640, height: 20_000 };
        const { hash } = store.putAsset({
          mediaId: id,
          data: blackPng(size.width, size.height),
          mime: "image/png",
          originalName: "Full menu.png",
          ...size,
        });
        site.media = {
          [id]: {
            id,
            hash,
            name: "full-menu",
            fileName: "Full menu.png",
            kind: "image",
            mimeType: "image/png",
            alt: "Our full menu",
            ...size,
          },
        };
        const home = site.pages[site.homePageId];
        if (home === undefined) throw new Error("no home page");
        home.doc.content = [
          { type: "Hero", props: { id: "hero", title: "Our menu", image: { mediaId: id } } },
        ];
      },
    });
    await use({ ...launch, args: [...(launch.args ?? []), path] });
  },
});

test("names an image too tall to publish wherever it stops the site, until it's cropped", async ({
  app,
  page,
  context,
  folder,
}) => {
  // The preview, a saved page and two exports, each a build.
  test.slow();
  const url = await previewAddress(app, page);
  const site = await context.newPage();
  await openPreview(site, url);
  await expect(site.locator("body")).toContainText(
    "The preview can't be shown: the image “Full menu.png” is too tall. An image can be up to 16,383 pixels tall.",
  );
  // The same at once when reloaded with nothing changed.
  await site.reload();
  await expect(site.locator("body")).toContainText("“Full menu.png” is too tall");

  const picture = join(folder, "Home.png");
  await stubFileDialogs(app, picture);
  await chooseFromMenu(app, page, "File", "Save Page as Image");
  await expect(
    page.getByText("The page can't be saved: the image “Full menu.png” is too tall."),
  ).toBeVisible({ timeout: 60_000 });
  expect(existsSync(picture)).toBe(false);

  const exported = join(folder, "exported");
  await stubFileDialogs(app, exported);
  await beginExport(page);
  await expect(
    page.getByText("The image “Full menu.png” can't be exported: it's too tall."),
  ).toBeVisible({ timeout: 60_000 });
  expect(existsSync(exported)).toBe(false);

  // Cropped, as each of them says: a reload shows the page, and the site exports.
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  await panel.getByRole("button", { name: "Full menu.png" }).click();
  await panel.getByRole("radio", { name: "Square" }).click();
  await expect(async () => {
    await site.reload();
    await expect(site.locator("h1")).toHaveText("Our menu", { timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
  expect(await exportFromEditor(page, 60_000)).toContain("Saved in the folder “exported”.");
});

test("names an image too tall in a version, which restored and cropped can be previewed (#2882)", async ({
  app,
  page,
  context,
}) => {
  test.slow();
  await page.keyboard.press("ControlOrMeta+Alt+s");
  const naming = page.getByRole("dialog", { name: "Save Version" });
  await naming.getByLabel("Version name").fill("Before the crop");
  await naming.getByRole("button", { name: "Save Version" }).click();
  await expect(naming).toBeHidden();
  const crop = async () => {
    await page.getByRole("tab", { name: "Media" }).click();
    const panel = page.getByRole("region", { name: "Media" });
    await panel.getByRole("button", { name: "Full menu.png" }).click();
    await panel.getByRole("radio", { name: "Square" }).click();
  };
  // Cropped in the site, which changes nothing in the version.
  await crop();
  await page.getByRole("tab", { name: "Version History" }).click();
  const more = page.getByRole("button", { name: "More for “Before the crop”" });
  await more.click();
  await page.getByRole("menuitem", { name: "Preview" }).click();
  await expect(
    page.getByText(
      "This version can't be previewed: the image “Full menu.png” is too tall. An image can be up to 16,383 pixels tall. Restore the version, then crop the image in Media, or replace it with a shorter one.",
    ),
  ).toBeVisible({ timeout: 60_000 });

  // As it says.
  await more.click();
  await page.getByRole("menuitem", { name: "Restore…" }).click();
  await answerQuestion(
    page.getByRole("alertdialog"),
    "Restore Version",
    "The question to restore the version",
  );
  await expect(page.getByText("Restored “Before the crop”.")).toBeVisible({ timeout: 30_000 });
  await crop();
  const site = await context.newPage();
  await openPreview(site, await previewAddress(app, page));
  await expect(site.locator("h1")).toHaveText("Our menu", { timeout: 60_000 });
});

test("keeps a page already open while the image is too tall, then follows the editor again", async ({
  app,
  page,
  context,
}) => {
  test.slow();
  const url = await previewAddress(app, page);
  await page.getByRole("tab", { name: "Media" }).click();
  const panel = page.getByRole("region", { name: "Media" });
  await panel.getByRole("button", { name: "Full menu.png" }).click();
  await panel.getByRole("radio", { name: "Square" }).click();
  // It works, cropped, and the browser shows it.
  const status = async () => (await context.request.get(url)).status();
  await expect.poll(status, { timeout: 60_000 }).toBe(200);
  const site = await context.newPage();
  const connected = site.waitForResponse(/__webforge\/events/);
  await openPreview(site, url);
  await connected;
  await expect(site.locator("h1")).toHaveText("Our menu");

  // Too tall again: the page open stays, wherever the editor goes, while one asked for says why.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(status, { timeout: 60_000 }).toBe(503);
  const shown = page.getByRole("combobox", { name: "Page shown" });
  await shown.selectOption({ label: "Page not found" });
  await site.waitForTimeout(1_500);
  await expect(site).toHaveURL(/\/index\.html$/);
  await expect(site.locator("h1")).toHaveText("Our menu");

  // Cropped again, in Media, as Redo would take the editor back to the page it was first done on:
  // the browser goes where the editor is, with nothing pressed in it.
  await panel.getByRole("radio", { name: "Square" }).click();
  await expect(site).toHaveURL(/\/404\.html$/, { timeout: 60_000 });
  await expect(site).toHaveTitle(/^Page not found/);
});
