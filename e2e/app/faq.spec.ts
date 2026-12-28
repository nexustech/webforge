import type { Locator, Page } from "@playwright/test";
import { RICH_TEXT } from "@webforge/engine/puck-dom";
import type { NodeDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { clickOnCanvas, selectSection } from "./canvas-click.js";
import { dontPublish } from "./dont-publish.js";
import { below, boxOf, drag } from "./drag.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expect, type SiteFile, test } from "./test.js";

// An FAQ on the canvas, where each question is inside Puck's wrapper: which question starts open
// (#1542) and which are numbered (#1610) follow the questions a visitor would see, as the export
// has them (export/faq.spec.ts), and each setting is one step.

const QUESTIONS = ["Open on Sunday?", "Any parking?", "Do you deliver?"];

/** A site whose home page holds `node` alone. */
const siteOf = (name: string, node: NodeDoc): SiteFile => ({
  name,
  build: (doc) => {
    const home = doc.pages[doc.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [node];
  },
});

const site = (props: Readonly<Record<string, unknown>>): SiteFile =>
  siteOf(
    "Questions",
    testNode("Faq", "faq", {
      title: "Questions",
      items: QUESTIONS.map((question, index) =>
        testNode("FaqItem", `q${index + 1}`, { question, answer: "<p>Yes, every week.</p>" }),
      ),
      ...props,
    }),
  );

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
});

const canvas = () => editor(page).canvas;
const panel = () => editor(page).right;
const items = () => canvas().locator(".site-faq-item");
const selectFaq = () => selectSection(page, canvas().locator(".site-faq"), "FAQ");

/** Each of `list` in order, with whether it's open: "Any parking? open". */
const openIn = (list: Locator) =>
  list.evaluateAll((all) =>
    all.map(
      (item) =>
        `${item.querySelector("summary")?.textContent?.trim()}${item.hasAttribute("open") ? " open" : ""}`,
    ),
  );
const open = () => openIn(items());

/** Each question's number in order, as the page counts it, or none. */
const numbers = () =>
  canvas()
    .locator(".site-faq-number")
    .evaluateAll((all) => {
      let count = 0;
      return all.map((number) => {
        const style = getComputedStyle(number);
        if (style.counterIncrement === "none") return `none, ${style.visibility}`;
        count += 1;
        return `${count}, ${style.visibility}`;
      });
    });

test.describe(() => {
  test.use({ siteFile: site({ openFirst: "first", numbered: true }) });

  test("opens the first question a visitor sees, however they're moved, and numbers them", async () => {
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);
    await expect.poll(numbers).toEqual(["1, visible", "2, visible", "3, visible"]);

    await selectFaq();
    const list = panel().getByRole("group", { name: "Questions" });
    await list.getByRole("button", { name: "Move “Open on Sunday?” down" }).click();
    await expect.poll(open).toEqual(["Any parking? open", "Open on Sunday?", "Do you deliver?"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    // Layers names each "Question": the first of them.
    await dontPublish(page, "Question");
    await expect.poll(open).toEqual(["Open on Sunday?", "Any parking? open", "Do you deliver?"]);
    await expect.poll(numbers).toEqual(["none, hidden", "1, visible", "2, visible"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    await selectFaq();
    await list.getByRole("button", { name: "Delete “Open on Sunday?”" }).click();
    await expect.poll(open).toEqual(["Any parking? open", "Do you deliver?"]);
  });

  test("leaves each question open or closed as it's clicked, typed in and undone", async () => {
    const start = ["Open on Sunday? open", "Any parking?", "Do you deliver?"];
    await expect.poll(open).toEqual(start);
    for (const nth of [0, 1]) {
      const summary = items().nth(nth).locator("summary");
      const box = await boxOf(summary, "the question");
      // Beside its words, which selects it, and on them, which edits them.
      for (const x of [box.width - 12, 60]) {
        await clickOnCanvas(summary, { position: { x, y: box.height / 2 } });
        await expect(panel().getByRole("heading", { name: "Question", exact: true })).toBeVisible();
        expect(await open()).toEqual(start);
      }
    }

    // Space opens a question that has the focus, but not one whose words are being typed.
    await canvas().getByText("Any parking?").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" For a van?", { delay: 20 });
    const typed = ["Open on Sunday? open", "Any parking? For a van?", "Do you deliver?"];
    await expect.poll(open).toEqual(typed);

    // The answer of the open one, on the page.
    const answer = items().first().locator(RICH_TEXT);
    await items().first().getByText("Yes, every week.").click();
    await answer.click();
    await expect(answer).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.type(" Until noon.", { delay: 20 });
    await expect(answer).toHaveText("Yes, every week. Until noon.");
    expect(await open()).toEqual(typed);
    await selectFaq();

    await page.keyboard.press("ControlOrMeta+z");
    await expect(answer).toHaveText("Yes, every week.");
    expect(await open()).toEqual(typed);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(open).toEqual(start);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(open).toEqual(typed);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(answer).toHaveText("Yes, every week. Until noon.");
    expect(await open()).toEqual(typed);
  });
});

test.describe(() => {
  test.use({
    siteFile: siteOf(
      "One open",
      testNode("Section", "section", {
        content: [
          testNode("Heading", "heading", { text: "Before you order" }),
          testNode("Accordion", "accordion", {
            oneOpen: true,
            openFirst: "first",
            items: ["Allergies", "Delivery", "Collection", "Payment"].map((title, index) =>
              testNode("AccordionItem", `a${index}`, { title, text: "<p>Ask us.</p>" }),
            ),
          }),
        ],
      }),
    ),
  });

  test("keeps an Accordion's first item open as the open one is dragged, with one open at a time", async () => {
    // A drag leaves a copy of the item in its place, and a browser closes one of two open items
    // of the same set.
    const accordion = canvas().locator(".site-accordion-item");
    const shown = () => openIn(accordion);
    const start = ["Allergies open", "Delivery", "Collection", "Payment"];
    await expect.poll(shown).toEqual(start);
    await drag(page, accordion.first().locator("summary"), () => below(accordion.last(), -3), 0.8);
    const moved = ["Delivery open", "Collection", "Payment", "Allergies"];
    await expect.poll(shown).toEqual(moved);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(shown).toEqual(start);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(shown).toEqual(moved);
  });

  test("keeps an Accordion's first item open as two others are deleted at once", async () => {
    const accordion = canvas().locator(".site-accordion-item");
    const heading = (title: string) => accordion.locator("summary").filter({ hasText: title });
    await expect.poll(() => openIn(accordion)).toHaveLength(4);
    await clickOnCanvas(heading("Collection"));
    await clickOnCanvas(heading("Payment"), { modifiers: ["ControlOrMeta"] });
    await expect(panel().getByText("2 elements selected")).toBeVisible();
    await page.keyboard.press("Delete");
    await expect.poll(() => openIn(accordion)).toEqual(["Allergies open", "Delivery"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(() => openIn(accordion))
      .toEqual(["Allergies open", "Delivery", "Collection", "Payment"]);
  });
});

test.describe(() => {
  test.use({ siteFile: site({}) });

  test("changes how the questions look in the Style tab, one step each", async () => {
    await selectFaq();
    await panel().getByRole("tab", { name: "Style", exact: true }).click();
    const setting = (name: string) => panel().getByLabel(name, { exact: true });
    const header = () => canvas().locator(".site-faq :is(h1, h2)").first();

    // It says what to do first while there's no room, and works once there is (#1607).
    const place = setting("Title place");
    await expect(place).toBeDisabled();
    await expect(panel()).toContainText("set Content width to Wide or Full first");
    await setting("Content width").selectOption("wide");
    await expect(place).toBeEnabled();
    await place.selectOption("beside");
    await expect
      .poll(
        async () =>
          (await boxOf(items().first(), "a question")).x - (await boxOf(header(), "the title")).x,
      )
      .toBeGreaterThan(100);

    await setting("Question style").selectOption("lines");
    await expect(items().first()).toHaveCSS("border-radius", "0px");
    // Puck's wrapper round each question has its line, and nothing draws one twice.
    const borders = await items().evaluateAll((all) =>
      all.map((item) => {
        const { borderTopWidth, borderBottomWidth } = getComputedStyle(item.parentElement ?? item);
        return [borderTopWidth, borderBottomWidth].map((side) => Number.parseFloat(side) > 0);
      }),
    );
    expect(borders).toEqual([
      [true, true],
      [false, true],
      [false, true],
    ]);

    await setting("Icon").selectOption("plus");
    await expect(items().first().locator("summary svg").first()).toBeVisible();
    await setting("Numbered questions").click();
    await expect.poll(numbers).toEqual(["1, visible", "2, visible", "3, visible"]);
    await setting("Question open at first").selectOption("first");
    await expect.poll(open).toEqual(["Open on Sunday? open", "Any parking?", "Do you deliver?"]);

    await editor(page).left.getByRole("tab", { name: "Undo History", exact: true }).click();
    await expect(editor(page).undoSteps).toHaveText([
      "Changed FAQ question open at first",
      "Changed FAQ numbered questions",
      "Changed FAQ icon",
      "Changed FAQ question style",
      "Changed FAQ title place",
      "Changed FAQ content width",
      "Opened page",
    ]);

    // Nothing opens where every answer shows (#1542).
    await setting("Layout").selectOption("open");
    await expect(setting("Icon")).toHaveCount(0);
    await expect(setting("Question open at first")).toHaveCount(0);
  });
});
