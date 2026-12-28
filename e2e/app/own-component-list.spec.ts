import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { teamComponent, testNode } from "@webforge/model/testing";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { narrowestColumn, openBothColumns, scrollingSideways, sizeWindow } from "./fits.js";
import { trustSources } from "./own-components.js";
import { answerQuestion } from "./questions.js";
import { saveStatus } from "./save-status.js";
import { addShopPicture } from "./shop-front.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, type SiteFile, test } from "./test.js";

// The items of a list of the site's own component (#2942): each one's picture, link and rich text
// is edited in its row in the Edit panel, drawn on the canvas, and in the website.

const STORED = teamComponent({ name: "", bio: "" });
const DESCRIPTOR = { ...STORED.descriptor, defaults: { members: [] } };
/** Its source says of itself what the site keeps of it, or main doesn't draw it. */
const TEAM = {
  ...STORED,
  descriptor: DESCRIPTOR,
  source: `
import { defineCustomComponent, Link, Picture, RichText } from "@webforge/component";
export default defineCustomComponent({
  ...${JSON.stringify(DESCRIPTOR)},
  render: ({ members }) => (
    <ul className="grid gap-4 p-24">
      {members.map((member) => (
        <li key={member.id}>
          <h2>{member.name}</h2>
          <Picture value={member.photo} className="h-40 w-40 object-cover" />
          <RichText value={member.bio} />
          <Link value={member.more}>About {member.name}</Link>
        </li>
      ))}
    </ul>
  ),
});
`,
};

/** A site with the list on its Home page, and `more` on its element: marks on its texts, say. */
const siteWith = (more: Readonly<Record<string, unknown>> = {}): SiteFile => ({
  name: "Rosa's Bakery",
  build: (site, store) => {
    addShopPicture(site, store);
    site.components[TEAM.id] = TEAM;
    site.pages[site.homePageId]?.doc.content.unshift(
      testNode(TEAM.type, "team", {
        members: [
          { id: "rosa", name: "Rosa", bio: "<p>Up at four</p>" },
          { id: "tom", name: "Tom", bio: "<p>Makes cakes from £45</p>" },
        ],
        ...more,
      }),
    );
  },
});

test.use({ siteFile: siteWith() });

/** The app opened again with the list's code kept: until then its section isn't drawn or published. */
async function kept<Opened>(page: Page, relaunch: () => Promise<Opened>): Promise<Opened> {
  await expect(
    editor(page).canvas.getByText("keep the code in “Team cards”").first(),
  ).toBeVisible();
  await trustSources(page, [TEAM.source]);
  return relaunch();
}

test("an item's picture, link and words are edited in its row, undone, saved and exported", async ({
  page,
  relaunch,
  folder,
}) => {
  test.slow();
  const { page: first } = await kept(page, relaunch);
  const { canvas, right, undoSteps } = editor(first);
  const open = async (within = right) => {
    await within.getByRole("button", { name: "Rosa", exact: true }).click();
  };
  await clickOnCanvas(canvas.getByRole("heading", { name: "Rosa", exact: true }));
  await open();

  await right.getByRole("button", { name: "Photo Choose an Image…" }).click();
  await first.getByRole("option", { name: "Shop front.jpg" }).dblclick();
  await expect(canvas.getByRole("img", { name: "Our shop front" })).toBeVisible();

  await right.getByRole("button", { name: "More Add Link…" }).click();
  const dialog = first.getByRole("dialog", { name: "Link" });
  await dialog.getByRole("radio", { name: "Web address", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Web address" }).fill("rosa.example");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(canvas.getByRole("link", { name: "About Rosa" })).toBeVisible();
  await expect(canvas.getByRole("link", { name: "About Tom" })).toHaveCount(0);

  const bio = right.getByRole("textbox", { name: "Bio" });
  await bio.click();
  await first.keyboard.press("ControlOrMeta+a");
  await right.getByRole("button", { name: "Bold" }).click();
  await expect(canvas.locator("strong", { hasText: "Up at four" })).toBeVisible();

  // Each is a step of its own, named by the item and its field, and undone alone.
  await editor(first).left.getByRole("tab", { name: "Undo History" }).click();
  for (const label of ["Changed Member photo", "Changed Member more", "Edited Member bio"]) {
    await expect(undoSteps.filter({ hasText: label })).toHaveCount(1);
  }
  const undo = first.getByRole("button", { name: /^Undo/ }).first();
  await undo.click();
  await expect(canvas.locator("strong", { hasText: "Up at four" })).toHaveCount(0);
  await expect(canvas.getByRole("link", { name: "About Rosa" })).toBeVisible();
  await first.getByRole("button", { name: /^Redo/ }).first().click();
  await expect(canvas.locator("strong", { hasText: "Up at four" })).toBeVisible();

  await expect(saveStatus(first)).toHaveText("Saved", { timeout: 30_000 });
  const { app, page: again } = await relaunch();
  const later = editor(again);
  await expect(later.canvas.getByRole("img", { name: "Our shop front" })).toBeVisible();
  const exported = join(folder, "exported");
  await stubFileDialogs(app, exported);
  await exportFromEditor(again, 60_000);
  const html = readFileSync(join(exported, "index.html"), "utf8");
  expect(html).toMatch(/<img [^>]*alt="Our shop front"/);
  expect(html).toMatch(/<a [^>]*href="https:\/\/rosa\.example"[^>]*>\s*About Rosa/);
  expect(html).toMatch(/<strong>\s*Up at four\s*<\/strong>/);

  // Deleted from Media, which counts it as placed: the row says so, and another can be chosen.
  await clickOnCanvas(later.canvas.getByRole("heading", { name: "Rosa", exact: true }));
  await again.getByRole("tab", { name: "Media" }).click();
  const media = again.getByRole("region", { name: "Media" });
  await media.getByRole("button", { name: "Shop front.jpg" }).click();
  await media.getByRole("button", { name: "Delete" }).click();
  const warning = again.getByRole("alertdialog");
  await expect(warning).toContainText("It's used on 1 page.");
  await answerQuestion(warning, "Delete", "The confirmation to delete “Shop front.jpg”");
  await expect(later.canvas.getByRole("img", { name: "Our shop front" })).toHaveCount(0);
  await again.getByRole("tab", { name: "Edit", exact: true }).click();
  await open(later.right);
  await expect(later.right.getByText("This image is no longer in Media.")).toBeVisible();
  await expect(later.right.getByRole("button", { name: "Photo Change Image…" })).toBeVisible();
});

test("an open row fits the Edit panel at its narrowest, at every size of window and text", async ({
  page,
  relaunch,
}) => {
  test.slow();
  const { app, page: again } = await kept(page, relaunch);
  const { canvas, right } = editor(again);
  await clickOnCanvas(canvas.getByRole("heading", { name: "Rosa", exact: true }));
  await right.getByRole("button", { name: "Rosa", exact: true }).click();
  for (const [width, height] of [
    [960, 600],
    [1366, 768],
  ] as const) {
    for (const zoom of [1, 1.25, 1.5]) {
      await sizeWindow(app, again, { width, height, zoom });
      await openBothColumns(again);
      await narrowestColumn(again, "right");
      const at = `${width} × ${height}, text at ${zoom * 100}%`;
      expect(await scrollingSideways(right), at).toEqual([]);
      for (const name of ["Photo Choose an Image…", "More Add Link…"]) {
        const button = right.getByRole("button", { name });
        await button.scrollIntoViewIfNeeded();
        await expect(button, at).toBeInViewport({ ratio: 1 });
      }
      const last = right.getByRole("radio", { name: "Align right" });
      await last.scrollIntoViewIfNeeded();
      await expect(last, at).toBeInViewport({ ratio: 1 });
    }
  }
});

test.describe("a made-up detail in an item", () => {
  test.use({ siteFile: siteWith({ examples: { "members.tom.bio": true } }) });

  test("is found by Site Check, which opens its row, and is confirmed there", async ({
    page,
    relaunch,
  }) => {
    const { page: again } = await kept(page, relaunch);
    const { canvas, drawer, right } = editor(again);
    await again.getByRole("button", { name: "Show or Hide Bottom Panel" }).click();
    const examples = drawer.locator('[data-rule="sampleDetails"]');
    await expect(examples).toContainText("£45 looks like an example");
    // With its list's group folded, and from another tab of the same column: the Edit panel comes
    // to the front, unfolds the group and opens the row.
    await clickOnCanvas(canvas.getByRole("heading", { name: "Rosa", exact: true }));
    await right.getByRole("button", { name: "Items", exact: true }).click();
    await expect(right.getByRole("button", { name: "Tom", exact: true })).toHaveCount(0);
    await again.getByRole("tab", { name: "Media" }).click();
    await examples.getByRole("button", { name: /^Show Member “Tom” in Team cards on / }).click();
    await expect(right.getByRole("textbox", { name: "Bio" })).toHaveText("Makes cakes from £45");
    await expect(right.getByLabel("Name")).toHaveValue("Tom");

    await examples.getByRole("button", { name: /^This is correct/i }).click();
    await expect(drawer.getByText("£45 looks like an example")).toHaveCount(0);
  });
});
