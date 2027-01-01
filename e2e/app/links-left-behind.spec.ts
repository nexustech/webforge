import type { Page } from "@playwright/test";
import type { PageId, SiteDoc } from "@webforge/model";
import { clickOnCanvas } from "./canvas-click.js";
import { dontPublish } from "./dont-publish.js";
import { editor } from "./editor.js";
import { expect, test } from "./test.js";

// The links a step leaves behind (#2873), in the window: the notice on the canvas's own delete and
// on Don't Publish, which stays where a delete's goes, and closes with the step. Its words, and
// every other way to it, are in `lost-links-notice.test.ts`.

/** A section with the anchor *prices*, and a button to it on the page and on About. */
const linkedSite = (site: SiteDoc) => {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const button = (id: string) => ({
    type: "Button",
    props: {
      id,
      label: "See prices",
      link: { kind: "page", pageId: site.homePageId, anchor: "prices" },
    },
  });
  const about = "page-about" as PageId;
  site.pages[about] = {
    ...structuredClone(home),
    id: about,
    slug: "about",
    title: "About",
    doc: { root: { props: {} }, content: [button("about-button")] },
  };
  site.pageOrder.splice(1, 0, about);
  home.title = "Home";
  home.doc.content.unshift(
    {
      type: "Section",
      props: {
        id: "prices",
        advanced: { anchorId: "prices" },
        content: [{ type: "Heading", props: { id: "title", text: "Prices" } }],
      },
    },
    button("home-button"),
  );
};

test.use({ siteFile: { name: "Left behind", build: linkedSite } });

const SAID =
  "2 links no longer go to the right place, from “Home” and “About”. Site Check lists them under";
const notices = (page: Page) => page.locator("[data-sonner-toast]");

test("a linked section deleted on the canvas: said with Undo, and until the links are mended", async ({
  page,
}) => {
  const { canvas, selectSection } = editor(page);
  const notice = notices(page).filter({ hasText: "Deleted Section" });
  await selectSection();
  await page.keyboard.press("Delete");
  await expect(notice).toContainText(`${SAID} Broken links.`);
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(notice).toHaveCount(0);
  await expect(canvas.getByText("Prices", { exact: true })).toBeVisible();

  await selectSection();
  await page.keyboard.press("Delete");
  await expect(notice).toContainText(SAID);
  // One of the two links deleted: that step's own notice comes and goes, and this one stays, with
  // the link that's left and no Undo, which would take that step too.
  await clickOnCanvas(canvas.locator(".site-button").first());
  await page.keyboard.press("Delete");
  const other = notices(page).filter({ hasText: "Deleted Button" });
  await expect(other).toBeVisible();
  await expect(other).toHaveCount(0, { timeout: 15_000 });
  await expect(notice).toContainText("1 link no longer goes to the right place, from “About”.");
  await expect(notice.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("one set to Don't Publish: said until that's undone, or it's closed", async ({ page }) => {
  const { left } = editor(page);
  const notice = notices(page).filter({ hasText: SAID });
  await left.getByRole("tab", { name: "Layers", exact: true }).click();
  await dontPublish(page, "Section");
  await expect(notice).toContainText(`${SAID} Links to sections that aren't published.`);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(notice).toHaveCount(0);

  await dontPublish(page, "Section");
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
});
