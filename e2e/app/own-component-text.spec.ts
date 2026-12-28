import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { clickOnCanvas } from "./canvas-click.js";
import { editor } from "./editor.js";
import { narrowestColumn, openBothColumns, scrollingSideways, sizeWindow } from "./fits.js";
import { storedOwn, trustSources } from "./own-components.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// A rich text field of a site's own component, edited in the Edit panel (#2853): the canvas has
// its finished HTML, with no text to click into.

// Padded, as a section is: with none, a card is so short that the + on the selected one's bottom edge
// covers the middle of the next one's heading, where `choose` clicks, in all but a large window.
const CARD = storedOwn(
  "pricecard0000000",
  "Price card",
  'return <div className="p-24"><h2>{title}</h2><RichText value={blurb} /></div>;',
);

test.use({
  siteFile: {
    name: "Rosa's Bakery",
    build: (site) => {
      site.components[CARD.id] = CARD;
      site.pages[site.homePageId]?.doc.content.unshift(
        testNode(CARD.type, "card", { title: "Bread", blurb: "<p>Baked here</p>" }),
        testNode(CARD.type, "other", { title: "Cakes", blurb: "<p>Iced here</p>" }),
      );
    },
  },
});

/** The app opened again with the card's code trusted, and the card named `title` selected. */
async function opened(page: Page, relaunch: () => Promise<{ readonly page: Page }>) {
  await expect(
    editor(page).canvas.getByText("keep the code in “Price card”").first(),
  ).toBeVisible();
  await trustSources(page, [CARD.source]);
  const { page: again } = await relaunch();
  const { canvas, right } = editor(again);
  const choose = async (title: string) => {
    await clickOnCanvas(canvas.getByRole("heading", { name: title, exact: true }));
    await expect(right.getByLabel("Title")).toHaveValue(title);
  };
  await choose("Bread");
  const blurb = right.getByRole("textbox", { name: "Blurb" });
  await expect(blurb).toHaveText("Baked here");
  return { page: again, canvas, right, blurb, choose };
}

test("is typed, formatted and linked in the Edit panel, one step a visit, and is in an export", async ({
  page,
  relaunch,
  folder,
}) => {
  let app: Awaited<ReturnType<typeof relaunch>>["app"] | undefined;
  const {
    page: again,
    canvas,
    right,
    blurb,
  } = await opened(page, async () => {
    const next = await relaunch();
    app = next.app;
    return next;
  });
  if (app === undefined) throw new Error("not opened again");

  await blurb.click();
  await again.keyboard.press("ControlOrMeta+End");
  await again.keyboard.type(" every day");
  await expect(canvas.getByText("Baked here every day")).toBeVisible();

  await again.keyboard.press("ControlOrMeta+a");
  await right.getByRole("button", { name: "Bold" }).click();
  await expect(canvas.locator("strong", { hasText: "Baked here every day" })).toBeVisible();

  await right.getByRole("button", { name: "Link…", exact: true }).click();
  const dialog = again.getByRole("dialog", { name: "Link" });
  await dialog.getByRole("radio", { name: "Web address" }).click();
  await dialog.getByRole("textbox", { name: "Web address" }).fill("example.com");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(blurb.getByRole("link")).toHaveAttribute("href", "https://example.com");
  await expect(blurb).toBeFocused();

  const exported = join(folder, "exported");
  await stubFileDialogs(app, exported);
  await exportFromEditor(again, 30_000);
  expect(readFileSync(join(exported, "index.html"), "utf8")).toMatch(
    /<a [^>]*href="https:\/\/example\.com"[^>]*>\s*<strong>\s*Baked here every day/,
  );

  // One step for all of it, from the keyboard, with the text still being edited.
  await blurb.click();
  await again.keyboard.press("ControlOrMeta+z");
  await expect(blurb).toHaveText("Baked here");
  await expect(blurb.getByRole("link")).toHaveCount(0);
  await expect(canvas.getByText("Baked here", { exact: true })).toBeVisible();
  await again.keyboard.press("ControlOrMeta+Shift+z");
  await expect(blurb).toHaveText("Baked here every day");
});

test("keeps what's typed as another element is chosen, and Tab leaves it", async ({
  page,
  relaunch,
}) => {
  const { page: again, canvas, right, blurb, choose } = await opened(page, relaunch);
  await blurb.click();
  await again.keyboard.press("ControlOrMeta+End");
  await again.keyboard.type(" at dawn");
  await choose("Cakes");
  await expect(blurb).toHaveText("Iced here");
  await expect(canvas.getByText("Baked here at dawn")).toBeVisible();

  await blurb.click();
  await right.getByRole("button", { name: "Bulleted list" }).click();
  await expect(blurb.locator("li")).toHaveText("Iced here");
  await expect(blurb).toBeFocused();
  await again.keyboard.press("Tab");
  await expect(blurb).not.toBeFocused();
  await expect(blurb.locator("li")).toHaveText("Iced here");
});

test("opens without a change to the site, and undoes with the native Undo", async ({
  page,
  relaunch,
}) => {
  const { page: again, blurb } = await opened(page, relaunch);
  const undo = again.getByRole("button", { name: /^Undo/ });
  await blurb.click();
  await expect(undo.first()).toHaveAttribute("aria-disabled", "true");
  await again.keyboard.type("Not ");
  await expect(undo.first()).not.toHaveAttribute("aria-disabled", "true");
  // What the context menu's Undo and the system's do.
  await again.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true }),
    );
  });
  await expect(blurb).toHaveText("Baked here");
  await expect(undo.first()).toHaveAttribute("aria-disabled", "true");
});

test("fits the Edit panel at its narrowest, at every size of window and text", async ({
  app,
  page,
  relaunch,
}) => {
  test.slow();
  let shown = app;
  const {
    page: again,
    right,
    blurb,
  } = await opened(page, async () => {
    const next = await relaunch();
    shown = next.app;
    return next;
  });
  for (const [width, height] of [
    [960, 600],
    [1366, 768],
  ] as const) {
    for (const zoom of [1, 1.25, 1.5]) {
      await sizeWindow(shown, again, { width, height, zoom });
      await openBothColumns(again);
      await narrowestColumn(again, "right");
      const at = `${width} × ${height}, text at ${zoom * 100}%`;
      await expect(blurb, at).toBeVisible();
      expect(await scrollingSideways(right), at).toEqual([]);
      // The bar's last button is inside the panel, not run past its edge.
      const last = right.getByRole("radio", { name: "Align right" });
      await last.scrollIntoViewIfNeeded();
      await expect(last, at).toBeInViewport({ ratio: 1 });
    }
  }
});
