import type { Page } from "@playwright/test";
import type { SiteDoc } from "@webforge/model";
import { cutSelects, cutText } from "./cut-text.js";
import { editor } from "./editor.js";
import { narrowestColumn, openBothColumns, scrollingSideways, sizeWindow } from "./fits.js";
import { saveStatus } from "./save-status.js";
import { expect, test } from "./test.js";

// The Carousel on the canvas (2.10): its slides are a repeating list in the Edit panel, and the
// canvas shows every slide, one under another, to be edited.

let page: Page;

// A Section holding a Carousel of one slide, opened by the fixture (test.ts).
test.use({
  siteFile: {
    name: "Carousel",
    build: (site) => {
      site.pages[site.homePageId]?.doc.content.push({
        type: "Section",
        props: {
          id: "quotes-section",
          content: [
            {
              type: "Carousel",
              props: {
                id: "quotes",
                label: "What customers say",
                variant: "testimonials",
                // A setting of a later version's Carousel, which this one doesn't have.
                laterSetting: "kept",
                slides: [
                  {
                    type: "CarouselSlide",
                    props: { id: "s1", text: "The best sourdough in town.", name: "Sam" },
                  },
                ],
              },
            },
          ],
        },
      });
    },
  },
});

// The fixture's window, its app launched and closed for each test.
test.beforeEach(({ page: window }) => {
  page = window;
});

const canvas = () => editor(page).canvas;
const left = () => editor(page).left;
const panel = () => editor(page).right;
/** The Carousel's Style tab, with it selected in Layers. */
const openStyle = async () => {
  await left()
    .getByRole("tree", { name: "Layers" })
    .getByRole("treeitem", { name: /^Carousel/ })
    .click();
  await panel().getByRole("tab", { name: "Style", exact: true }).click();
};
const slides = () => canvas().locator(".site-carousel-slide");

test("adds slides from the Edit panel's list, and shows each one on the canvas", async () => {
  await left()
    .getByRole("tree", { name: "Layers" })
    .getByRole("treeitem", { name: /^Carousel/ })
    .click();
  const list = panel().getByRole("group", { name: "Slides" });
  await expect(list.getByRole("listitem")).toHaveCount(1);

  await list.getByRole("button", { name: "Add Slide" }).click();

  await expect(slides()).toHaveCount(2);
  // One under the other, not scrolled out of sight, so each can be edited.
  const [first, second] = [
    await slides().nth(0).boundingBox(),
    await slides().nth(1).boundingBox(),
  ];
  if (first === null || second === null) throw new Error("Slides not visible");
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  await expect(slides().nth(1)).toContainText("Say what this slide shows.");
  // Its buttons only show on the exported site, where they work.
  await expect(canvas().getByRole("button", { name: "Next slide" })).toBeHidden();

  // Autoplay is the person's choice, off by default, with its interval beside it and a word on
  // reduced motion.
  await panel().getByRole("tab", { name: "Style" }).click();
  const autoplay = panel().getByRole("switch", { name: "Play automatically" });
  await expect(autoplay).toHaveAttribute("aria-checked", "false");
  await expect(autoplay).toHaveAccessibleDescription(/prefer less motion/);
  await expect(panel().getByLabel("Next slide after")).toBeVisible();

  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps).toHaveText(["Added Slide", "Opened page"]);
});

test("sets where its dots go and how it changes, each one undo step, and keeps a setting it doesn't know (#1543)", async () => {
  await openStyle();
  const dots = panel().getByLabel("Dots", { exact: true });
  const change = panel().getByLabel("Change by", { exact: true });
  await expect(dots.locator("option")).toHaveText(["Off", "Above the slides", "Under the slides"]);
  // A Carousel made before these settings has no dots, and slides.
  await expect(dots.locator("option:checked")).toHaveText("Off");
  await expect(change.locator("option:checked")).toHaveText("Sliding");

  await dots.selectOption({ label: "Under the slides" });
  await dots.selectOption({ label: "Above the slides" });
  await change.selectOption({ label: "Fading" });
  // Logos always slide, so they aren't asked; the choice is kept for when it's another layout.
  await panel().getByLabel("Layout", { exact: true }).selectOption({ label: "Logos" });
  await expect(change).toHaveCount(0);
  await expect(dots).toBeVisible();

  await left().getByRole("tab", { name: "Undo History" }).click();
  await expect(editor(page).undoSteps).toHaveText([
    "Changed Carousel layout",
    "Changed Carousel change by",
    "Changed Carousel dots",
    "Changed Carousel dots",
    "Opened page",
  ]);

  await expect(saveStatus(page)).toHaveText("Saved", { timeout: 10_000 });
  const site = await page.evaluate(async () => {
    const { project } = (
      window as unknown as { webforge: { project: { readSite(): Promise<{ site?: SiteDoc }> } } }
    ).webforge;
    return (await project.readSite()).site;
  });
  const saved = JSON.stringify(site?.pages[site.homePageId]?.doc.content);
  expect(saved).toContain('"dots":"above"');
  expect(saved).toContain('"change":"fade"');
  expect(saved).toContain('"laterSetting":"kept"');
});

for (const size of [
  { name: "960 × 600", width: 960, height: 600, zoom: 1 },
  { name: "1366 × 768 at 125% text", width: 1366, height: 768, zoom: 1.25 },
]) {
  test(`shows its settings whole in the narrowest Edit panel at ${size.name} (#1543)`, async ({
    app,
  }) => {
    await sizeWindow(app, page, size);
    await openBothColumns(page);
    await narrowestColumn(page, "right");
    await openStyle();
    const dots = panel().getByLabel("Dots", { exact: true });
    await dots.selectOption({ label: "Under the slides" });

    const labels = await cutText(panel(), "[data-field-label]");
    expect(labels.checked).toBeGreaterThan(3);
    expect(labels.cut).toEqual([]);
    expect((await cutSelects(panel())).cut).toEqual([]);
    expect(await scrollingSideways(panel())).toEqual([]);
    // Whole in the field itself, not only in the tooltip of one that's cut.
    await expect(dots).not.toHaveAttribute("data-tooltip-text");
  });
}
