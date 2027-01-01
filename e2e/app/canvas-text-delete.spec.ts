import type { Locator, Page } from "@playwright/test";
import { RICH_TEXT } from "@webforge/engine/puck-dom";
import { testNode } from "@webforge/model/testing";
import { editRichText } from "./canvas-click.js";
import { placeCaret, selectText } from "./caret.js";
import { editor } from "./editor.js";
import { inputMethod } from "./input-method.js";
import { expect, test } from "./test.js";

// Backspace and Delete in a rich text on the canvas edit the text, and nothing else (#3094). On a
// selected element Backspace empties its text, and Delete or Mod+Backspace deletes it: none of these
// may hear the key while its text is edited, above all when the editor has nothing to do with it.

const TEXTS = {
  words: "<p>First words here</p><p>Second words here</p>",
  list: "<ul><li><p>One loaf</p></li><li><p>Two loaves</p></li></ul>",
  quotation: "<blockquote><p>Best bread</p><p>In town</p></blockquote>",
};

test.use({
  siteFile: {
    name: "Texts",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        testNode("Section", "s", {
          content: Object.entries(TEXTS).map(([id, text]) => testNode("Text", id, { text })),
        }),
      ];
    },
  },
});

let page: Page;

test.beforeEach(async ({ page: window }) => {
  page = window;
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
});

const textOf = (id: keyof typeof TEXTS) =>
  editor(page).canvas.locator(`[data-puck-component="${id}"] ${RICH_TEXT}`);

/** Opens the text of `id`, and gives it with its paragraphs. */
async function open(id: keyof typeof TEXTS) {
  const text = textOf(id);
  await editRichText(text);
  return { text, paragraphs: text.locator("p") };
}

/**
 * A letter typed at the end of `text` arrives, so the keys before it are done with; all three
 * elements are still there, and every step is an edit of this text.
 */
async function onlyEdited(text: Locator): Promise<void> {
  await placeCaret(text, "end");
  await page.keyboard.type("!");
  await expect(text).toHaveText(/!$/);
  await expect(text).toBeFocused();
  for (const id of ["words", "list", "quotation"] as const) await expect(textOf(id)).toHaveCount(1);
  const steps = editor(page).undoSteps;
  await expect(steps.first()).toHaveText("Edited Text text");
  await expect(steps.filter({ hasNotText: "Edited Text text" })).toHaveText(["Opened page"]);
}

test("Backspace, in the middle, held down, at the start, over all of it and in an empty text", async () => {
  const { text, paragraphs } = await open("words");
  await placeCaret(paragraphs.first(), "end");
  await page.keyboard.press("Backspace");
  await expect(paragraphs).toHaveText(["First words her", "Second words here"]);
  await page.keyboard.down("Backspace");
  await page.keyboard.down("Backspace");
  await page.keyboard.up("Backspace");
  await expect(paragraphs).toHaveText(["First words h", "Second words here"]);
  await placeCaret(text, "start");
  await page.keyboard.press("Backspace");
  await onlyEdited(text);
  await expect(paragraphs).toHaveText(["First words h", "Second words here!"]);

  await selectText(text);
  await page.keyboard.press("Backspace");
  await expect(paragraphs).toHaveText([""]);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("New");
  await onlyEdited(text);
  await expect(paragraphs).toHaveText(["New!"]);
});

test("Delete, in the middle, at the end, over all of it and in an empty text", async () => {
  const { text, paragraphs } = await open("words");
  await placeCaret(paragraphs.last(), "start");
  await page.keyboard.press("Delete");
  await expect(paragraphs).toHaveText(["First words here", "econd words here"]);
  await placeCaret(text, "end");
  await page.keyboard.press("Delete");
  await onlyEdited(text);
  await expect(paragraphs).toHaveText(["First words here", "econd words here!"]);

  await selectText(text);
  await page.keyboard.press("Delete");
  await expect(paragraphs).toHaveText([""]);
  await page.keyboard.press("Delete");
  await page.keyboard.type("New");
  await onlyEdited(text);
  await expect(paragraphs).toHaveText(["New!"]);
});

// What each does to the words is the system's: a letter, a word or the whole line goes. The other
// paragraph is out of its reach. Backspace comes before any edit, as on Windows Alt+Backspace undoes
// one; words typed after each keep a text in the paragraph to put the caret in.
for (const held of ["Alt", "ControlOrMeta"]) {
  test(`both with ${held} held stay in their paragraph`, async () => {
    const { text, paragraphs } = await open("words");
    await placeCaret(text, "start");
    await page.keyboard.press(`${held}+Backspace`);
    await placeCaret(text, "end");
    await page.keyboard.press(`${held}+Backspace`);
    await page.keyboard.type("more");
    await expect(paragraphs.last()).toHaveText(/more$/);
    await placeCaret(paragraphs.last(), "start");
    await page.keyboard.press(`${held}+Delete`);
    await page.keyboard.type("more");
    await onlyEdited(text);
    await expect(paragraphs.first()).toHaveText("First words here");
  });
}

for (const [id, words] of [
  ["list", ["One loaf", "Two loaves!"]],
  ["quotation", ["Best bread", "In town!"]],
] as const) {
  test(`both at the ends of a ${id} keep its words`, async () => {
    const { text, paragraphs } = await open(id);
    await placeCaret(text, "end");
    await page.keyboard.press("Delete");
    // Twice: the first may take the paragraph out, and then there's nothing left to do.
    for (let time = 0; time < 2; time += 1) {
      await placeCaret(text, "start");
      await page.keyboard.press("Backspace");
    }
    await onlyEdited(text);
    await expect(paragraphs).toHaveText([...words]);
  });
}

test("Backspace while an input method composes is the input method's", async () => {
  const { text, paragraphs } = await open("words");
  await placeCaret(text, "end");
  const method = await inputMethod(page);
  await method.key();
  await method.compose("にほ");
  await method.key("Backspace");
  await method.compose("に");
  await method.commit("日本");
  await expect(paragraphs).toHaveText(["First words here", "Second words here日本"]);
  await onlyEdited(text);
});
