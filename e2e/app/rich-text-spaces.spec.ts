import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { testNode } from "@webforge/model/testing";
import { clickOnCanvas, editRichText } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { exportFromEditor, savedProps, stubFileDialogs } from "./sites.js";
import { expect, test } from "./test.js";

// A rich text on the canvas keeps the space the Edit panel left at its end (#3204), with its words
// where they were as it's clicked, and several spaces typed in a row. What changes one from outside
// is in `rich-text-changed.spec.ts`.

const CENTRED = '<p style="text-align: center">Fresh bread every morning, and cakes to order</p>';
const LONG = "<p>We bake before dawn and sell until the last loaf has gone, every day.</p>";
/** Three lines or more on the canvas at Desktop, the last of one word unless it's kept from that. */
const SEVERAL_LINES =
  "We bake slow sourdough and small cakes every morning in the old mill by the river, and carry them to your door before breakfast is on the table, whatever the weather. Come early for the cinnamon buns, as they go first, or ring us the day before and we'll keep some by the till for you, or for your friends and family too.";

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
        testNode("Section", "last", {
          content: [testNode("Text", "lines", { text: `<p>${SEVERAL_LINES}</p>` })],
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

const onCanvas = (id: string) => editor(page).richText(id);
const answer = () => onCanvas("q1");
/** The same text in the Edit panel: a click in its middle is past its words, so at their end. */
const inPanel = () => editor(page).right.getByRole("textbox", { name: "Answer", exact: true });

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

for (const where of ["on the canvas", "in the Edit panel"]) {
  test(`several spaces typed ${where} stay, on the canvas and the site (#3204)`, async ({
    app,
    folder,
  }) => {
    await editRichText(answer());
    const typed = where === "on the canvas" ? answer() : inPanel();
    await typed.click();
    await placeCaret(typed, "end");
    await page.keyboard.type(" open   9 to 5");
    await editor(page).selectSection();
    // `innerText` has the spaces a person sees.
    const seen = () => answer().evaluate((element) => (element as HTMLElement).innerText);
    await expect.poll(seen).toBe("We open \u00a0 9 to 5");
    const out = join(folder, "export");
    await stubFileDialogs(app, out);
    await exportFromEditor(page);
    const html = readFileSync(join(out, "index.html"), "utf8").replaceAll("&nbsp;", "\u00a0");
    expect(html).toContain("We open \u00a0 9 to 5");
  });
}

/** Where each word of `text` is drawn in it. */
const wordsAt = (text: Locator) =>
  text.evaluate((element) => {
    const { ownerDocument } = element;
    const own = element.getBoundingClientRect();
    const walker = ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const places: { word: string; left: number; top: number }[] = [];
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (const { 0: word, index } of (node.textContent ?? "").matchAll(/\S+/g)) {
        const range = ownerDocument.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        const { left, top } = range.getBoundingClientRect();
        places.push({
          word,
          left: Math.round(left - own.left),
          top: Math.round(top - own.top),
        });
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
  const lines = (words: Awaited<ReturnType<typeof wordsAt>>) =>
    words.map(({ word, top }) => ({ word, top }));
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

test("no word of a text of several lines moves as it's clicked into and out of (#1923)", async () => {
  const text = onCanvas("lines");
  await text.scrollIntoViewIfNeeded();
  const rest = await wordsAt(text);
  expect(new Set(rest.map(({ top }) => top)).size).toBeGreaterThan(2);
  await editRichText(text);
  expect(await wordsAt(text)).toEqual(rest);
  await editor(page).selectSection();
  await expect(text).not.toBeFocused();
  expect(await wordsAt(text)).toEqual(rest);
});
