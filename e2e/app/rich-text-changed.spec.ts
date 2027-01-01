import type { Locator, Page } from "@playwright/test";
import { ACTION_BAR, RICH_TEXT_MENU } from "@webforge/engine/puck-dom";
import { testNode } from "@webforge/model/testing";
import { changeHomePage } from "./ai-bridge.js";
import { clickOnCanvas, editRichText } from "./canvas-click.js";
import { placeCaret, selectText } from "./caret.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import type { WebforgeApp } from "./launch.js";
import { addBlankPage, savedProps } from "./sites.js";
import { expect, test } from "./test.js";

// Rich text the canvas didn't write, or that something else changes. A text from an AI app is drawn
// and kept with its spaces, wherever its HTML has line ends (#3056). A change from outside draws the
// editor of a text typed in anew: the text buttons go with the old one, or work on the new one where
// the person was typing (#3077). One nobody typed in keeps its editor, and its buttons (#3183). The
// letters typed just before are kept where the focus leaves the text first (a button on the
// element's bar leaves it there: #2817).

/** Texts as an AI app may write them: a line's end between two formatted words, and in a line. */
const FORMATTED = "<p><strong>Open daily</strong>\n<em>from nine</em></p>";
const WRAPPED = "<p>Baked here\n  every day</p>";
const PLAIN = "<p>Tell visitors what you do</p>";
const HOURS = "<p>Open daily</p><p>Closed on feast days</p><p>Ring first</p>";

test.use({
  siteFile: {
    name: "Texts",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        testNode("Section", "s", {
          content: [
            testNode("Text", "formatted", { text: FORMATTED }),
            testNode("Text", "wrapped", { text: WRAPPED }),
            testNode("Text", "plain", { text: PLAIN }),
          ],
        }),
        testNode("Faq", "faq", {
          title: "Questions",
          answersOpen: "all",
          openFirst: "first",
          items: [
            testNode("FaqItem", "q1", {
              question: "Any parking?",
              answer: "<p>Yes, behind us</p>",
            }),
          ],
        }),
        testNode("Faq", "faq2", {
          title: "Visiting",
          answersOpen: "all",
          openFirst: "first",
          items: [testNode("FaqItem", "q2", { question: "When are you open?", answer: HOURS })],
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

const canvas = () => editor(page).canvas;
const steps = () => editor(page).undoSteps;
const banner = () => page.getByRole("banner");
/** The rich text of element `id` on the canvas. */
const textOf = (id: string) => editor(page).richText(id);
/** The text buttons on the selected element's bar. */
const buttons = () => canvas().locator(RICH_TEXT_MENU);

/** Selects the Section, which ends a text's editing session as one step. */
const leaveText = () => editor(page).selectSection();

/** The rich text of element `id` in the site as saved. */
const saved = async (id: string) => (await savedProps(page, id))?.text;

/** What a person sees of `text`: its words, and which of them start a line. */
const drawn = (text: Locator) =>
  text.evaluate((element) => {
    const { ownerDocument: doc } = element;
    const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const tops = new Set<number>();
    while (walker.nextNode() !== null) {
      const range = doc.createRange();
      range.selectNodeContents(walker.currentNode);
      for (const { top, width } of range.getClientRects()) if (width > 0) tops.add(Math.round(top));
    }
    return { words: (element as HTMLElement).innerText, lines: tops.size };
  });

/** The text buttons work on `text`: a bulleted list of it, which one Undo takes away. */
async function listWorks(text: Locator): Promise<void> {
  const words = (await text.textContent()) ?? "";
  await buttons().getByRole("button", { name: "Bulleted list" }).click();
  await expect(text.locator("ul > li")).toHaveText([words]);
  await banner().getByRole("button", { name: "Undo", exact: true }).click();
  await expect(text.locator("ul")).toHaveCount(0);
  await expect(text).toHaveText(words);
}

/** No text buttons on the bar of the element still selected, until a click in its text. */
async function buttonsWentUntilClicked(text: Locator): Promise<void> {
  await expect(buttons()).toHaveCount(0);
  await expect(canvas().locator(ACTION_BAR)).toBeVisible();
  await clickOnCanvas(text);
  await expect(text).toBeFocused();
  await expect(buttons()).toBeVisible();
  await listWorks(text);
}

/** Changes the text `plain` as an AI app does, through the editor's bridge. */
const changeFromAiApp = (app: WebforgeApp, text: string) =>
  changeHomePage(app, page, "editText", { nodeId: "plain", field: "text", text });

for (const { id, stored, words, kept } of [
  {
    id: "formatted",
    stored: FORMATTED,
    words: "Open daily from nine",
    kept: "<p><strong>Open daily</strong> <em>from nine!</em></p>",
  },
  {
    id: "wrapped",
    stored: WRAPPED,
    words: "Baked here every day",
    kept: "<p>Baked here every day!</p>",
  },
]) {
  test(`keeps the space at a line's end in an AI app's text, "${words}" (#3056)`, async () => {
    const text = textOf(id);
    await expect.poll(() => drawn(text)).toEqual({ words, lines: 1 });

    // Opened and left: no step.
    await editRichText(text);
    await leaveText();
    await expect(steps()).toHaveText(["Opened page"]);

    // One letter typed: the words and the line are as they were but for it.
    await editRichText(text);
    await placeCaret(text, "end");
    await page.keyboard.type("!");
    await expect.poll(() => drawn(text)).toEqual({ words: `${words}!`, lines: 1 });
    await leaveText();
    await expect(steps()).toHaveCount(2);
    await expect.poll(() => saved(id)).toBe(kept);

    // One Undo gives back the text as it was stored.
    await banner().getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => saved(id)).toBe(stored);
    await expect.poll(() => drawn(text)).toEqual({ words, lines: 1 });
  });
}

test("takes the text buttons away when the title bar's Undo or Redo changes the text (#3077)", async () => {
  const text = textOf("plain");
  await editRichText(text);
  const { x, y } = await editor(page).boxOf(text, "the text");
  await placeCaret(text, "end");
  // Undo pressed straight after the last letter: all of it goes, and Redo brings all of it back.
  await page.keyboard.type(" today");
  await banner().getByRole("button", { name: "Undo", exact: true }).click();
  await expect(text).toHaveText("Tell visitors what you do");
  await expect(buttons()).toHaveCount(0);
  await expect(canvas().locator(ACTION_BAR)).toBeVisible();
  // The text stays where it is as they go.
  expect(await editor(page).boxOf(text, "the text")).toMatchObject({ x, y });

  await banner().getByRole("button", { name: "Redo", exact: true }).click();
  await expect(text).toHaveText("Tell visitors what you do today");
  await buttonsWentUntilClicked(text);
});

test("takes the text buttons away when Find and Replace changes the text (#3077)", async () => {
  const text = textOf("plain");
  await editRichText(text);
  await placeCaret(text, "end");
  await page.keyboard.type(" today");
  await page.keyboard.press("ControlOrMeta+F");
  const { drawer } = editor(page);
  await drawer.getByRole("searchbox", { name: "Find" }).fill("visitors");
  await drawer.getByRole("textbox", { name: "Replace with" }).fill("customers");
  await drawer.getByRole("button", { name: "Replace All" }).click();
  await expect(text).toHaveText("Tell customers what you do today");
  await buttonsWentUntilClicked(text);
});

test("keeps the text buttons working as the Edit panel changes the text (#3183)", async () => {
  const text = textOf("q1");
  await editRichText(text);
  const field = editor(page).right.getByRole("textbox", { name: "Answer" });
  await field.click();
  await placeCaret(field, "end");
  const before = await text.elementHandle();
  await page.keyboard.type(" too");
  await expect(text).toHaveText("Yes, behind us too");
  // The letters went in the editor that was there, and are one step.
  expect(await text.evaluate((now, was) => now === was, before)).toBe(true);
  await expect(field).toBeFocused();
  await banner().getByRole("button", { name: "Undo", exact: true }).click();
  await expect(text).toHaveText("Yes, behind us");
  await expect(field).toHaveText("Yes, behind us");
  await expect(buttons()).toBeVisible();
  await listWorks(text);
});

for (const { after, elsewhere, undo } of [
  { after: "a letter typed in the Edit panel", elsewhere: false, undo: false },
  { after: "typing in another text too", elsewhere: true, undo: false },
  { after: "the title bar's Undo", elsewhere: true, undo: true },
]) {
  test(`the text buttons act on the paragraph the caret was left in, after ${after} (#3183)`, async () => {
    if (elsewhere) {
      await editRichText(textOf("plain"));
      await placeCaret(textOf("plain"), "end");
      await page.keyboard.type("!");
      await leaveText();
    }
    const text = textOf("q2");
    const [first, last] = [text.locator("p").first(), text.locator("p").last()];
    await editRichText(text);
    await placeCaret(first, "end");
    const field = editor(page).right.getByRole("textbox", { name: "Answer" });
    await field.click();
    await placeCaret(field, "end");
    await page.keyboard.type("!");
    await expect(last).toHaveText("Ring first!");
    if (undo) {
      await banner().getByRole("button", { name: "Undo", exact: true }).click();
      await expect(last).toHaveText("Ring first");
    }
    await buttons().getByRole("button", { name: "Bulleted list" }).click();
    await expect(text.locator("li")).toHaveText(["Open daily"]);
  });
}

test("the caret stays in its paragraph as its look is changed in the Edit panel, and undone (#3183)", async () => {
  const text = textOf("q2");
  await editRichText(text);
  await placeCaret(text.locator("p").first(), "end");
  const { right } = editor(page);
  const field = right.getByRole("textbox", { name: "Answer" });
  await field.click();
  await placeCaret(field.locator("p").first(), "end");
  await right.getByRole("radio", { name: "Align centre" }).click();
  await expect(text.locator("p").first()).toHaveCSS("text-align", "center");

  // The panel's own caret, after Undo.
  await field.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text.locator("p").first()).not.toHaveCSS("text-align", "center");
  await page.keyboard.type("!");
  await expect(field.locator("p")).toHaveText([
    "Open daily!",
    "Closed on feast days",
    "Ring first",
  ]);

  // And the canvas's, after all three changes.
  await buttons().getByRole("button", { name: "Bulleted list" }).click();
  await expect(text.locator("li")).toHaveText(["Open daily!"]);
});

test("the text buttons act on the words left selected as the Edit panel changes the text (#3183)", async () => {
  const text = textOf("q2");
  await editRichText(text);
  await selectText(text.locator("p").nth(1));
  const field = editor(page).right.getByRole("textbox", { name: "Answer" });
  await field.click();
  // Before the words, which move along.
  await placeCaret(field, "start");
  await page.keyboard.type("We are ");
  await expect(text.locator("p").first()).toHaveText("We are Open daily");
  await buttons().getByRole("button", { name: "Bold" }).click();
  await expect(text.locator("strong")).toHaveText(["Closed on feast days"]);
});

test("keeps the text buttons working after Ctrl/Cmd+Z in the text (#3077)", async () => {
  const text = textOf("plain");
  await editRichText(text);
  await placeCaret(text, "end");
  await page.keyboard.type(" today");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).toHaveText("Tell visitors what you do");
  await expect(text).toBeFocused();
  // The person types on in the new editor, and Undo takes that away too.
  await page.keyboard.type(" now");
  await expect(text).toHaveText("Tell visitors what you do now");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).toHaveText("Tell visitors what you do");
  await expect(text).toBeFocused();
  await expect(buttons()).toBeVisible();
  await selectText(text);
  await listWorks(text);
});

test("keeps the text buttons working after an AI app changes the text being typed (#3077)", async ({
  app,
}) => {
  const text = textOf("plain");
  await editRichText(text);
  await changeFromAiApp(app, "<p>Tell customers what you do</p>");
  await expect(text).toHaveText("Tell customers what you do");
  await expect(text).toBeFocused();
  await expect(buttons()).toBeVisible();
  await selectText(text);
  await listWorks(text);
});

test("keeps the last letters of a text whose page is left at once (#3077)", async () => {
  const shown = editor(page).toolbar.getByRole("combobox", { name: "Page shown" });
  await editor(page).right.getByRole("tab", { name: "Site", exact: true }).click();
  await addBlankPage(page, "About");
  await expect(textOf("plain")).toHaveCount(0);
  await shown.selectOption("Home");
  const text = textOf("plain");
  await editRichText(text);
  await placeCaret(text, "end");
  await page.keyboard.type(" today");
  // As a press on it does, before a page is chosen.
  await shown.focus();
  await shown.selectOption("About");
  await expect(text).toHaveCount(0);
  await expect(buttons()).toHaveCount(0);
  await expect.poll(() => saved("plain")).toBe("<p>Tell visitors what you do today</p>");
  await shown.selectOption("Home");
  await expect(text).toHaveText("Tell visitors what you do today");
});
