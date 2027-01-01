import type { Locator, Page } from "@playwright/test";
import { RICH_TEXT_MENU } from "@webforge/engine/puck-dom";
import { testNode } from "@webforge/model/testing";
import { listenOnUsablePort } from "@webforge/publish/ports";
import {
  type ModelAnswer,
  type ModelServer,
  startModelServer,
} from "@webforge/test-utils/model-server";
import { changeHomePage } from "./ai-bridge.js";
import { editRichText } from "./canvas-click.js";
import { placeCaret, selectText } from "./caret.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import type { WebforgeApp } from "./launch.js";
import { turnOnAssistant } from "./model-server.js";
import { savedProps } from "./sites.js";
import { expect, test } from "./test.js";

// What a dialog over selected text puts back in it: a rewrite in the text's own lines, lists and
// alignment (#3111), and, once an AI app has changed the text under Link… or Rewrite…, nothing, which
// the person is told (#3104).

const PLAIN = "<p>Tell visitors what you do</p>";
const CHANGED = "<p>Tell all our customers about something else</p>";

test.use({
  siteFile: {
    name: "Texts",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        testNode("Section", "s", {
          layerName: "Opening times",
          content: [
            testNode("Text", "plain", { text: PLAIN }),
            testNode("Text", "claim", {
              text: "<p>Voted the best bread in Leeds</p>",
              examples: { text: true },
            }),
            testNode("Text", "address", { text: "<p>12 Mill Lane<br>Leeds</p>" }),
            testNode("Text", "sells", {
              text: "<p>We sell:</p><ul><li><p>Bread</p></li><li><p>Cakes</p></li></ul>",
            }),
          ],
        }),
        testNode("Faq", "faq", {
          title: "Questions",
          answersOpen: "all",
          openFirst: "first",
          items: [testNode("FaqItem", "q1", { question: "Parking?", answer: PLAIN })],
        }),
      ];
    },
  },
});

let page: Page;
let app: WebforgeApp;

test.beforeEach(async ({ app: launched, page: window }) => {
  page = window;
  app = launched;
  await sizeWindow(app, page, { width: 1366, height: 768 });
  await editor(page).left.getByRole("tab", { name: "Undo History" }).click();
});

const steps = () => editor(page).undoSteps;
/** The rich text of element `id` on the canvas. */
const textOf = (id: string) => editor(page).richText(id);
const linkDialog = () => page.getByRole("dialog", { name: "Link", exact: true });

/** Element `id`'s props in the site as saved. */
const saved = (id: string) => savedProps(page, id);

/** Selects all of `text`, which is being edited, and asks for a link to the page's section. */
async function linkToSection(text: Locator): Promise<void> {
  await selectText(text);
  await page.keyboard.press("ControlOrMeta+k");
  await linkDialog()
    .getByRole("combobox", { name: "Section" })
    .selectOption({ label: "Opening times" });
}

for (const { where, id, field } of [
  { where: "on the canvas", id: "plain", field: "text" },
  { where: "in the Edit panel", id: "q1", field: "answer" },
]) {
  test(`a link for a text an AI app changed ${where} goes nowhere, and the person is told (#3104)`, async () => {
    await editRichText(textOf(id));
    let text = textOf(id);
    if (where === "in the Edit panel") {
      text = editor(page).right.getByRole("textbox", { name: "Answer" });
      await text.click();
    }
    await linkToSection(text);
    await changeHomePage(app, page, "editText", { nodeId: id, field, text: CHANGED });
    await expect(textOf(id)).toHaveText("Tell all our customers about something else");
    await expect(steps()).toHaveCount(2);

    await linkDialog().getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/^Your link wasn't saved, as this text changed/)).toBeVisible();
    await expect(linkDialog()).toHaveCount(0);
    await expect.poll(async () => (await saved(id))?.[field]).toBe(CHANGED);
    // No link, so no anchor for it, and no step.
    expect((await saved("s"))?.advanced).toBeUndefined();
    await expect(steps()).toHaveCount(2);
  });
}

test("a link goes in, as one step, after an AI app changed another text and this one's look", async () => {
  await editRichText(textOf("plain"));
  await linkToSection(textOf("plain"));
  await changeHomePage(app, page, "editText", { nodeId: "address", field: "text", text: CHANGED });
  await changeHomePage(app, page, "updateFields", {
    nodeId: "plain",
    values: { lookItalic: true },
  });
  await expect(steps()).toHaveCount(3);

  await linkDialog().getByRole("button", { name: "Save", exact: true }).click();
  await expect(textOf("plain").locator("a")).toHaveText("Tell visitors what you do");
  await expect(steps()).toHaveCount(4);
  await expect
    .poll(async () => (await saved("s"))?.advanced)
    .toEqual({ anchorId: "opening-times" });
  await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(textOf("plain").locator("a")).toHaveCount(0);
  await expect.poll(async () => (await saved("s"))?.advanced).toBeUndefined();
});

test.describe("Rewrite, with a model that answers", () => {
  const answers: ModelAnswer[] = [];
  let server: ModelServer;
  const dialog = () => page.getByRole("dialog", { name: "Rewrite Text" });

  test.beforeEach(async () => {
    answers.length = 0;
    server = await startModelServer({ listen: listenOnUsablePort, answers });
    await turnOnAssistant(page, server);
  });
  test.afterEach(() => server.close());

  /** Selects all of the text of `id` and has it rewritten as `answer`, up to _Use This_. */
  async function rewrite(id: string, answer: string): Promise<void> {
    answers[server.requests.length] = { text: answer };
    await editRichText(textOf(id));
    await selectText(textOf(id));
    await editor(page)
      .canvas.locator(RICH_TEXT_MENU)
      .getByRole("combobox", { name: "Rewrite…" })
      .selectOption({ label: "Friendlier" });
    await expect(dialog().getByRole("button", { name: "Use This" })).toBeVisible();
  }
  const use = () => dialog().getByRole("button", { name: "Use This" }).click();
  const warning = () => dialog().getByText(/^Some of this text's formatting may not be kept/);

  test("keeps a text's line break and its bullets, each rewrite one step (#3111)", async () => {
    await rewrite("address", "Find us at 12 Mill Lane,\nLeeds");
    await expect(warning()).toHaveCount(0);
    await use();
    await expect(textOf("address").locator("br:not(.ProseMirror-trailingBreak)")).toHaveCount(1);
    await expect
      .poll(async () => (await saved("address"))?.text)
      .toBe("<p>Find us at 12 Mill Lane,<br>Leeds</p>");
    await expect(steps()).toHaveCount(2);
    await expect(steps().first()).toContainText("AI (Assistant)");

    await rewrite("sells", "We bake:\n\nRye bread\n\nCream cakes");
    await expect(warning()).toHaveCount(0);
    await use();
    await expect
      .poll(async () => (await saved("sells"))?.text)
      .toBe("<p>We bake:</p><ul><li><p>Rye bread</p></li><li><p>Cream cakes</p></li></ul>");
    await expect(steps()).toHaveCount(3);

    // Two line breaks in a row, typed in a bullet: one bullet still, with its blank line.
    await placeCaret(textOf("sells"), "end");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("Fresh daily");
    await rewrite("sells", "We bake:\n\nRye bread\n\nIced cakes\n\nFresh each day");
    await expect(warning()).toHaveCount(0);
    await use();
    await expect
      .poll(async () => (await saved("sells"))?.text)
      .toBe(
        "<p>We bake:</p><ul><li><p>Rye bread</p></li><li><p>Iced cakes<br><br>Fresh each day</p></li></ul>",
      );
    // What was typed is a step, and its rewrite the next.
    await expect(steps()).toHaveCount(5);

    // A sentence for the bullets: they'd go, and the dialog says so.
    await rewrite("sells", "We bake rye bread and cream cakes.");
    await expect(warning()).toBeVisible();
  });

  test("keeps an example's mark on a rewrite that's used, until it's typed in (#3122)", async () => {
    const marks = async () => (await saved("claim"))?.examples;
    await rewrite("claim", "Leeds says our bread is the best");
    await use();
    await expect
      .poll(async () => (await saved("claim"))?.text)
      .toBe("<p>Leeds says our bread is the best</p>");
    expect(await marks()).toEqual({ text: true });

    // Undone and redone, it's an example still.
    const bar = page.getByRole("banner");
    await bar.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(textOf("claim")).toHaveText("Voted the best bread in Leeds");
    await bar.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(textOf("claim")).toHaveText("Leeds says our bread is the best");
    await expect.poll(marks).toEqual({ text: true });

    await editRichText(textOf("claim"));
    await placeCaret(textOf("claim"), "end");
    await page.keyboard.type(" there is");
    await expect.poll(marks).toBeUndefined();
  });

  test("a suggestion for a text an AI app changed isn't used, and can be copied (#3104)", async () => {
    await rewrite("plain", "Come and see us");
    await changeHomePage(app, page, "editText", { nodeId: "plain", field: "text", text: CHANGED });
    await expect(steps()).toHaveCount(2);
    await use();
    const notice = page.getByText(/^The suggestion wasn't used, as this text changed/);
    await expect(notice).toBeVisible();
    await page.getByRole("button", { name: "Copy Suggestion" }).click();
    await expect(notice).toHaveCount(0);
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe("Come and see us");
    await expect.poll(async () => (await saved("plain"))?.text).toBe(CHANGED);
    await expect(steps()).toHaveCount(2);
  });
});
