import type { Page } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { numbersIn } from "./canvas-parts.js";
import { dontPublish } from "./dont-publish.js";
import { boxOf, drag } from "./drag.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expect, type SiteFile, test } from "./test.js";

// A numbered list's numbers on the canvas are the ones the site shows (#3048): an item that isn't
// published has none, and neither has the place an item is dragged from. canvas-matches-site.spec.ts
// compares them with the site; this follows them as the list is edited.

const STEPS = ["Call us", "We visit", "You relax"];

/** A site whose home page holds `node` alone. */
const siteOf = (node: NodeDoc): SiteFile => ({
  name: "Numbers",
  build: (doc) => {
    const home = doc.pages[doc.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [node];
  },
});

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
});

/** What's in the list on the canvas, in order, and the numbers it shows. */
async function shown(): Promise<string> {
  const names = await editor(page)
    .canvas.locator(".site-step :is(h2, h3), .site-list-item")
    .evaluateAll((all) => all.map((item) => item.textContent?.trim()));
  const { header = [] } = await numbersIn(page, "its canvas");
  // One being dragged is there twice: where it would drop, and under the pointer.
  return `${[...new Set(names)].join(", ")}: ${header.map((number) => Number.parseInt(number, 10)).join(", ")}`;
}

test.describe("How it works", () => {
  test.use({
    siteFile: siteOf(
      testNode("Steps", "steps", {
        title: "How it works",
        text: "<p>It's simple.</p>",
        items: STEPS.map((title, index) =>
          testNode("Step", `s${index + 1}`, { title, text: "<p>That's all.</p>" }),
        ),
      }),
    ),
  });

  test("numbers only the steps a visitor sees, and all of them again on Undo", async () => {
    const all = "Call us, We visit, You relax: 1, 2, 3";
    await expect.poll(shown).toBe(all);
    const first = editor(page).canvas.locator(".site-step").first();
    const colour = () => first.evaluate((step) => getComputedStyle(step, "::marker").color);

    // Layers names each "Step": the first of them.
    await dontPublish(page, "Step");
    // The first's own number is still there, and not seen: the two after it are 1 and 2.
    await expect.poll(shown).toBe("Call us, We visit, You relax: 0, 1, 2");
    await expect.poll(colour).toBe("rgba(0, 0, 0, 0)");

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(shown).toBe(all);
    await expect.poll(colour).not.toBe("rgba(0, 0, 0, 0)");
  });
});

test.describe("a numbered List", () => {
  test.use({
    siteFile: siteOf(
      testNode("Section", "section", {
        content: [
          testNode("List", "list", {
            style: "numbers",
            items: STEPS.map((text, index) => testNode("ListItem", `i${index + 1}`, { text })),
          }),
        ],
      }),
    ),
  });

  for (const { way, from, share, moved } of [
    { way: "down", from: 0, share: 0.8, moved: "We visit, Call us, You relax" },
    { way: "up", from: 2, share: 0.2, moved: "Call us, You relax, We visit" },
  ]) {
    test(`is numbered as it would be once one dragged ${way} is dropped`, async () => {
      const item = editor(page).canvas.locator(".site-list-item");
      await expect.poll(shown).toBe("Call us, We visit, You relax: 1, 2, 3");
      // One place, found before the drag: the items make way as it goes.
      const box = await boxOf(item.nth(1), "the middle item");
      const to = { x: box.x + box.width / 2, y: box.y + box.height * share };
      // Before it's let go, once the item has made its way there.
      await drag(page, item.nth(from), to, 0.9, 0.5, undefined, () =>
        expect.poll(shown).toBe(`${moved}: 1, 2, 3`),
      );
      await expect.poll(shown).toBe(`${moved}: 1, 2, 3`);
    });
  }
});
