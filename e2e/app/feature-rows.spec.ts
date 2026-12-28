import type { Page } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { featureRows, rowsSection } from "../feature-rows.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { addShopPicture } from "./shop-front.js";
import { expect, type SiteFile, test } from "./test.js";

// Features in rows on the canvas (#1635), where each row is inside Puck's wrapper: the images take
// turns as on the site (export/feature-rows.spec.ts), the Edit panel's switch swaps them, and until
// a feature has an image each shows a place for one.

/** A site whose home page has one Features section in rows, `images` saying which have an image. */
const rows = (images: readonly boolean[]): SiteFile => ({
  name: "Rows",
  build: (site, store) => {
    addShopPicture(site, store);
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [rowsSection("What we do", images)];
  },
});

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
});

/** Each row's side on the canvas, once its styles are there. */
const sides = async () => (await featureRows(editor(page).canvas))["What we do"]?.sides;

test.describe(() => {
  test.use({ siteFile: rows([true, false, true, true]) });

  test("draws the images in turns, and swaps them with the switch, as one step", async () => {
    await expect.poll(sides).toEqual(["left", "none", "right", "left"]);

    const { left, right, undoSteps } = editor(page);
    await left.getByRole("treeitem", { name: /^Features/ }).click();
    await right.getByRole("tab", { name: "Style", exact: true }).click();
    await right.getByLabel("First image on the right", { exact: true }).click();
    await expect.poll(sides).toEqual(["right", "none", "left", "right"]);

    await left.getByRole("tab", { name: "Undo History", exact: true }).click();
    await expect(undoSteps.first()).toHaveText("Changed Features first image on the right");

    // One frame for every row.
    await right.getByLabel("Frame", { exact: true }).selectOption("phone");
    await expect(editor(page).canvas.locator(".site-feature .border-10")).toHaveCount(3);
    await expect.poll(sides).toEqual(["right", "none", "left", "right"]);

    // Neither does anything in another layout, so neither is offered.
    await right.getByLabel("Layout", { exact: true }).selectOption("cards");
    await expect(right.getByLabel("Frame", { exact: true })).toHaveCount(0);
    await expect(right.getByLabel("First image on the right", { exact: true })).toHaveCount(0);
    await expect(editor(page).canvas.locator(".site-feature img")).toHaveCount(0);
  });
});

test.describe(() => {
  test.use({ siteFile: rows([false, false, false]) });

  test("shows a place for each image until a feature has one, then only the images", async () => {
    await expect.poll(sides).toEqual(["left", "right", "left"]);
    const { canvas } = editor(page);
    const hint = canvas.getByText("No image yet: choose one in the Edit panel");
    await expect(hint).toHaveCount(3);

    await canvas.getByText("Geschwindigkeitsbegrenzung 2").click();
    await page.getByRole("button", { name: "Image Choose an image…" }).click();
    await page.keyboard.type("shop front");
    await page.keyboard.press("Enter");

    await expect.poll(sides).toEqual(["none", "left", "none"]);
    await expect(hint.filter({ visible: true })).toHaveCount(0);
  });
});

test.describe(() => {
  const site = rows([false, false]);
  test.use({
    siteFile: {
      ...site,
      build: (doc, store) => {
        site.build(doc, store);
        const [section] = doc.pages[doc.homePageId]?.doc.content ?? [];
        for (const feature of (section?.props.items ?? []) as NodeDoc[]) {
          feature.props.title = "Geschwindigkeitsbegrenzungsverordnung";
        }
      },
    },
  });

  test("breaks a long word beside a place for an image, on Mobile", async () => {
    const { canvas } = editor(page);
    await page.getByRole("radio", { name: "Mobile" }).click();
    await expect.poll(sides).toEqual(["above", "above"]);
    expect((await featureRows(canvas))["What we do"]?.faults).toEqual([]);
  });
});
