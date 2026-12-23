import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NodeDoc } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { saveStatus } from "./save-status.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// An item of a component the site's list lacks (#2158), as a site made or changed in a newer
// version holds: the canvas shows Puck's stand-in in its place, named in words wherever the editor
// names it, never by its type; it can be selected, deleted and brought back whole; it is saved and
// opened again as it was; and an export leaves it out, naming its page in the report.

/** A type no version of the app has: the test fails if it shows. */
const MADE_UP = "MadeUpGallery";

/** The section, with values and an element in a slot, as only the newer version knows them. */
const UNKNOWN: NodeDoc = {
  type: MADE_UP,
  props: {
    id: "gallery",
    photos: 12,
    caption: "Our cakes",
    content: [{ type: "Heading", props: { id: "inside", text: "Inside the gallery" } }],
  },
};

let sitePath: string;

/** The test's app opens Rosa's Bakery, with {@link UNKNOWN} after its home page's sections. */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    sitePath = join(folder, "Rosa's Bakery.wforge");
    writeSite(sitePath, {
      name: "Rosa's Bakery",
      build: (site) => {
        site.pages[site.homePageId]?.doc.content.push(structuredClone(UNKNOWN));
      },
    });
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

/** The home page's sections, as the site's file holds them now. */
function savedHome(): readonly NodeDoc[] {
  const store = ProjectStore.open(sitePath, { readOnly: true });
  try {
    const site = store.readSite();
    return site.pages[site.homePageId]?.doc.content ?? [];
  } finally {
    store.close();
  }
}

test.describe("An item this version can't show", () => {
  test("is named in words, deleted and brought back whole, saved as it was, and left out of an export", async ({
    page: first,
    folder,
    relaunch,
  }) => {
    const { canvas, left, right } = editor(first);
    const standIn = canvas.getByText("This version of Webforge can’t show this item.");
    // What people can see, in the window and on the canvas: Puck's own outline names items by type,
    // but the app hides it (#274), so text read from the page would find the type there.
    const shownText = async (): Promise<string> =>
      `${await first.locator("body").innerText()}\n${await canvas.locator("body").innerText()}`;
    await expect(standIn).toBeVisible();
    await expect.poll(shownText).not.toContain(MADE_UP);

    // Layers names it in words, and so does the Edit panel once it is selected.
    await expect(await editor(first).layersRow("Item that can’t be shown")).toBeVisible();
    await clickOnCanvas(standIn);
    await expect(
      right.getByText(
        "This version of Webforge can’t show this item, so there’s nothing in it to edit.",
      ),
    ).toBeVisible();
    await expect.poll(shownText).not.toContain(MADE_UP);

    // Deleted, as one undo step named in words; the undo brings it back.
    await first.keyboard.press("Delete");
    await expect(standIn).toBeHidden();
    await expect(left.getByRole("treeitem", { name: /^Item that can’t be shown/ })).toBeHidden();
    await first.keyboard.press("ControlOrMeta+z");
    await expect(standIn).toBeVisible();

    // Saved with its values and its slot as they were, and opened again so.
    await expect(saveStatus(first)).toHaveText("Saved", { timeout: 15_000 });
    expect(savedHome().find((node) => node.props.id === UNKNOWN.props.id)).toEqual(UNKNOWN);
    const { app, page } = await relaunch();
    await expect(
      editor(page).canvas.getByText("This version of Webforge can’t show this item."),
    ).toBeVisible();

    // An export leaves it out, and its report says on which page.
    const exported = join(folder, "exported");
    await stubFileDialogs(app, exported);
    const report = await exportFromEditor(page);
    expect(report).toContain(
      "On “Home”, an item this version of Webforge can’t show was left out.",
    );
    const home = readFileSync(join(exported, "index.html"), "utf8");
    expect(home).not.toContain(MADE_UP);
    expect(home).not.toContain("Inside the gallery");
    expect(home).not.toContain("can’t show");
  });
});
