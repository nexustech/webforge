import type { Page } from "@playwright/test";
import { askAiBridge as ask } from "./ai-bridge.js";
import { editor, showUndoHistoryAtStart } from "./editor.js";
import { answerQuestion } from "./questions.js";
import { expect, test } from "./test.js";

// AI apps' commands (F-AI-1, 4.8): main forwards a tool call to the window, which runs it through
// the command layer as one undo step labelled for the app; a change to every page asks first (D7).

// The Undo History panel shown as the app starts, before the canvas is waited for.
test.use({ launch: { afterStart: showUndoHistoryAtStart } });

const canvas = (page: Page) => editor(page).canvas;
const step = (page: Page, label: string) =>
  page.getByRole("list", { name: "Undo History" }).getByRole("button", { name: label });

test("an AI app adds a section and changes the theme, each one undo step", async ({
  app,
  page,
}) => {
  const outline = (await ask(app, { kind: "query", name: "outline", input: {} })) as {
    status: string;
    data: { homePageId: string };
  };
  expect(outline.status).toBe("done");

  const added = await ask(app, {
    kind: "command",
    name: "addNode",
    input: {
      location: { kind: "page", pageId: outline.data.homePageId },
      type: "Hero",
      values: { title: "Fresh bread every morning" },
      index: 0,
    },
    app: "Claude",
  });
  expect(added).toMatchObject({ status: "done", label: "AI (Claude): Added Hero" });
  await expect(canvas(page).getByText("Fresh bread every morning")).toBeVisible();
  await expect(step(page, "AI (Claude): Added Hero")).toBeVisible();

  // Checking a theme change asks nothing and changes nothing (AS-6): a pale main colour.
  const pale = { colors: { primary: { l: 0.85, c: 0.12, h: 150 } } };
  expect(
    await ask(app, { kind: "query", name: "checkThemeTokens", input: { tokens: pale } }),
  ).toMatchObject({
    status: "done",
    data: { changes: [{ path: "colors.primary" }], contrast: { fixes: { "colors.primary": {} } } },
  });
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  // The theme is on every page: the window asks the person first. Its answer says what the
  // change leaves hard to read, through the window's bridge as an AI app gets it.
  const theme = ask(app, {
    kind: "command",
    name: "setThemeTokens",
    input: { tokens: { spacing: "roomy", ...pale } },
    app: "Claude",
  });
  const question = page.getByRole("alertdialog");
  await expect(question).toHaveAccessibleName("Allow Claude to Change the Theme?");
  await answerQuestion(question, "Allow", "The question to allow the theme's change");
  expect(await theme).toMatchObject({
    status: "done",
    label: "AI (Claude): Changed the theme",
    contrast: { fixes: { "colors.primary": {} } },
  });
  await expect(step(page, "AI (Claude): Changed the theme")).toBeVisible();

  // It chooses another theme from the ones the person has, in the same words (#2109), and the
  // person is asked in theirs.
  expect(await ask(app, { kind: "query", name: "themeChoices", input: {} })).toMatchObject({
    status: "done",
    data: { themes: expect.arrayContaining([expect.objectContaining({ id: "bistro" })]) },
  });
  const switched = ask(app, {
    kind: "command",
    name: "switchTheme",
    input: { theme: "bistro" },
    app: "Claude",
  });
  await expect(question).toHaveAccessibleName("Allow Claude to Switch to the Theme “Bistro”?");
  await answerQuestion(question, "Allow", "The question to allow the switch of theme");
  expect(await switched).toMatchObject({
    status: "done",
    label: "AI (Claude): Changed theme to “Bistro”",
  });
  await expect(step(page, "AI (Claude): Changed theme to “Bistro”")).toBeVisible();

  // Undo takes an AI app's steps back as any other.
  const undo = page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await undo.click();
  await undo.click();
  await expect(canvas(page).getByText("Fresh bread every morning")).toHaveCount(0);
});

test("an AI app builds a page in one plan: Features, an FAQ and a Table, with their items (#1249)", async ({
  app,
  page,
}) => {
  const outline = (await ask(app, { kind: "query", name: "outline", input: {} })) as {
    data: { homePageId: string };
  };
  const location = { kind: "page", pageId: outline.data.homePageId };
  const plan = ask(app, {
    kind: "command",
    name: "plan",
    input: {
      title: "Build the home page",
      commands: [
        {
          name: "addNode",
          input: {
            location,
            type: "Features",
            values: {
              items: [
                { type: "Feature", values: { title: "Same-day repairs" } },
                { type: "Feature", values: { title: "Guaranteed work" } },
              ],
            },
          },
        },
        {
          name: "addNode",
          input: {
            location,
            type: "Faq",
            values: {
              items: [{ type: "FaqItem", values: { question: "Do you charge for a quote?" } }],
            },
          },
        },
        {
          name: "addNode",
          input: {
            location,
            type: "Section",
            values: {
              content: [
                {
                  type: "Table",
                  values: {
                    rows: [{ type: "TableRow", values: { cell1: "Tap washer", cell2: "£40" } }],
                  },
                },
              ],
            },
          },
        },
      ],
    },
    app: "Claude",
  });

  // One question for the whole page, and one undo step.
  await answerQuestion(page.getByRole("alertdialog"), "Allow", "The question to allow the page");
  expect(await plan).toMatchObject({ status: "done", label: "AI (Claude): Build the home page" });
  await expect(step(page, "AI (Claude): Build the home page")).toBeVisible();
  for (const text of [
    "Same-day repairs",
    "Guaranteed work",
    "Do you charge for a quote?",
    "Tap washer",
  ]) {
    await expect(canvas(page).getByText(text).first()).toBeVisible();
  }
  // The app's items in place of the samples.
  await expect(canvas(page).getByText("A good reason")).toHaveCount(0);
});

test("an AI app's request is busy while a question is open, and declined when cancelled", async ({
  app,
  page,
}) => {
  const theme = ask(app, {
    kind: "command",
    name: "setThemeTokens",
    input: { tokens: { spacing: "compact" } },
    app: "Claude",
  });
  await expect(page.getByRole("alertdialog")).toBeVisible();
  // While the person is asked, another request is busy, and doesn't replace the question.
  const busy = await ask(app, {
    kind: "command",
    name: "addPage",
    input: { title: "Menu" },
    app: "Claude",
  });
  expect(busy).toMatchObject({ status: "busy" });
  await answerQuestion(page.getByRole("alertdialog"), "Cancel", "The question to allow the theme");
  expect(await theme).toMatchObject({ status: "declined" });
});
