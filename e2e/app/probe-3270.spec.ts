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
  for (const name of ["Cmd+/", "Cmd+Option+Down", "Cmd+Shift+V", "Cmd+U"] as const) {
    test(`P: ${name} for real, ${place}`, async ({ app, page }) => {
      const field = await open(page);
      await placeCaret(field, "end");
      await app.evaluate(({ clipboard }) => clipboard.writeText("pasted"));
      await front(app, false);
      await settle(page);
      const before = await state(page, id, field);
      key(KEYS[name]);
      await settle(page, 1_500);
      const dialogs = await page.getByRole("dialog").allInnerTexts();
      say(`P ${place}, ${name}`, {
        before,
        after: await state(page, id, field),
        dialogs: dialogs.map((each) => each.slice(0, 80)),
      });
    });
  }

  test(`Q: arrows with text in it, ${place}`, async ({ app, page }) => {
    const field = await open(page);
    await front(app, false);
    await settle(page);
    await app.evaluate(({ Menu }) => {
      const kept = globalThis as unknown as { hits: string[] };
      kept.hits = [];
      Menu.setApplicationMenu = () => undefined;
      const walk = (items: Electron.MenuItem[]) => {
        for (const each of items) {
          if (each.submenu) walk(each.submenu.items);
          else if (!each.role && each.type !== "separator") {
            const { label } = each;
            each.click = (() => kept.hits.push(label)) as never;
          }
        }
      };
      walk(Menu.getApplicationMenu()?.items ?? []);
    });
    for (const caret of ["end", "start"] as const) {
      // Cmd+/ last, as the control: the menu bar takes it.
      for (const name of ["Cmd+Up", "Cmd+Down", "Cmd+Left", "Cmd+Right", "Cmd+/"] as const) {
        await placeCaret(field, caret);
        key(KEYS[name]);
        await settle(page, 400);
        const chosen = await app.evaluate(() =>
          (globalThis as unknown as { hits: string[] }).hits.splice(0),
        );
        say(`Q ${place}, ${caret}, ${name}`, [chosen, await textIn(field)]);
      }
    }
  });
}

const windows = (app: WebforgeApp) =>
  Promise.race([
    app
      .evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((each) => [
          each.getTitle(),
          each.isVisible(),
          each.isMinimized(),
          each.isFocused(),
        ]),
      )
      .catch((error: unknown) => `no app: ${String(error).slice(0, 120)}`),
    new Promise<string>((done) => setTimeout(() => done("no answer"), 5_000)),
  ]);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("R: what Close is in the menu bar, and Cmd+W in the editor alone", async ({ app, page }) => {
  const menus = await app.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items ?? []).map((top) => [
      top.label,
      (top.submenu?.items ?? []).map((each) => [each.label, each.role, each.accelerator]),
    ]),
  );
  say(
    "R menus",
    menus.filter(([label]) => /^(File|Window)$/.test(String(label))),
  );
  await front(app, false);
  key('keystroke "w" using command down');
  await wait(2_500);
  say("R after Cmd+W", await windows(app));
  key('keystroke "m" using command down');
  await wait(2_500);
  say("R after Cmd+M, the control", await windows(app));
  await settle(page, 1).catch(() => undefined);
});

test("S: Help in front, Cmd+W then Cmd+M as the control", async ({ app, page }) => {
  const opened = app.waitForEvent("window");
  await page.keyboard.press("F1");
  const help = await opened;
  await help.waitForLoadState("domcontentloaded");
  await settle(help);
  await front(app, true);
  key('keystroke "w" using command down');
  await wait(2_000);
  say("S after Cmd+W", await windows(app));
  key('keystroke "m" using command down');
  await wait(2_500);
  say("S after Cmd+M", await windows(app));
});
