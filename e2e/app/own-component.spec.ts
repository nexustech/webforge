import { readFileSync } from "node:fs";
import { join } from "node:path";
import { testComponent } from "@webforge/model/testing";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { answerQuestion } from "./questions.js";
import { CANVAS_AREA, UNDO_STEP } from "./selectors.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// A section made for the site (C1, #2159), kept in its file's components part, whose code nobody
// has confirmed on this computer: the canvas shows a notice with its name in its place, Layers
// names it so, the Edit panel has its fields, which Undo takes back, and an export leaves it out,
// naming it and its page. A version saved before the site had it restores the site without it.
// One that's confirmed is drawn: own-component-canvas.spec.ts.

const PRICE_CARD = testComponent("pricecard0000000", {
  label: "Price card",
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Our price" },
});

/**
 * The test's app opens Rosa's Bakery, with a Price card after its home page's sections, and a
 * version, "Before the price card", saved with the same page but without the component.
 */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    const sitePath = join(folder, "Rosa's Bakery.wforge");
    writeSite(sitePath, {
      name: "Rosa's Bakery",
      build: (site, store) => {
        site.pages[site.homePageId]?.doc.content.push({
          type: PRICE_CARD.type,
          props: { id: "price", title: "Cakes from £10" },
        });
        store.saveSite(site);
        store.saveVersion("Before the price card", "manual");
        site.components[PRICE_CARD.id] = PRICE_CARD;
      },
    });
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

test.describe("A section made for the site, its code not confirmed", () => {
  test("shows its name in its place, has its fields, and is left out of an export, named", async ({
    app,
    page,
    folder,
  }) => {
    const { canvas, right } = editor(page);
    const notice = canvas.getByText(
      "You haven’t chosen to keep the code in “Price card”, so it isn’t shown.",
    );
    await expect(notice).toBeVisible();
    await expect(await editor(page).layersRow("Price card")).toBeVisible();

    // Selected, the Edit panel has its own fields, with its values.
    await clickOnCanvas(notice);
    await expect(right.getByLabel("Title")).toHaveValue("Cakes from £10");

    // An export asks about its code first, as for any other (C5). Without it, the export leaves the
    // section out, and its report names it, its page and why.
    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    const report = await exportFromEditor(page, undefined, "Leave it out");
    expect(report).toContain(
      "On “Home”, “Price card” was left out: you haven’t chosen to keep its code.",
    );
    const home = readFileSync(join(exported, "index.html"), "utf8");
    expect(home).not.toContain("Cakes from");
    expect(home).not.toContain("keep the code");
  });

  test("takes an edit of its fields back with Undo, and goes with a version saved before it", async ({
    page,
  }) => {
    const { canvas, left, right } = editor(page);
    const notice = canvas.getByText(
      "You haven’t chosen to keep the code in “Price card”, so it isn’t shown.",
    );
    await clickOnCanvas(notice);
    const title = right.getByLabel("Title");
    await title.fill("Cakes from £12");
    // Not left with Tab: on macOS the focus goes round to New Site, whose tooltip then covers the
    // Undo History tab (#2834).
    await title.blur();
    // The edit reached the document: it's a step of its own, the newest, in Undo History.
    await left.getByRole("tab", { name: "Undo History" }).click();
    const current = page.locator(`${UNDO_STEP}[aria-current="step"]`);
    await expect(current).toContainText("Price card");
    await page.locator(CANVAS_AREA).focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(title).toHaveValue("Cakes from £10");
    await expect(current).toHaveText("Opened page");

    // A version from before the site had it: its section is one this version can't show.
    await left.getByRole("tab", { name: "Version History" }).click();
    const versions = page.getByRole("list", { name: "Versions" });
    await versions.getByRole("button", { name: "More for “Before the price card”" }).click();
    await page.getByRole("menuitem", { name: "Restore…" }).click();
    await answerQuestion(
      page.getByRole("alertdialog"),
      "Restore Version",
      "The question to restore the version",
    );
    await expect(canvas.getByText("This version of Webforge can’t show this item.")).toBeVisible();
    await expect(notice).toHaveCount(0);

    // Undo puts the site, and its own section, back.
    await page.locator(CANVAS_AREA).focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(notice).toBeVisible();
  });
});
