import { existsSync } from "node:fs";
import { join } from "node:path";
import type { MediaId } from "@webforge/model";
import { blackPng } from "@webforge/test-utils";
import { chooseFromMenu } from "./menus.js";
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
