import { execFileSync } from "node:child_process";
import type { Locator, Page } from "@playwright/test";
import { componentSelector } from "@webforge/engine/puck-dom";
import { testNode } from "@webforge/model/testing";
import { editOnCanvas, editRichText } from "./canvas-click.js";
import { placeCaret } from "./caret.js";
import { editor, showUndoHistoryAtStart } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { test } from "./test.js";

// Throwaway (#3270, #3287): says what happens, expects nothing of it. Not to be merged.

test.skip(process.platform !== "darwin", "macOS only");

const say = (what: string, seen: unknown) =>
  process.stdout.write(`SEEN ${what}: ${JSON.stringify(seen)}\n`);
const settle = (page: Page, ms = 700) =>
  page.evaluate((wait) => new Promise((done) => setTimeout(done, wait)), ms);
const osa = (script: string): string => {
  try {
    return execFileSync("osascript", ["-e", script], { timeout: 30_000, encoding: "utf8" }).trim();
  } catch (error) {
    return `osascript failed: ${String(error).slice(0, 300)}`;
  }
};
const key = (what: string) => osa(`tell application "System Events" to ${what}`);
const front = (app: WebforgeApp, help: boolean) =>
  app.evaluate(({ app: self, BrowserWindow }, wantHelp) => {
    self.focus({ steal: true });
    const windows = BrowserWindow.getAllWindows().filter((each) => each.isVisible());
    const isHelp = (each: (typeof windows)[number]) => each.webContents.getURL().includes("help");
    windows.find((each) => isHelp(each) === wantHelp)?.focus();
  }, help);

const KEYS = {
  "Cmd+Delete": "key code 51 using command down",
  "Cmd+Up": "key code 126 using command down",
  "Cmd+Down": "key code 125 using command down",
  "Cmd+Left": "key code 123 using command down",
  "Cmd+Right": "key code 124 using command down",
  "Cmd+Option+Up": "key code 126 using {command down, option down}",
  "Cmd+Option+Down": "key code 125 using {command down, option down}",
  "Cmd+/": 'keystroke "/" using command down',
  "Cmd+Shift+V": 'keystroke "v" using {command down, shift down}',
  "Cmd+U": 'keystroke "u" using command down',
  "Cmd+I": 'keystroke "i" using command down',
  "Cmd+K": 'keystroke "k" using command down',
  // The control: the menu bar's, whatever is being typed in.
  "Cmd+Option+=": 'keystroke "=" using {command down, option down}',
};

const TEXT = "<p>First words here</p>";
test.use({
  launch: { afterStart: showUndoHistoryAtStart },
  siteFile: {
    name: "Texts",
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [
        testNode("Section", "s", {
          content: [
            testNode("Heading", "h", { text: "Our bread" }),
            testNode("Text", "words", { text: TEXT }),
          ],
        }),
        testNode("Faq", "faq", {
          title: "Questions",
          answersOpen: "all",
          openFirst: "first",
          items: [
            testNode("FaqItem", "q1", { question: "Parking?", answer: TEXT }),
            testNode("FaqItem", "q2", { question: "Dogs?", answer: TEXT }),
          ],
        }),
      ];
    },
  },
});

const PLACES: Record<string, { id: string; open: (page: Page) => Promise<Locator> }> = {
  "plain panel field": {
    id: "q1",
    open: async (page) => {
      await editRichText(editor(page).richText("q1"));
      const field = editor(page).right.getByRole("textbox", { name: "Question", exact: true });
      await field.click();
      return field;
    },
  },
  "rich panel field": {
    id: "q1",
    open: async (page) => {
      await editRichText(editor(page).richText("q1"));
      const field = editor(page).right.getByRole("textbox", { name: "Answer", exact: true });
      await field.click();
      return field;
    },
  },
  "rich text on the page": {
    id: "words",
    open: async (page) => {
      await editRichText(editor(page).richText("words"));
      return editor(page).richText("words");
    },
  },
  "plain text on the page": {
    id: "h",
    open: async (page) => {
      const field = editor(page).canvas.locator(`${componentSelector("h")} [contenteditable]`);
      await editOnCanvas(field);
      return field;
    },
  },
};

const textIn = (field: Locator) =>
  field
    .evaluate(
      (each) => (each as HTMLInputElement).value ?? (each as HTMLElement).innerText,
      undefined,
      { timeout: 2_000 },
    )
    .catch(() => "the field is gone");

const state = async (page: Page, id: string, field: Locator) => ({
  text: await textIn(field),
  onPage: await editor(page).canvas.locator(componentSelector(id)).count(),
  steps: await editor(page).undoSteps.allInnerTexts(),
});

for (const [place, { id, open }] of Object.entries(PLACES)) {
  for (const caret of ["end", "start", "empty"] as const) {
    test(`L: Cmd+Delete for real, ${place}, ${caret}`, async ({ app, page }) => {
      const field = await open(page);
      if (caret === "empty") {
        await page.keyboard.press("Meta+a");
        await page.keyboard.press("Backspace");
      } else await placeCaret(field, caret);
      await front(app, false);
      await settle(page);
      const before = await state(page, id, field);
      const said = key(KEYS["Cmd+Delete"]);
      await settle(page, 1_500);
      say(`L ${place}, ${caret}`, { before, after: await state(page, id, field), said });
    });
  }

  test(`M: which keys choose a menu item, ${place}`, async ({ app, page }) => {
    test.setTimeout(150_000);
    const field = await open(page);
    await front(app, false);
    await settle(page);
    await app.evaluate(({ Menu, clipboard }) => {
      clipboard.writeText("pasted");
      const kept = globalThis as unknown as { hits: string[] };
      kept.hits = [];
      Menu.setApplicationMenu = () => undefined;
      const walk = (items: Electron.MenuItem[]) => {
        for (const each of items) {
          if (each.submenu) walk(each.submenu.items);
          else if (!each.role && each.type !== "separator") {
            const { label, enabled } = each;
            each.click = (() => kept.hits.push(`${label}${enabled ? "" : " (off)"}`)) as never;
          }
        }
      };
      walk(Menu.getApplicationMenu()?.items ?? []);
    });
    for (const caret of ["end", "start", "empty"] as const) {
      for (const [name, script] of Object.entries(KEYS)) {
        await field.focus({ timeout: 3_000 }).catch(() => undefined);
        if (caret === "empty") {
          await page.keyboard.press("Meta+a");
          await page.keyboard.press("Backspace");
        } else await placeCaret(field, caret).catch(() => undefined);
        const before = await textIn(field);
        key(script);
        await settle(page, 300);
        const chosen = await app.evaluate(() => {
          const kept = globalThis as unknown as { hits: string[] };
          return kept.hits.splice(0);
        });
        say(`M ${place}, ${caret}, ${name}`, [chosen, before, await textIn(field)]);
      }
    }
  });
}

const windows = (app: WebforgeApp) =>
  Promise.race([
    app
      .evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((each) => [each.getTitle(), each.isVisible()]),
      )
      .catch((error: unknown) => `no app: ${String(error).slice(0, 120)}`),
    new Promise<string>((done) => setTimeout(() => done("no answer"), 5_000)),
  ]);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("N: Cmd+W with Help in front", async ({ app, page }) => {
  const opened = app.waitForEvent("window");
  await page.keyboard.press("F1");
  const help = await opened;
  await help.waitForLoadState("domcontentloaded");
  await settle(help);
  await front(app, true);
  const before = await windows(app);
  key('keystroke "w" using command down');
  await wait(2_000);
  say("N", { before, after: await windows(app) });
});

test("O: Cmd+W over Settings, a choice changed", async ({ app, page }) => {
  await page.keyboard.press("Meta+,");
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.waitFor();
  await dialog
    .getByRole("combobox")
    .first()
    .selectOption({ index: 1 })
    .catch(() => undefined);
  await front(app, false);
  const before = await windows(app);
  key('keystroke "w" using command down');
  await wait(2_500);
  const dialogs = page.isClosed()
    ? "the window is closed"
    : await page.getByRole("dialog").or(page.getByRole("alertdialog")).allInnerTexts();
  say("O", { before, after: await windows(app), dialogs });
});
