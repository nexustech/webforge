import { editor } from "./editor.js";
import { expect, test } from "./test.js";

// The year a published site shows (F-CM-8, 4.5): `{year}` is filled in when the site is built, so
// once the year has turned, Site Check tips to publish again, from when the site's file says it
// last went live, and its Fix opens Publish.

const lastYear = new Date().getFullYear() - 1;

// The fixture's site file (test.ts): Rosa's Bakery, its copyright line showing `{year}`.
test.use({
  siteFile: {
    name: "Rosa's Bakery",
    build: (site, store) => {
      site.pages[site.homePageId]?.doc.content.push({
        type: "Text",
        props: { id: "copyright", text: "<p>© {year} Rosa's Bakery</p>" },
      });
      // Published in the summer of last year, as the site's file records it.
      store.writeMeta("lastPublishedAt", `${lastYear}-07-01T12:00:00.000Z`);
    },
  },
});

test("tips to publish again when the published site shows last year, and opens Publish", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Show or Hide Bottom Panel" }).click();
  const tip = editor(page).drawer.locator('[data-rule="outdatedYear"]');

  await expect(tip).toHaveAttribute("data-status", "warn");
  await expect(tip.getByText(`Shows ${lastYear}`)).toBeVisible();
  await tip.getByRole("button", { name: "Fix" }).click();
  await expect(page.getByRole("dialog", { name: "Publish" })).toBeVisible();
});
