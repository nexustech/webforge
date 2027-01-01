import { testNode } from "@webforge/model/testing";
import { editRichText } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { expect, test } from "./test.js";

// On Windows, Alt+Backspace undoes and Alt+Shift+Backspace redoes, as Ctrl+Z and Ctrl+Y do. A text
// editor takes any Backspace for its own: straight after Enter the key did nothing, and after
// Shift+Enter it deleted the line break (#3094). In a dialog's own field: site-settings.spec.ts.

test.skip(process.platform !== "win32", "Windows' second Undo; on a Mac it deletes a word");

const TEXT = "<p>First words here</p>";

test.use({
  siteFile: {
    name: "Texts",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        testNode("Section", "s", {
          content: [testNode("Text", "words", { text: TEXT })],
        }),
        testNode("Faq", "faq", {
          title: "Questions",
          answersOpen: "all",
          openFirst: "first",
          items: [testNode("FaqItem", "q1", { question: "Parking?", answer: TEXT })],
        }),
      ];
    },
  },
});

for (const where of ["on the canvas", "in the Edit panel"] as const) {
  for (const { keys, left } of [
    { keys: "Enter", left: ["First words here more", ""] },
    { keys: "Shift+Enter", left: ["First words here more"] },
  ]) {
    test(`undoes and redoes straight after ${keys}, ${where}`, async ({ page }) => {
      const { richText, right } = editor(page);
      const onCanvas = where === "on the canvas";
      await editRichText(richText(onCanvas ? "words" : "q1"));
      const text = onCanvas
        ? richText("words")
        : right.getByRole("textbox", { name: "Answer", exact: true });
      if (!onCanvas) await text.click();
      await placeCaret(text, "end");
      await page.keyboard.type(" more");
      await page.keyboard.press(keys);
      await expect(text.locator("p")).toHaveText(left);

      await page.keyboard.press("Alt+Backspace");
      await expect(text.locator("p")).toHaveText(["First words here"]);
      await page.keyboard.press("Alt+Shift+Backspace");
      await expect(text.locator("p")).toHaveText(left);
    });
  }
}

test("undoes the last step with a section selected", async ({ page }) => {
  const { left, richText, selectSection, undoSteps } = editor(page);
  await left.getByRole("tab", { name: "Undo History" }).click();
  const text = richText("words");
  await editRichText(text);
  await placeCaret(text, "end");
  await page.keyboard.type(" more");
  await expect(undoSteps.first()).toHaveText("Edited Text text");
  await selectSection();

  await page.keyboard.press("Alt+Backspace");
  await expect(text).toHaveText("First words here");
});
