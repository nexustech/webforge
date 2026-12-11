import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { ACTION_BAR_ACTION, COMPONENT, RICH_TEXT } from "@webforge/engine/puck-dom";
import { createSite, type MediaId } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { clickOnCanvas } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { removeWhenFree } from "./launch.js";
import { chooseFromMenu, hasMenuItem } from "./menus.js";
import { expect, test as fixture } from "./test.js";

// Design | Content (M3, 1.10): switching is instant, locks the layout in Content mode and is
// remembered with the site. Simple | Advanced is a per-person preference.

const canvas = (page: Page) => editor(page).canvas;
const modeButton = (page: Page, name: "Design" | "Content") =>
  page.getByRole("radio", { name, exact: true });
/** A button of Puck's action bar on the selected element, drawn inside the canvas frame. */
const action = (page: Page, title: "Duplicate" | "Delete") =>
  canvas(page)
    .locator(ACTION_BAR_ACTION)
    .and(canvas(page).getByRole("button", { name: title, exact: true }));

/** Selects the starter heading, so Puck shows its action bar for it. */
async function selectHeading(page: Page): Promise<void> {
  await clickOnCanvas(canvas(page).locator("h1"));
  await expect(action(page, "Duplicate")).toBeVisible();
}

/**
 * Writes Content in `dir`, a site with a photo in Media and, on its home page, a Hero, a Text and
 * an FAQ of one question: its path.
 */
function writeContentSite(dir: string): string {
  const sitePath = join(dir, "Content.wforge");
  const store = ProjectStore.create(sitePath, { name: "Content" });
  const { hash } = store.putAsset({
    mediaId: "shop",
    data: heroPhoto(),
    mime: "image/jpeg",
    width: 1600,
    height: 1000,
    originalName: "Shop front.jpg",
  });
  const site = createSite({
    name: "Content",
    language: "en-GB",
    homeTitle: "Home",
    notFoundTitle: "Page not found",
  });
  site.media = {
    ["shop" as MediaId]: {
      id: "shop" as MediaId,
      hash,
      name: "shop-front",
      fileName: "Shop front.jpg",
      kind: "image",
      mimeType: "image/jpeg",
      width: 1600,
      height: 1000,
      alt: "Our shop front",
    },
  };
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = [
    { type: "Hero", props: { id: "hero", title: "Fresh bread", buttonLabel: "Visit us" } },
    { type: "Text", props: { id: "text", text: "<p>We bake every day.</p>" } },
    {
      type: "Faq",
      props: {
        id: "faq",
        title: "Questions",
        items: [
          {
            type: "FaqItem",
            props: { id: "q1", question: "Open on Sunday?", answer: "<p>No</p>" },
          },
        ],
      },
    },
  ];
  store.saveSite(site);
  store.close();
  return sitePath;
}

/**
 * The fixture (test.ts), each test given a folder of its own holding Modes, a new, empty site, and
 * Content when `opens` names it, removed after the app has closed. The app opens the site `opens`
 * names, as a double-click on its file does, so a relaunch opens it again.
 */
const test = fixture.extend<{ readonly opens: "Modes" | "Content" }>({
  opens: ["Modes", { option: true }],
  launch: async ({ launch, opens }, use) => {
    const dir = mkdtempSync(join(tmpdir(), "webforge-modes-"));
    try {
      const modes = join(dir, "Modes.wforge");
      ProjectStore.create(modes, { name: "Modes" }).close();
      const sitePath = opens === "Content" ? writeContentSite(dir) : modes;
      await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
    } finally {
      void removeWhenFree(dir);
    }
  },
});

test.describe("editor modes", () => {
  test("switches to Content mode without a reload, locking the layout, and remembers it", async ({
    page: opened,
    relaunch,
  }) => {
    let page = opened;
    await expect(modeButton(page, "Design")).toHaveAttribute("data-state", "on");
    await selectHeading(page);
    await expect(action(page, "Delete")).toBeVisible();

    await modeButton(page, "Content").click();

    await expect(modeButton(page, "Content")).toHaveAttribute("data-state", "on");
    // Same page, no reload: the heading is still on the canvas; deleting and duplicating are off.
    await expect(canvas(page).locator("h1")).toBeVisible();
    await expect(action(page, "Delete")).toHaveCount(0);

    ({ page } = await relaunch());

    await expect(modeButton(page, "Content")).toHaveAttribute("data-state", "on");
  });

  test("keeps text editable in Content mode and locks styles and layout, then unlocks (1.26)", async ({
    app,
    page,
  }) => {
    const edit = page.getByRole("region", { name: "Right panels" });
    const tabs = () => edit.getByRole("tablist", { name: "Edit panel" }).getByRole("tab");
    await selectHeading(page);
    await expect(tabs()).toHaveText(["Content", "Style"]);

    await modeButton(page, "Content").click();
    // Styles are locked: the Edit panel keeps its Content tab only.
    await expect(tabs()).toHaveText(["Content"]);
    // Text stays editable.
    const text = edit.getByRole("textbox", { name: "Text" });
    await text.fill("Fresh bread daily");
    await text.blur();
    await expect(canvas(page).locator("h1")).toHaveText("Fresh bread daily");
    // Pasting text works too; only pasting elements is locked.
    await app.evaluate(({ clipboard }) => clipboard.writeText("Cakes to order"));
    await text.focus();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+v");
    await text.blur();
    await expect(canvas(page).locator("h1")).toHaveText("Cakes to order");
    // The layout is locked: Delete and Duplicate do nothing, and the Add panel is gone.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Delete");
    await page.keyboard.press("ControlOrMeta+d");
    await expect(canvas(page).locator("h1")).toHaveCount(1);
    await expect(
      page.getByRole("region", { name: "Left panels" }).getByRole("tab", { name: "Add" }),
    ).toHaveCount(0);

    await modeButton(page, "Design").click();
    await selectHeading(page);
    await expect(tabs()).toHaveText(["Content", "Style"]);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("ControlOrMeta+d");
    await expect(canvas(page).locator("h1")).toHaveCount(2);
  });

  test.describe(() => {
    test.use({ opens: "Content" });

    test("edits text, typed and pasted, in Content mode (1.26)", async ({ app, page }) => {
      const frame = canvas(page);
      await modeButton(page, "Content").click();

      // Rich text on the canvas: typed, then pasted as plain text and as HTML (kept to the site's
      // formatting).
      const text = frame.locator(".site-text");
      await text.getByText("We bake every day.").click();
      await placeCaret(text.locator(RICH_TEXT), "end");
      await page.keyboard.type(" Fresh");
      await app.evaluate(({ clipboard }) => clipboard.writeText(" every morning."));
      await page.keyboard.press("ControlOrMeta+v");
      await app.evaluate(({ clipboard, ClipboardItem }) =>
        clipboard.write([
          new ClipboardItem({
            "text/html": new Blob(["<p> <b>Warm</b> loaves.</p>"], { type: "text/html" }),
            "text/plain": new Blob([" Warm loaves."], { type: "text/plain" }),
          }),
        ]),
      );
      await page.keyboard.press("ControlOrMeta+v");
      await expect(text).toContainText("We bake every day. Fresh every morning.");
      await expect(text).toContainText("Warm loaves.");
      await expect(text.locator("strong, b")).toHaveText("Warm");

      // Only dragging is off: no element on the canvas says it is disabled, but the Hero's button,
      // as it has no link yet (#1256).
      await expect(frame.locator(COMPONENT).first()).toBeVisible();
      await expect(frame.locator("[aria-disabled='true']:not(.btn-disabled)")).toHaveCount(0);
    });

    test("swaps an image, sets a link and adds a list item in Content mode (1.26)", async ({
      page,
    }) => {
      const frame = canvas(page);
      const edit = page.getByRole("region", { name: "Right panels" });
      await modeButton(page, "Content").click();

      // An image swapped, and a link set, on the Hero.
      await clickOnCanvas(frame.locator("h1"));
      await page.getByRole("button", { name: "Image Choose an image…" }).click();
      await page.getByRole("option", { name: "Shop front.jpg" }).dblclick();
      await expect(frame.locator(".site-hero img")).toHaveAttribute("alt", "Our shop front");
      // The first button's link: the Hero has a second button's too (HH-5).
      await edit
        .locator('[data-field="buttonLink"]')
        .getByRole("button", { name: "Add Link…" })
        .click();
      const dialog = page.getByRole("dialog", { name: "Link" });
      await dialog.getByRole("radio", { name: "Web address" }).click();
      await dialog.getByRole("textbox", { name: "Web address" }).fill("book.example");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(edit.getByText("https://book.example")).toBeVisible();
      await expect(frame.locator(".site-hero a.btn")).toHaveText("Visit us");

      // A list item added to the FAQ, selected in Layers: on Linux CI a click on its title, straight
      // after the link's save, landed on the question under it (#2130, #2263), as the canvas moved a
      // few ms after it held still (#2275). This step is about adding the item, not that click.
      const left = page.getByRole("region", { name: "Left panels" });
      await left.getByRole("tab", { name: "Layers", exact: true }).click();
      await left.getByRole("treeitem", { name: /^FAQ/ }).click();
      await expect(edit.getByRole("heading", { name: "FAQ", level: 2, exact: true })).toBeVisible();
      await edit.getByRole("button", { name: "Add Question" }).click();
      await expect(frame.locator(".site-faq-item")).toHaveCount(2);
    });
  });

  test("turns Advanced mode on from the View menu, marked in the title bar until turned off there (UR-9)", async ({
    app,
    page,
  }) => {
    const bar = page.getByRole("banner");
    const mark = bar.getByRole("button", { name: "Advanced", exact: true });
    const status = bar.getByRole("status", { name: "Editor mode" });
    // Simple shows nothing (#1749), and its status is there, empty, for a screen reader to watch.
    await expect(mark).toHaveCount(0);
    await expect(status).toHaveText("");

    await chooseFromMenu(app, page, "View", "Use Advanced Mode");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect.poll(() => hasMenuItem(app, page, "View", "Use Simple Mode")).toBe(true);
    // One form shows at each width; it's there, and a screen reader heard the change.
    await expect(mark).toBeVisible();
    await expect(status).toHaveText("Advanced mode on");

    // By keyboard: Enter on the mark offers Use Simple Mode, and Enter again takes it. (A click
    // opens the same menu: AdvancedModeMark.test.tsx.)
    await mark.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Use Simple Mode" })).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(mark).toHaveCount(0);
    await expect(status).toHaveText("Simple mode on");
    // The focus goes to the mark's neighbour, not to the page.
    await expect(modeButton(page, "Design")).toBeFocused();
    await expect.poll(() => hasMenuItem(app, page, "View", "Use Advanced Mode")).toBe(true);
  });
});
