import type { Locator, Page } from "@playwright/test";
import { RICH_TEXT } from "@webforge/engine/puck-dom";
import { testNode } from "@webforge/model/testing";
import { clickOnCanvas, editRichText } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { savedProps } from "./sites.js";
import { expect, test } from "./test.js";

// A rich text on the canvas as something else changes it: the Edit panel, or Undo. It keeps
// its editor while the panel's letters go in (#3183), always shows the site's text, one typed in a
// moment before too (ADR 0004, point 6), and keeps the space the panel left at its end (#3204).

const CENTRED = '<p style="text-align: center">Fresh bread every morning, and cakes to order</p>';
const LONG = "<p>We bake before dawn and sell until the last loaf has gone, every day.</p>";

test.use({
  siteFile: {
    name: "Texts",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        testNode("Faq", "faq", {
          title: "Questions",
          answersOpen: "all",
          openFirst: "first",
          items: [testNode("FaqItem", "q1", { question: "Parking?", answer: "<p>We</p>" })],
        }),
        testNode("Section", "s", {
          content: [
            testNode("Text", "centred", { text: CENTRED }),
            testNode("Text", "spaces", { text: "<p>Open  daily,\nfrom nine</p>" }),
            testNode("Text", "fixed", {
              text: "<p>Open daily&nbsp;</p>",
              examples: { text: true },
            }),
          ],
        }),
        testNode("Pricing", "pricing", {
          items: ["p1", "p2", "p3"].map((id) =>
            testNode("PricingPlan", id, { name: "Basic", price: "£5", details: LONG }),
          ),
        }),
      ];
    },
  },
});

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
});

const onCanvas = (id: string) =>
  editor(page).canvas.locator(`[data-puck-component="${id}"] ${RICH_TEXT}`);
const answer = () => onCanvas("q1");
/** The same text in the Edit panel: a click in its middle is past its words, so at their end. */
const inPanel = () => editor(page).right.getByRole("textbox", { name: "Answer", exact: true });
const undoButton = () =>
  page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });

/** Marks `text`'s editor, and says whether the one there later is still that one. */
async function sameEditor(text: Locator): Promise<() => Promise<boolean>> {
  await text.evaluate((element) => {
    (element as unknown as { wasHere?: boolean }).wasHere = true;
  });
  return () =>
    text.evaluate((element) => (element as unknown as { wasHere?: boolean }).wasHere === true);
}

test("letters typed in the Edit panel go in the canvas's own editor, one step for the run", async () => {
  const steps = editor(page).undoSteps;
  await editRichText(answer());
  await inPanel().click();
  const before = await steps.count();
  const same = await sameEditor(answer());
  await page.keyboard.type(" bake daily");
  await expect(answer()).toHaveText("We bake daily");
  expect(await same()).toBe(true);
  await expect(inPanel()).toBeFocused();
  await undoButton().click();
  await expect(answer()).toHaveText("We");
  await expect(inPanel()).toHaveText("We");
  await expect(steps).toHaveCount(before + 1);
});

test("what was just typed on the canvas is undone there at once, from the keys and the title bar", async () => {
  await editRichText(answer());
  await placeCaret(answer(), "end");
  await page.keyboard.type(" do");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(answer()).toHaveText("We");
  // The person goes on typing where they were.
  await expect(answer()).toBeFocused();
  await page.keyboard.type(" bake");
  await undoButton().click();
  await expect(answer()).toHaveText("We");
  await expect.poll(async () => (await savedProps(page, "q1"))?.answer).toBe("<p>We</p>");
});

test("letters typed in the Edit panel show in a text where one was just typed and deleted", async () => {
  await editRichText(answer());
  await placeCaret(answer(), "end");
  await page.keyboard.type("x");
  await page.keyboard.press("Backspace");
  await inPanel().click();
  await page.keyboard.type(" bake");
  await expect(answer()).toHaveText("We bake");
  await expect(inPanel()).toHaveText("We bake");
  await expect(inPanel()).toBeFocused();
});

test("a space typed at the end in the Edit panel stays as the canvas types on (#3204)", async () => {
  await editRichText(answer());
  await inPanel().click();
  await page.keyboard.type(" bake ");
  await expect(answer()).toHaveText("We bake");

  // One press past the text's end, with no key after it: the text has the focus only by then. A
  // place in the element is as it's drawn on the window, at the canvas's zoom.
  const { width } = await editor(page).boxOf(answer(), "the answer");
  const end = await answer().evaluate((element, drawn) => {
    const range = element.ownerDocument.createRange();
    const last = element.querySelector("p")?.lastChild;
    if (last == null) throw new Error("the answer has no text");
    range.selectNodeContents(last);
    const words = range.getBoundingClientRect();
    const own = element.getBoundingClientRect();
    const zoom = drawn / own.width;
    return {
      x: (words.right - own.left + 30) * zoom,
      y: (words.top - own.top + words.height / 2) * zoom,
    };
  }, width);
  await clickOnCanvas(answer(), { position: end });
  await expect(answer()).toBeFocused();
  await page.keyboard.type("we");
  await expect(inPanel()).toHaveText("We bake we");

  // A format chosen after a space at the end is for the words typed next.
  await page.keyboard.type(" ");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type("daily");
  await expect
    .poll(async () => (await savedProps(page, "q1"))?.answer)
    .toBe("<p>We bake we <strong>daily</strong></p>");
});

/** Where each word of `text` is drawn, in its page. */
const wordsAt = (text: Locator) =>
  text.evaluate((element) => {
    const { ownerDocument } = element;
    const walker = ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const places: string[] = [];
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (const { 0: word, index } of (node.textContent ?? "").matchAll(/\S+/g)) {
        const range = ownerDocument.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        const { left, top } = range.getBoundingClientRect();
        const own = element.getBoundingClientRect();
        places.push(`${word} ${Math.round(left - own.left)},${Math.round(top - own.top)}`);
      }
    }
    return places;
  });

test("a click into a text moves none of its words, and isn't an edit", async () => {
  const steps = editor(page).undoSteps;
  const before = await steps.count();
  for (const id of ["centred", "p2", "fixed"]) {
    const text = onCanvas(id);
    await text.scrollIntoViewIfNeeded();
    const rest = await wordsAt(text);
    await editRichText(text);
    expect(await wordsAt(text), id).toEqual(rest);
  }
  // Two spaces show as two only while the text is edited; its words stay on their lines.
  const text = onCanvas("spaces");
  const rest = await wordsAt(text);
  const lines = (words: string[]) => words.map((word) => word.replace(/\d+,/, ""));
  await editRichText(text);
  expect(lines(await wordsAt(text))).toEqual(lines(rest));
  await editor(page).selectSection();
  expect(await wordsAt(text)).toEqual(rest);

  await expect(steps).toHaveCount(before);
  expect(await savedProps(page, "fixed")).toMatchObject({
    text: "<p>Open daily&nbsp;</p>",
    examples: { text: true },
  });
});
