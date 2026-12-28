import type { Page } from "@playwright/test";
import { RICH_TEXT } from "@webforge/engine/puck-dom";
import { clickOnCanvas, selectSection } from "./canvas-click.js";
import { editor } from "./editor.js";
import { expect, test } from "./test.js";

// Repeating lists in the Edit panel (F-ED-6): a FAQ's questions, and a Testimonials section's
// testimonials (2.7b), are added, moved, edited and deleted there, one labelled undo step each.

let page: Page;

// A site with a FAQ of two questions and Testimonials of one, opened by the fixture (test.ts).
test.use({
  siteFile: {
    name: "Lists",
    build: (site) => {
      site.pages[site.homePageId]?.doc.content.push({
        type: "Faq",
        props: {
          id: "faq",
          title: "Questions",
          items: [
            {
              type: "FaqItem",
              props: { id: "q1", question: "Open on Sunday?", answer: "<p>No</p>" },
            },
            { type: "FaqItem", props: { id: "q2", question: "Parking?", answer: "<p>Yes</p>" } },
          ],
        },
      });
      site.pages[site.homePageId]?.doc.content.push({
        type: "Testimonials",
        props: {
          id: "testimonials",
          title: "Kind words",
          variant: "cards",
          items: [
            {
              type: "Testimonial",
              props: { id: "t1", quote: "Lovely bread.", name: "Priya", role: "" },
            },
          ],
        },
      });
    },
  },
});

// The fixture's window, its app launched and closed for each test; Undo History, the left
// column's second tab after Add, shown.
test.beforeEach(async ({ page: window }) => {
  page = window;
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
});

const canvas = () => editor(page).canvas;
const panel = () => editor(page).right;
const steps = () => editor(page).undoSteps;
const questions = () => canvas().locator(".site-faq-item summary");

test("adds, moves and deletes a FAQ's questions in the Edit panel, one step each", async () => {
  // Past the end of the FAQ's title: clicking the text itself would edit it. Its `h1` or `h2`: the
  // page's first section title is its main heading where it has none of its own (#1173).
  const title = canvas().locator(".site-faq :is(h1, h2)").first();
  const box = await title.boundingBox();
  if (box === null) throw new Error("FAQ not visible");
  await clickOnCanvas(title, { position: { x: box.width * 0.97, y: box.height / 2 } });
  const list = panel().getByRole("group", { name: "Questions" });
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await list.getByRole("button", { name: "Add Question" }).click();
  await expect(questions()).toHaveCount(3);
  await list.getByRole("button", { name: "Move “Open on Sunday?” down" }).click();
  await expect(questions().first()).toHaveText("Parking?");
  // Each row's buttons carry its name (#1934): the new question's are the last.
  await list
    .getByRole("button", { name: /^Delete “/ })
    .last()
    .click();

  await expect(questions()).toHaveText(["Parking?", "Open on Sunday?"]);
  await expect(steps()).toHaveText([
    "Deleted Question",
    "Moved Question",
    "Added Question",
    "Opened page",
  ]);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(questions()).toHaveCount(3);
});

test("adds a testimonial in the Edit panel and edits its name in its row (2.7b)", async () => {
  const title = canvas().locator(".site-testimonials :is(h1, h2)").first();
  await title.scrollIntoViewIfNeeded();
  const box = await title.boundingBox();
  if (box === null) throw new Error("Testimonials not visible");
  // Beside the title, not on its text, which would start editing it.
  await clickOnCanvas(title, { position: { x: box.width * 0.97, y: box.height / 2 } });
  const list = panel().getByRole("group", { name: "Testimonials" });
  await expect(list.getByRole("listitem")).toHaveCount(1);

  await list.getByRole("button", { name: "Add Testimonial" }).click();
  const names = canvas().locator(".site-testimonial figcaption span").filter({ hasText: /./ });
  await expect(canvas().locator("figure.site-testimonial")).toHaveCount(2);
  const name = list.getByRole("listitem").last().getByRole("textbox", { name: "Name" });
  await name.fill("Tom");
  await name.blur();

  await expect(canvas().locator("figure.site-testimonial").last()).toContainText("Tom");
  await expect(names.first()).toHaveText("Priya");
  await expect(steps()).toHaveText(["Edited Testimonial name", "Added Testimonial", "Opened page"]);
});

test("turns on a Testimonials' text under its title, typed over on the canvas (#1598)", async () => {
  await selectSection(page, canvas().locator(".site-testimonials"), "Testimonials");
  const text = canvas().locator(`.site-testimonials ${RICH_TEXT}`);
  await expect(text).toHaveCount(0);

  // It was saved before it had a text, so the switch gives it words to click and change.
  await panel().getByRole("tab", { name: "Style" }).click();
  await panel().getByRole("switch", { name: "Text under the title" }).click();
  await canvas().getByText("Say in a sentence who your customers are.").click();
  await text.click();
  await expect(text).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Families since 2015.", { delay: 5 });
  await expect(text).toHaveText("Families since 2015.");
  // Something else selected ends the typing as one step (D1).
  await selectSection(page, canvas().locator(".site-faq"), "FAQ");

  await expect(steps()).toHaveText([
    "Edited Testimonials text",
    "Changed Testimonials text under the title",
    "Opened page",
  ]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(canvas().getByText("Say in a sentence who your customers are.")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).toHaveCount(0);
});
