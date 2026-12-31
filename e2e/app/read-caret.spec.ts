import type { Locator, Page } from "@playwright/test";
import { RICH_TEXT, RICH_TEXT_MENU } from "@webforge/engine/puck-dom";
import { testNode } from "@webforge/model/testing";
import { editRichText } from "./canvas-click.js";
import { placeCaret, selectText } from "./caret.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expect, test } from "./test.js";

// What a person does in rich text acts where the caret is, on a page too busy to tell the editor
// that it has moved (#3079, #3094, #3192). A busy page is late with `selectionchange`; here it never
// comes, so no test depends on how fast the computer is.

const TEXT = "<p>First words here</p><p>Second words here</p>";

test.use({
  siteFile: {
    name: "Texts",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        testNode("Section", "s", { content: [testNode("Text", "words", { text: TEXT })] }),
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

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
});

/** Keeps the browser's own `selectionchange` from the editor of `text`; one sent to it still comes. */
const holdNotices = (text: Locator) =>
  text.evaluate((element) => {
    element.ownerDocument.defaultView?.addEventListener(
      "selectionchange",
      (event) => {
        if (event.isTrusted) event.stopImmediatePropagation();
      },
      true,
    );
  });

const paragraphs = (text: Locator) => text.locator("p").allTextContents();

const SIDES = [
  {
    where: "on the canvas",
    open: async () => {
      const text = editor(page).canvas.locator(`[data-puck-component="words"] ${RICH_TEXT}`);
      await editRichText(text);
      return { text, tools: editor(page).canvas.locator(RICH_TEXT_MENU) };
    },
  },
  {
    where: "in the Edit panel",
    open: async () => {
      await editRichText(editor(page).canvas.locator(`[data-puck-component="q1"] ${RICH_TEXT}`));
      const { right } = editor(page);
      const text = right.getByRole("textbox", { name: "Answer", exact: true });
      await text.click();
      return { text, tools: right };
    },
  },
];

for (const { where, open } of SIDES) {
  test.describe(where, () => {
    test("each key acts at the caret", async () => {
      const { text } = await open();
      await placeCaret(text, "start");
      await holdNotices(text);

      await placeCaret(text, "end");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Third");
      await expect
        .poll(() => paragraphs(text))
        .toEqual(["First words here", "Second words here", "Third"]);

      await placeCaret(text, "start");
      await page.keyboard.press("Delete");
      await expect
        .poll(() => paragraphs(text))
        .toEqual(["irst words here", "Second words here", "Third"]);

      await placeCaret(text, "end");
      await page.keyboard.press("Backspace");
      await expect
        .poll(() => paragraphs(text))
        .toEqual(["irst words here", "Second words here", "Thir"]);

      await placeCaret(text, "start");
      await page.keyboard.press("Shift+Enter");
      await expect(text.locator("p").first().locator("br")).toHaveCount(1);
      await expect(text.locator("p").nth(2).locator("br")).toHaveCount(0);

      await selectText(text);
      await page.keyboard.press("ControlOrMeta+x");
      await expect.poll(() => paragraphs(text)).toEqual([""]);
      await page.keyboard.press("ControlOrMeta+v");
      await expect.poll(async () => (await paragraphs(text)).at(-1)).toBe("Thir");

      await selectText(text);
      await page.keyboard.type("New");
      await expect.poll(() => paragraphs(text)).toEqual(["New"]);
    });

    test("a selection made just after the focus stays, and is linked (#3192)", async () => {
      const { text } = await open();
      await placeCaret(text, "start");
      await holdNotices(text);
      const selected = await text.evaluate(async (element) => {
        const selection = element.ownerDocument.getSelection();
        element.blur();
        element.focus();
        selection?.selectAllChildren(element);
        // The editor's own timer, 20 ms after the focus, has run by then.
        await new Promise((resolve) => setTimeout(resolve, 100));
        return selection?.toString() ?? "";
      });
      expect(selected).toContain("Second words here");
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog", { name: "Link", exact: true })).toBeVisible();
    });

    test("a format button works on the text just selected", async () => {
      const { text, tools } = await open();
      await placeCaret(text, "start");
      await holdNotices(text);
      await selectText(text);
      await tools.getByRole("button", { name: "Bold", exact: true }).click();
      await expect(text.locator("strong")).toHaveText(["First words here", "Second words here"]);
    });

    test("an input method's words arrive whole, at the caret", async () => {
      const { text } = await open();
      await placeCaret(text, "start");
      await holdNotices(text);
      const cdp = await page.context().newCDPSession(page);
      const compose = (words: string) =>
        cdp.send("Input.imeSetComposition", {
          text: words,
          selectionStart: words.length,
          selectionEnd: words.length,
        });
      await placeCaret(text, "end");
      await cdp.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "Process",
        code: "KeyN",
        windowsVirtualKeyCode: 229,
      });
      await compose("に");
      await compose("にほ");
      await cdp.send("Input.insertText", { text: "日本" });
      await expect
        .poll(() => paragraphs(text))
        .toEqual(["First words here", "Second words here日本"]);

      // One that starts straight after the focus, still open when the editor's timer runs.
      await text.evaluate((element) => {
        element.blur();
        element.focus();
      });
      await compose("ご");
      await text.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
      await cdp.send("Input.insertText", { text: "語" });
      await expect
        .poll(() => paragraphs(text))
        .toEqual(["First words here", "Second words here日本語"]);
    });

    test("Undo has the same steps as on a page that keeps up", async () => {
      const steps = editor(page).undoSteps;
      const { text } = await open();
      const before = await steps.count();
      /** Types, moves the caret and splits the text, leaves it, and gives the new steps' names. */
      const edit = async () => {
        await placeCaret(text, "start");
        await page.keyboard.type("Our ");
        await placeCaret(text, "end");
        await page.keyboard.press("Enter");
        await page.keyboard.type("Third");
        await expect
          .poll(() => paragraphs(text))
          .toEqual(["Our First words here", "Second words here", "Third"]);
        await editor(page).selectSection();
        await expect.poll(() => steps.count()).toBeGreaterThan(before);
        const names = await steps.allTextContents();
        return names.slice(0, names.length - before);
      };
      const usual = await edit();
      for (const _step of usual) await page.keyboard.press("ControlOrMeta+z");
      await expect(steps).toHaveCount(before + usual.length);
      const again = await open();
      await expect
        .poll(() => paragraphs(again.text))
        .toEqual(["First words here", "Second words here"]);
      await holdNotices(again.text);
      expect(await edit()).toEqual(usual);
    });
  });
}
