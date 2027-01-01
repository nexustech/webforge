import type { Page } from "@playwright/test";
import { cutSelects, cutText } from "./cut-text.js";
import { editor } from "./editor.js";
import { narrowestColumn, openBothColumns, scrollingSideways, sizeWindow } from "./fits.js";
import { saveStatus } from "./save-status.js";
import { savedProps } from "./sites.js";
import { expect, test } from "./test.js";

// The strips that run by themselves, in the editor (#2093, #1573): a Logos section's Strip and
// Scrolling text. On the canvas both stand still, everything in them in view. How they run on the
// site is export/moving-strip.spec.ts's.

let page: Page;

test.use({
  siteFile: {
    name: "Strips",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        { type: "Logos", props: { id: "logos", variant: "row", title: "As seen in", items: [] } },
      ];
    },
  },
});

test.beforeEach(({ page: window }) => {
  page = window;
});

const steps = async () => {
  await editor(page).left.getByRole("tab", { name: "Undo History", exact: true }).click();
  return editor(page).undoSteps;
};

test("makes a Logos section a Strip, with its speed and direction, each one undo step (#2093)", async () => {
  const { right, canvas, layersRow } = editor(page);
  await (await layersRow("Logos")).click();
  await right.getByRole("tab", { name: "Style", exact: true }).click();
  const layout = right.getByLabel("Layout", { exact: true });
  const speed = right.getByLabel("Speed", { exact: true });
  const direction = right.getByLabel("Direction", { exact: true });
  await expect(layout).toHaveAccessibleDescription(/Strip moves on your website/);
  // Neither does anything in a Row.
  await expect(layout.locator("option")).toHaveText(["Row", "Grid of tiles", "Strip"]);
  await expect(speed).toHaveCount(0);
  await expect(direction).toHaveCount(0);

  await layout.selectOption({ label: "Strip" });
  await speed.selectOption({ label: "Medium" });
  await direction.selectOption({ label: "Backwards" });

  // No script runs on the canvas: no button for what doesn't move there, and no copies.
  await expect(canvas.locator("[data-wf-strip]")).toHaveCount(1);
  await expect(canvas.locator("[data-wf-strip-play]")).toBeHidden();
  await expect(canvas.locator("[data-wf-strip-copies]")).toHaveCount(0);
  await expect(await steps()).toHaveText([
    "Changed Logos direction",
    "Changed Logos speed",
    "Changed Logos layout",
    "Opened page",
  ]);
  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await savedProps(page, "logos")).toMatchObject({
    variant: "strip",
    speed: "medium",
    direction: "backwards",
  });
});

test("adds Scrolling text and changes its phrases, each one undo step (#1573)", async () => {
  const { addFromPanel, right, canvas } = editor(page);
  await addFromPanel("Sections", "Scrolling text");
  const band = canvas.locator(".site-scrolling-text");
  const phrases = band.getByRole("listitem");
  await expect(phrases).toHaveText([
    "Add a short phrase",
    "Such as your opening hours",
    "Or what you're known for",
  ]);

  const list = right.getByRole("group", { name: "Phrases" });
  // It stands still here, so its help says where it moves.
  await expect(list).toHaveAccessibleDescription(/use Preview to see it/);
  await list.getByRole("button", { name: "Add Phrase" }).click();
  await expect(phrases).toHaveCount(4);
  await list.getByRole("textbox", { name: "Text" }).last().fill("Open till late");
  await expect(phrases.last()).toHaveText("Open till late");

  // Whole on the canvas, on as many lines as it takes, and still.
  const inside = await band.evaluate((element) => {
    const edges = element.getBoundingClientRect();
    return [...element.querySelectorAll("li")].every((item) => {
      const box = item.getBoundingClientRect();
      return box.left >= edges.left && box.right <= edges.right && box.bottom <= edges.bottom;
    });
  });
  expect(inside).toBe(true);
  await expect(band.locator("[data-wf-strip-play]")).toBeHidden();

  await expect(await steps()).toHaveText([
    "Edited Phrase text",
    "Added Phrase",
    "Added Scrolling text",
    "Opened page",
  ]);
});

for (const size of [
  { name: "960 × 600", width: 960, height: 600, zoom: 1 },
  { name: "1366 × 768 at 125% text", width: 1366, height: 768, zoom: 1.25 },
]) {
  test(`shows their settings whole in the narrowest Edit panel at ${size.name}`, async ({
    app,
  }) => {
    const { addFromPanel, right, layersRow } = editor(page);
    await addFromPanel("Sections", "Scrolling text");
    await sizeWindow(app, page, size);
    await openBothColumns(page);
    await narrowestColumn(page, "right");
    for (const name of ["Scrolling text", "Logos"]) {
      await (await layersRow(name)).click();
      await right.getByRole("tab", { name: "Style", exact: true }).click();
      if (name === "Logos") {
        await right.getByLabel("Layout", { exact: true }).selectOption({ label: "Strip" });
      }
      await expect(right.getByLabel("Direction", { exact: true })).toBeVisible();
      const labels = await cutText(right, "[data-field-label]");
      expect(labels.checked, name).toBeGreaterThan(3);
      expect(labels.cut, name).toEqual([]);
      expect((await cutSelects(right)).cut, name).toEqual([]);
      expect(await scrollingSideways(right), name).toEqual([]);
    }
  });
}
