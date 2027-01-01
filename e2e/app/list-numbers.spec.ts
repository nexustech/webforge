import type { Locator, Page } from "@playwright/test";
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

/** The steps' titles on the canvas in order, and the numbers it shows. */
async function shown(): Promise<string> {
  const titles = await editor(page)
    .canvas.locator(".site-step :is(h2, h3)")
    .evaluateAll((all) => all.map((title) => title.textContent?.trim()));
  const { header = [] } = await numbersIn(page, "its canvas");
  return `${titles.join(", ")}: ${header.map((number) => Number.parseInt(number, 10)).join(", ")}`;
}

test("numbers only the steps a visitor sees, and all of them again on Undo", async () => {
  await expect.poll(shown).toBe("Call us, We visit, You relax: 1, 2, 3");

  // Layers names each "Step": the first of them.
  await dontPublish(page, "Step");
  // The first step's marker is there, and drawn in no colour: the two after it are 1 and 2.
  const first = editor(page).canvas.locator(".site-step").first();
  await expect
    .poll(() => first.evaluate((step) => getComputedStyle(step, "::marker").color))
    .toBe("rgba(0, 0, 0, 0)");
  await expect.poll(shown).toBe("Call us, We visit, You relax: 0, 1, 2");

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(shown).toBe("Call us, We visit, You relax: 1, 2, 3");
  await expect
    .poll(() => first.evaluate((step) => getComputedStyle(step, "::marker").color))
    .not.toBe("rgba(0, 0, 0, 0)");
});

/** A point on `step`, as far down it as `share` says. */
const on = (step: Locator, share: number) => async () => {
  const box = await boxOf(step, "a step");
  return { x: box.x + box.width / 2, y: box.y + box.height * share };
};

for (const { way, from, to, share, moved } of [
  { way: "down", from: 0, to: 1, share: 0.9, moved: "We visit, Call us, You relax" },
  { way: "up", from: 2, to: 1, share: 0.1, moved: "Call us, You relax, We visit" },
]) {
  test(`numbers the steps as they'd drop while one is dragged ${way}`, async () => {
    const step = editor(page).canvas.locator(".site-step");
    await expect.poll(shown).toBe("Call us, We visit, You relax: 1, 2, 3");
    let held = "";
    await drag(page, step.nth(from), on(step.nth(to), share), 0.97, 0.5, undefined, async () => {
      // The one held is numbered where it would drop; the place it's in is another step there.
      held = await shown();
    });
    await expect.poll(shown).toBe(`${moved}: 1, 2, 3`);
    expect(held).toBe("?");
  });
}
