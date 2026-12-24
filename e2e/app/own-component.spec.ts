import { readFileSync } from "node:fs";
import { join } from "node:path";
import { testComponent } from "@webforge/model/testing";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// A section made for the site (C1, #2159), kept in its file's components part, which nothing
// draws yet (C4 will): the canvas shows a notice with its name in its place, Layers names it so,
// the Edit panel has its fields, and an export leaves it out, naming it and its page.

const PRICE_CARD = testComponent("pricecard0000000", {
  label: "Price card",
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Our price" },
});

/** The test's app opens Rosa's Bakery, with a Price card after its home page's sections. */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    const sitePath = join(folder, "Rosa's Bakery.wforge");
    writeSite(sitePath, {
      name: "Rosa's Bakery",
      build: (site) => {
        site.components[PRICE_CARD.id] = PRICE_CARD;
        site.pages[site.homePageId]?.doc.content.push({
          type: PRICE_CARD.type,
          props: { id: "price", title: "Cakes from £10" },
        });
      },
    });
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

test.describe("A section made for the site, not ready to show yet", () => {
  test("shows its name in its place, has its fields, and is left out of an export, named", async ({
    app,
    page,
    folder,
  }) => {
    const { canvas, right } = editor(page);
    const notice = canvas.getByText("“Price card” isn’t ready to show yet.");
    await expect(notice).toBeVisible();
    await expect(await editor(page).layersRow("Price card")).toBeVisible();

    // Selected, the Edit panel has its own fields, with its values.
    await clickOnCanvas(notice);
    await expect(right.getByLabel("Title")).toHaveValue("Cakes from £10");

    // An export leaves it out, and its report names it and its page.
    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    const report = await exportFromEditor(page);
    expect(report).toContain(
      "On “Home”, “Price card” isn’t ready to show yet, so it was left out.",
    );
    const home = readFileSync(join(exported, "index.html"), "utf8");
    expect(home).not.toContain("Cakes from");
    expect(home).not.toContain("ready to show");
  });
});
