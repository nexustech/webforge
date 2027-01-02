import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, type Locator, type Page } from "@playwright/test";
import { componentSelector, RICH_TEXT_MENU } from "@webforge/engine/puck-dom";
import { listenOnUsablePort } from "@webforge/publish/ports";
import {
  MODEL_REPLY,
  type ModelServer,
  type ModelServerOptions,
  startModelServer,
} from "@webforge/test-utils/model-server";
import { aiAppRow } from "../ai-apps-rows.js";
import { askAiBridge } from "../ai-bridge.js";
import { timeForRun } from "../budget.js";
import { editRichText, overlapping, selectSection, sideBandOnPage } from "../canvas-click.js";
import { selectText } from "../caret.js";
import { editor, sideTab } from "../editor.js";
import {
  type FitFault,
  type FitRule,
  fitFaults,
  fitOf,
  movedFaults,
  narrowestColumn,
  widenColumn,
} from "../fits.js";
import type { WebforgeApp } from "../launch.js";
import { LONG_FILE, LONG_FOLDER, LONG_PAGE } from "../long-names.js";
import { answerInMain } from "../main-answers.js";
import { chooseFromMenu, chooseFromSubmenu, openTitleBarMenu } from "../menus.js";
import {
  askModelServer,
  assistantAsNew,
  draftedTexts,
  heldAnswer,
  turnOnAssistant,
} from "../model-server.js";
import { ownComponent, storedOwn } from "../own-components.js";
import { answerQuestion } from "../questions.js";
import { failSaves, saveStatus } from "../save-status.js";
import { settled } from "../settled.js";
import { readSite, stubFileDialogs } from "../sites.js";
import { ROUNDS, type Round } from "./rounds.js";
import { closeAll, folders, sectionFaults } from "./state.js";

// What dialog-fit's rounds open (#1433): every dialog, panel, menu and title bar control, how it's
// opened, the changes of state it's driven through, and the faults known and filed. A dialog or
// panel added later is added here, to CASES (docs/extending.md). Split out of dialog-fit.spec.ts
// (#1984).

/**
 * What the app's window shows (#2370): the editor, with the seeded site open, or the start screen,
 * once that site is closed.
 */
export type FitWindow = "editor" | "start";

/** The app, its page, what its window shows and the round it's in. */
export type Context = {
  readonly app: WebforgeApp;
  readonly page: Page;
  readonly window: FitWindow;
  readonly round: Round;
};

/**
 * What a case, or the title bar, is called in `window`, in reports and in {@link KNOWN_FAULTS}: a
 * fault known in one window never covers the other.
 */
export const nameIn = (name: string, window: FitWindow): string =>
  window === "start" ? `${name}, on the start screen` : name;

/** A change of state inside a dialog, through which its top stays put (rule 5). */
type Change = {
  readonly name: string;
  /** What it changes is in the editor's window alone, so the start screen's skips it. */
  readonly editorOnly?: true;
  run(target: Locator, context: Context): Promise<void>;
};

/** A dialog, menu or panel: how to open it, and the changes of state to drive in it. */
export type FitCase = {
  readonly name: string;
  readonly kind: "dialog" | "menu" | "panel";
  /**
   * The windows it's opened in; the editor's alone by default. One that opens on the start screen
   * too is opened there by the same `open` (#2370).
   */
  readonly windows?: readonly FitWindow[];
  /** Opens it, and gives the element measured: the dialog, the menu or the panel's region. */
  open(context: Context): Promise<Locator>;
  readonly changes?: readonly Change[];
  /** What it puts back once it's been checked, whether or not it passed. */
  after?(context: Context): Promise<void>;
  /**
   * It changes the seeded site in a way `after` can't put back (removing its destination, which
   * only a saved password could add again): the app is started again after it, on a fresh seeded
   * site, so no case depends on the order they run in. The cases after it start from a fresh app,
   * with nothing selected.
   */
  readonly changesTheSite?: true;
  /** Whether it's checked in `round` on this system; every round by default. */
  when?(round: Round): boolean;
};

/**
 * A fault found and filed, not yet fixed: the check asserts that exact rule still fails for that
 * case, in the rounds named, so a new fault in the same dialog still fails, and the fix fails the
 * check until it removes the entry.
 */
export type KnownFault = {
  /** The case's name; on the start screen, as {@link nameIn} gives it. */
  readonly case: string;
  readonly rule: FitRule;
  readonly issue: number;
  /** The rounds it shows in, by name; every round that checks the rule by default. */
  readonly rounds?: readonly string[];
  /** The systems it shows on; every one by default. Scrollbars and fonts differ between them. */
  readonly systems?: readonly NodeJS.Platform[];
  /**
   * The change of state it shows after, by name; any, or none, by default. Name it where the case
   * drives others, so the same rule broken after another change still fails.
   */
  readonly change?: string;
};

export const KNOWN_FAULTS: readonly KnownFault[] = [];

/** A case the start screen has as well as the editor (#2370). */
const BOTH: readonly FitWindow[] = ["editor", "start"];

/** Whether macOS's menu bar holds the menus, so the title bar has none (LF-13). */
const nativeMenus = process.platform === "darwin";

/** How long the check of a file may take: a compiler and a hidden view start for it (#2166). */
const CHECK_MS = timeForRun(30_000);

/** {@link LOSES}' name: as long as one can be, as its fields' labels are. */
const LOSES_NAME =
  "Prices, seasonal offers and what is in every box from the bakery, the tea room and all of our stores";

/** What {@link LOSES} and {@link LOSES_MORE} draw: a form, and more that won't be on the website. */
const LOSES_RENDER = `return <div className="modal p-4">{title}<progress /><form><input /></form></div>;`;

/** A section's code (#2165) with a form, and four more fields a new one holds something in. */
const LOSES = ownComponent(LOSES_RENDER, "", LOSES_NAME, {
  place: "section",
  fields: Object.fromEntries(
    ["title", "one", "two", "three", "four"].map((name, at) => [
      name,
      { kind: "text" as const, label: `${LOSES_NAME.slice(0, -2)} ${at}` },
    ]),
  ),
  defaults: { title: "Our prices", one: "Bread", two: "Cakes", three: "Pies", four: "Tea" },
});

/** One an AI makes, which says the same of its form. */
const AI_MADE_NAME = `${LOSES_NAME.slice(0, -3)} AI`;
const AI_MADE = ownComponent(LOSES_RENDER, "", AI_MADE_NAME);

/** A newer {@link LOSES}, with none of the four: what a use of it holds in them goes. */
const LOSES_MORE = ownComponent(LOSES_RENDER, "", LOSES_NAME, {
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Our prices" },
});

/**
 * A section made for the site whose code hasn't been kept on this computer, in every round's site:
 * on no page, so no other case's canvas changes. Its name is as long as one can be.
 */
export const KEPT_ELSEWHERE = storedOwn(
  "openingtimes0000",
  "Opening times, bank holidays and seasonal closures for the bakery, the tea room and all of our shops",
  "return <div>{title}</div>;",
);

/** Has main keep code again, once a case has held that. */
let trustAgain: (() => Promise<void>) | undefined;

/** Has main answer for itself again, once a case has given its list as damaged (#3165). */
let wholeAgain: (() => Promise<void>) | undefined;
const answersAgain = async () => {
  const again = wholeAgain;
  wholeAgain = undefined;
  await again?.();
};

/** `source` as a file called `name`, removed once the round is done. */
function codeFile(name: string, source: string): string {
  const folder = mkdtempSync(join(tmpdir(), "webforge-fit-code-"));
  folders.push(folder);
  const path = join(folder, name);
  writeFileSync(path, source);
  return path;
}

/** Page Settings' tabs, each chosen in turn (#1443): through which its top stays put. */
const pageSettingsTabs: readonly Change[] = ["Search engines", "Social & sharing", "General"].map(
  (tab): Change => ({
    name: `the ${tab} tab`,
    run: (target) => target.getByRole("tab", { name: tab, exact: true }).click(),
  }),
);

const canvas = (page: Page) => editor(page).canvas;

/** Selects the home page's Hero, from the canvas, and shows its Edit panel. */
async function selectHero(page: Page): Promise<Locator> {
  await canvas(page).locator(".site-hero h1").click();
  const panel = await sideTab(page, "Right", "Edit");
  await expect(panel.getByRole("heading", { name: "Hero", exact: true })).toBeVisible();
  return panel;
}

/** Picks `source`, in a file called `name`, with the Add panel's Add from a File…, and gives the panel. */
async function addFromFile(
  app: WebforgeApp,
  page: Page,
  name: string,
  source: string,
): Promise<Locator> {
  await stubFileDialogs(app, codeFile(name, source));
  const panel = await sideTab(page, "Left", "Add");
  await panel.getByRole("button", { name: "Add from a File…" }).click();
  return panel;
}

/** Opens the Site panel's actions for the page `title`, and gives its menu. */
async function pageActions(page: Page, title: string): Promise<Locator> {
  const panel = await sideTab(page, "Right", "Site");
  await panel
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: `Actions for “${title}”` })
    .click();
  return page.getByRole("menu");
}

/**
 * Opens the menu of a version seeded in the site, in Version History: the person's own, or one
 * {appName} saved, whose menu also has Keep This Version (#1494). The first of that name: a round
 * that runs past midnight saves another "Start of the day" with its first change on the new day,
 * as the app should, and the site is seeded with two so every round has that case (#2079).
 */
async function versionMenu(page: Page, name = "First draft"): Promise<Locator> {
  const panel = await sideTab(page, "Left", "Version History");
  await panel
    .getByRole("list", { name: "Versions" })
    .getByRole("button", { name: `More for “${name}”` })
    .first()
    .click();
  return page.getByRole("menu");
}

/** A dialog by role and name, once it shows. */
export async function shown(target: Locator): Promise<Locator> {
  await expect(target).toBeVisible();
  return target;
}

/** Clicks the tab `name` of `target`'s tab list. */
const tab = (name: string): Change => ({
  name: `the ${name} tab`,
  run: (target) => target.getByRole("tab", { name, exact: true }).click(),
});

/**
 * Field `label` (a textbox, or a spinbutton with `role`) given `text` and left, by a click on the
 * dialog's title: its problem shows under it as it's left (UR-3, #1756), which mustn't move the
 * dialog's top (rule 5).
 */
const leftWrong = (
  label: string,
  text: string,
  role: "textbox" | "spinbutton" = "textbox",
): Change => ({
  name: `${label} left wrong`,
  run: async (target) => {
    await target.getByRole(role, { name: label, exact: true }).fill(text);
    await target.getByRole("heading").first().click();
  },
});

/** Types `text` into `target`'s search box named `label`. */
const search = (label: string, text: string): Change => ({
  name: `a search for "${text}"`,
  run: (target) => target.getByLabel(label).fill(text),
});

/** Theme Studio's tab `name`, opened from the menu: its panel, once it's drawn (#1687). */
async function studioTab(app: WebforgeApp, page: Page, name: string): Promise<Locator> {
  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  const studio = await shown(page.getByRole("dialog", { name: "Theme Studio" }));
  await studio.getByRole("tab", { name, exact: true }).click();
  return shown(studio.getByRole("tabpanel", { name, exact: true }));
}

/**
 * Opens the picker of the seeded Hero's bottom padding grip with a click (#1830), checking the grip
 * is what's under the click, and the picker opens beside it and the band its side takes.
 */
async function openGripPicker(page: Page): Promise<Locator> {
  // The Edit panel first, where selectSection looks for the selection: the case mustn't depend
  // on the cases before it, and one of them (the Media dialog's) leaves the column on Media.
  await sideTab(page, "Right", "Edit");
  // The seeded page's one section is its Hero.
  const canvas = editor(page).canvas;
  const hero = canvas.locator(".site-hero").first();
  await selectSection(page, hero, "Hero");
  const grip = canvas.locator('.wf-grip[data-property="padding"][data-side="bottom"]');
  const box = await settled(grip, "the grip");
  // What's under the click, in the editor and in the canvas, when it isn't the grip.
  const under = await grip.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = element.ownerDocument.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
    );
    return hit === element ? "the grip" : (hit?.outerHTML.slice(0, 160) ?? "nothing");
  });
  const outer = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 160) ?? "nothing",
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(`${under} | ${outer.startsWith("<iframe") ? "the canvas" : outer}`).toBe(
    "the grip | the canvas",
  );
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const menu = await shown(page.getByRole("menu", { name: "Space inside Bottom" }));
  // Beside the grip and the band its side takes, never over them (UI rules §1): the side it
  // sets stays in sight. Read once it has settled, as a menu opens zooming in from 95% (#1964).
  const picker = await settled(menu, "the picker");
  const band = await sideBandOnPage(hero, "padding", "bottom");
  expect.soft(overlapping(picker, box), "the picker over its grip").toBe(false);
  expect.soft(overlapping(picker, band), "the picker over the side it sets").toBe(false);
  return menu;
}

/** Opens the assistant's settings from its panel, as they are before it's turned on. */
async function assistantSettings(page: Page): Promise<Locator> {
  const panel = await sideTab(page, "Left", "Assistant");
  await panel.getByRole("button", { name: "Set Up the Assistant…" }).click();
  return shown(page.getByRole("dialog", { name: "Assistant", exact: true }));
}

/** Opens the consent the assistant asks for as it's turned on, from its settings. */
async function assistantConsent(page: Page): Promise<Locator> {
  const settings = await assistantSettings(page);
  await settings.getByRole("button", { name: "Turn On…", exact: true }).click();
  return shown(page.getByRole("dialog", { name: "Turn On the Assistant?" }));
}

/** The assistant for a case, asking a stand-in model that gives `answers`. */
function standInAssistant(answers: ModelServerOptions["answers"] = []) {
  let server: ModelServer | undefined;
  const start = async () => {
    server = await startModelServer({ listen: listenOnUsablePort, answers });
    return server;
  };
  return {
    /** Turns it on at once, for a case about something else. */
    async turnOn(page: Page): Promise<void> {
      await turnOnAssistant(page, await start());
    },
    /** Turns it on as a person with a model on this computer does: LM Studio's setting takes no key. */
    async turnOnInSettings(page: Page): Promise<void> {
      const model = await start();
      await sideTab(page, "Left", "Assistant");
      await askModelServer(page, model);
      const consent = await assistantConsent(page);
      await expect(
        consent.getByText("Nothing leaves this computer: the model runs on it."),
      ).toBeVisible();
      await answerQuestion(consent, "Turn On", "The assistant's consent", { exact: true });
      expect(await closeAll(page), "the assistant's settings closed").toBe(true);
    },
    /** How many messages the model has had. */
    asked: () => server?.requests.length ?? 0,
    /**
     * Turns it off, as new: on, _Start a Site_ gains a question, and the panel has no _Set Up the
     * Assistant…_.
     */
    async turnOff(page: Page): Promise<void> {
      await assistantAsNew(page);
      const panel = await sideTab(page, "Left", "Assistant");
      await expect(panel.getByRole("button", { name: "Set Up the Assistant…" })).toBeVisible();
    },
    async stop(): Promise<void> {
      await server?.close();
      server = undefined;
    },
  };
}

/**
 * The Assistant panel with the assistant on (#2657): a reply, and the message box with a long
 * message in it.
 */
function assistantTurnedOn(): FitCase {
  const assistant = standInAssistant();
  const box = (panel: Locator) => panel.getByRole("textbox", { name: "Message the assistant" });
  const send = (panel: Locator) => panel.getByRole("button", { name: "Send", exact: true });
  return {
    name: "the Assistant panel, turned on",
    kind: "panel",
    open: async ({ page }) => {
      await assistant.turnOnInSettings(page);
      const panel = await sideTab(page, "Left", "Assistant");
      await expect(box(panel)).toBeVisible();
      return panel;
    },
    changes: [
      {
        name: "a message answered",
        run: async (panel) => {
          await box(panel).fill("Make the Hero's title shorter");
          await send(panel).click();
          await expect(panel.getByText(MODEL_REPLY), "the stand-in's reply shown").toBeVisible();
          expect(assistant.asked(), "messages the stand-in answered").toBe(1);
        },
      },
      {
        // The box grows with its text to a third of the panel, then scrolls inside itself (#2648).
        // Measured here: a box that never grew would keep every rule of the round.
        name: "a long message typed",
        run: async (panel) => {
          const heightOf = () => box(panel).evaluate((area) => area.getBoundingClientRect().height);
          const before = await heightOf();
          await box(panel).fill(
            Array.from({ length: 60 }, (_, line) => `Line ${line + 1} of a long message`).join(
              "\n",
            ),
          );
          await expect
            .poll(heightOf, { message: "the message box taller with a long message in it" })
            .toBeGreaterThan(before + 1);
          const grown = await box(panel).evaluate((area) => ({
            height: area.getBoundingClientRect().height,
            scrolls: area.scrollHeight - area.clientHeight,
          }));
          const room = await settled(
            panel.getByRole("tabpanel", { name: "Assistant", exact: true }),
            "the Assistant tab's panel",
          );
          const button = await settled(send(panel), "Send");
          expect
            .soft(grown.height, "the message box at most a third of the panel")
            .toBeLessThanOrEqual(room.height / 3 + 1);
          expect.soft(grown.scrolls, "the message box scrolling inside itself").toBeGreaterThan(1);
          expect.soft(button.y, "Send's top inside the panel").toBeGreaterThanOrEqual(room.y);
          expect
            .soft(button.y + button.height, "Send's bottom inside the panel")
            .toBeLessThanOrEqual(room.y + room.height + 0.5);
        },
      },
    ],
    after: async ({ page }) => {
      try {
        // The settings or the consent, when it stopped part-way.
        await closeAll(page);
        const panel = await sideTab(page, "Left", "Assistant");
        if (await box(panel).isVisible()) {
          await box(panel).fill("");
          const again = panel.getByRole("button", { name: "New Conversation" });
          // Off while nothing has been said, as in a round that drives no changes.
          if ((await again.getAttribute("aria-disabled")) !== "true") {
            await again.click();
            await expect(panel.getByText(MODEL_REPLY)).toHaveCount(0);
          }
        }
        await assistant.turnOff(page);
      } finally {
        await assistant.stop();
      }
    },
  };
}

/**
 * Its suggestion or draft, tried again: _Writing…_ for as long as `writing` is held, then why there
 * is none.
 */
const triedAgain = (
  assistant: ReturnType<typeof standInAssistant>,
  writing: ReturnType<typeof heldAnswer>,
  /** The messages the stand-in has had by then. */
  asked = 2,
): readonly Change[] => [
  {
    name: "another being written",
    run: async (target) => {
      await target.getByRole("button", { name: "Try Again" }).click();
      await expect(target.getByText(/^Writing/)).toBeVisible();
      await expect.poll(assistant.asked, "messages the stand-in had").toBe(asked);
    },
  },
  {
    name: "a failure",
    run: async (target) => {
      writing.letGo();
      await expect(target.getByRole("alert")).toBeVisible();
      await expect(target.getByRole("button", { name: "Try Again" })).toBeVisible();
    },
  },
];

/**
 * Rewrite's dialog (#873, #2845), from words selected in a Text it adds: its tallest, a suggestion
 * longer than its box that loses the Text's list, and says so.
 */
function rewriteText(): FitCase {
  const long = Array.from({ length: 40 }, (_, nth) => `Loaf ${nth + 1} is warm by seven.`);
  const failure = heldAnswer({ text: " " });
  const assistant = standInAssistant([{ text: long.join(" ") }, failure.answer]);
  const added = (page: Page) =>
    editor(page).canvas.getByRole("textbox", { name: "Text", exact: true });
  return {
    name: "Rewrite Text",
    kind: "dialog",
    open: async ({ page }) => {
      await assistant.turnOn(page);
      const add = await sideTab(page, "Left", "Add");
      await add.getByRole("button", { name: "Text", exact: true }).click();
      await editRichText(added(page));
      await selectText(added(page));
      await page.keyboard.insertText("We bake every morning:");
      await page.keyboard.press("Enter");
      // Two bullets, as a person types them.
      await page.keyboard.type("- Bread");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Cakes");
      await expect(added(page).locator("ul > li")).toHaveText(["Bread", "Cakes"]);
      await selectText(added(page));
      await editor(page)
        .canvas.locator(RICH_TEXT_MENU)
        .getByRole("combobox", { name: "Rewrite…" })
        .selectOption({ label: "Friendlier" });
      const dialog = await shown(page.getByRole("dialog", { name: "Rewrite Text" }));
      await expect(dialog.getByText("Loaf 40 is warm by seven.")).toBeVisible();
      await expect(
        dialog.getByText(/^Some of this text's formatting may not be kept/),
      ).toBeVisible();
      return dialog;
    },
    changes: triedAgain(assistant, failure),
    after: async ({ page }) => {
      try {
        failure.letGo();
        await closeAll(page);
        // What was typed in the Text it added, then the Text: each step shows before the next goes.
        const undo = page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
        const drawn = () =>
          added(page).evaluateAll((texts) => texts.map(({ innerHTML }) => innerHTML));
        for (let tries = 0; tries < 6 && (await added(page).count()) > 0; tries++) {
          const before = await drawn();
          await undo.click();
          await expect.poll(drawn, "the Text after an Undo").not.toEqual(before);
        }
        await expect(added(page)).toHaveCount(0);
        await assistant.turnOff(page);
      } finally {
        await assistant.stop();
      }
    },
  };
}

/** *Open in a Larger Editor…* (#1223): a Custom Code's HTML, in Advanced mode, which is put back. */
function largerCode(): FitCase {
  return {
    name: "a Custom Code's larger editor",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "View", "Use Advanced Mode");
      const add = await sideTab(page, "Left", "Add");
      // Elements go inside a Section, and the page has none.
      await add.getByRole("button", { name: "Section", exact: true }).click();
      await add.getByRole("tab", { name: "Elements" }).click();
      await add.getByRole("button", { name: "Custom Code", exact: true }).click();
      const edit = await sideTab(page, "Right", "Edit");
      await edit.getByRole("button", { name: "Open in a Larger Editor…" }).click();
      const dialog = await shown(page.getByRole("dialog", { name: "Custom Code: HTML" }));
      await expect(dialog.locator(".cm-editor")).toBeVisible();
      return dialog;
    },
    changes: [
      {
        name: "code longer than its box, a tag left open",
        run: async (target) => {
          const lines = Array.from({ length: 60 }, (_, nth) => `<p>Loaf ${nth + 1}</p>`);
          await target.getByRole("textbox", { name: "HTML" }).fill(["<div>", ...lines].join("\n"));
          await expect(target.getByText("Line 1: This <div> isn't closed")).toBeVisible();
        },
      },
    ],
    after: async ({ app, page }) => {
      await closeAll(page);
      const undo = page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
      await undo.click();
      await expect(editor(page).right.getByRole("textbox", { name: "HTML" })).toHaveCount(0);
      await undo.click();
      await chooseFromMenu(app, page, "View", "Use Simple Mode");
      await (await sideTab(page, "Left", "Add")).getByRole("tab", { name: "Sections" }).click();
    },
  };
}

/** How long a site made from Start a Site may take to open, and ask for its words. */
const NEW_SITE_MS = timeForRun(30_000);

/**
 * Words for Your Pages (5.20, #2845), which opens over a site made from _Start a Site_ with the
 * business described: every text the model was asked for, a line or two each. A café's are asked
 * for in two parts (#3155), so it's also shown part-way: the second being written, then failed,
 * with the texts it leaves, then refused, with the way to the assistant's settings (#3181), then
 * written after all.
 */
function wordsForYourPages(): FitCase {
  const drafts = (body: unknown) => draftedTexts(body, (nth) => `Words ${nth}, for a bakery.`);
  const failure = heldAnswer({ text: "not a list" });
  const laterFailure = heldAnswer({ text: "not a list" });
  const assistant = standInAssistant([
    drafts,
    drafts,
    failure.answer,
    drafts,
    laterFailure.answer,
    { refused: 401 },
    drafts,
  ]);
  return {
    name: "Words for Your Pages",
    kind: "dialog",
    // Another site is open after it, with a file of its own.
    changesTheSite: true,
    open: async ({ app, page }) => {
      await assistant.turnOn(page);
      const folder = mkdtempSync(join(tmpdir(), "webforge-fit-words-"));
      folders.push(folder);
      await stubFileDialogs(app, join(folder, "Rosa's.wforge"));
      await chooseFromMenu(app, page, "File", "Start a Site…");
      const start = await shown(page.getByRole("dialog", { name: "Start a site" }));
      await start.getByRole("radio", { name: "Food and drink" }).click();
      await start.getByRole("textbox", { name: "Business or site name" }).fill("Rosa's");
      await start
        .getByRole("textbox", { name: "Tell us about your business" })
        .fill("A bakery in Leeds, with a café.");
      for (let step = 0; step < 3; step++) {
        await start.getByRole("button", { name: "Next" }).click();
      }
      await start.getByRole("button", { name: "Create site" }).click();
      const dialog = page.getByRole("dialog", { name: "Words for Your Pages" });
      await expect(dialog).toBeVisible({ timeout: NEW_SITE_MS });
      await expect(dialog.getByRole("button", { name: "Use These" })).toBeVisible();
      expect(assistant.asked(), "messages for the two parts").toBe(2);
      return shown(dialog);
    },
    changes: [
      ...triedAgain(assistant, failure, 3),
      {
        name: "a later part being written",
        run: async (target) => {
          await target.getByRole("button", { name: "Try Again" }).click();
          await expect(target.getByText(/^Writing part 2 of 2/)).toBeVisible();
          await expect.poll(assistant.asked, "messages the stand-in had").toBe(5);
        },
      },
      {
        name: "a later part's failure",
        run: async (target) => {
          laterFailure.letGo();
          await expect(target.getByRole("alert")).toBeVisible();
          await expect(target.getByRole("button", { name: "Write the Rest" })).toBeVisible();
        },
      },
      {
        name: "a refusal the assistant's settings put right",
        run: async (target) => {
          await target.getByRole("button", { name: "Write the Rest" }).click();
          await expect(target.getByRole("button", { name: "Assistant Settings…" })).toBeVisible();
        },
      },
      {
        name: "the rest written",
        run: async (target) => {
          await target.getByRole("button", { name: "Write the Rest" }).click();
          await expect(target.getByRole("button", { name: "Try Again" })).toBeVisible();
          await expect(target.getByRole("alert")).toHaveCount(0);
        },
      },
    ],
    after: async () => {
      failure.letGo();
      laterFailure.letGo();
      await assistant.stop();
    },
  };
}

/**
 * How long each of Add Page › Blog's click, its first post's showing, and the switch back to Home
 * and its showing may take (#2481): 30 s each on CI, about twice the 14.5 s a slow Windows runner
 * once took Add Page › Blog, and more on a busy local machine.
 */
const ADD_BLOG_MS = timeForRun(30_000);

/** A new site saved and not opened, in its longest words: its file's name and its folder's (#3162). */
const NOT_MADE = {
  status: "failed",
  reason: "not-made",
  made: { fileName: LONG_FILE, folder: LONG_FOLDER },
};

/**
 * Has main answer `channel` with `answer`, a failure, as `button` is pressed: the form stays, with
 * why beside its buttons (#3162). Main answers for itself again after.
 */
async function refused(
  { app }: Context,
  target: Locator,
  button: string,
  channel: string,
  answer: unknown,
): Promise<void> {
  const mainAnswersAgain = await answerInMain(app, channel, { answer });
  await target.getByRole("button", { name: button, exact: true }).click();
  await expect(target.getByRole("alert")).toBeVisible();
  await mainAnswersAgain();
}

export const CASES: readonly FitCase[] = [
  // Dialogs.
  {
    name: "Start a Site",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "File", "Start a Site…");
      return shown(page.getByRole("dialog", { name: "Start a site" }));
    },
    changes: [
      {
        name: "a business chosen and named",
        run: async (target) => {
          await target.getByRole("radio", { name: "Food and drink" }).click();
          await target
            .getByRole("textbox", { name: "Business or site name" })
            .fill("Rosa's Bakery");
        },
      },
      ...[2, 3, 4].map(
        (step): Change => ({
          name: `step ${step}`,
          run: (target) => target.getByRole("button", { name: "Next" }).click(),
        }),
      ),
      {
        name: "no site made",
        run: (target, context) =>
          refused(context, target, "Create Site", "project:create", NOT_MADE),
      },
    ],
  },
  {
    // Its first step asks two more things while the assistant is on (QS-7, #3150).
    name: "Start a Site, the assistant on",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      // Never asked: the site isn't made.
      await turnOnAssistant(page, { baseUrl: "http://127.0.0.1:1234/v1" });
      await chooseFromMenu(app, page, "File", "Start a Site…");
      return shown(page.getByRole("dialog", { name: "Start a site" }));
    },
    changes: [
      {
        name: "a language chosen, with its longest note",
        run: async (target) => {
          const language = target.getByRole("combobox", { name: "Site language" });
          await language.selectOption({ label: "Arabic" });
          await expect(language).toHaveAccessibleDescription(/The layout stays left to right\.$/);
          // But for less than a pixel of its 32: a scroll stops on a whole pixel of the screen, which
          // at 125% leaves 0.15 px of the note outside. Not scrolled to, all of it is.
          await expect(
            target.getByText(/The layout stays left to right\.$/),
            "the note brought into view",
          ).toBeInViewport({ ratio: 0.97 });
        },
      },
      {
        name: "the business described",
        run: (target) =>
          target
            .getByRole("textbox", { name: "Tell us about your business" })
            .fill("A family bakery in Leeds. Warm and calm."),
      },
    ],
    after: ({ page }) => assistantAsNew(page),
  },
  {
    name: "New Site",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "File", "New Site…");
      return shown(page.getByRole("dialog", { name: "New Site" }));
    },
    changes: [
      {
        // In its longest words: the site saved, and not opened (#3162).
        name: "no site made",
        run: (target, context) => refused(context, target, "Create", "project:create", NOT_MADE),
      },
    ],
  },
  {
    name: "Theme Studio",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Site", "Theme Studio…");
      return shown(page.getByRole("dialog", { name: "Theme Studio" }));
    },
    changes: [
      tab("Colours"),
      tab("Text"),
      tab("Styles"),
      tab("Sections and elements"),
      // From a section, drawn as a page, to the tallest elements, drawn at their own size (#1712).
      ...["Hero", "Text", "Image", "EmbedMap"].map(
        (kind): Change => ({
          name: `Sections and elements' ${kind}`,
          run: async (target) => {
            await target
              .getByRole("combobox", { name: "Section or element to style" })
              .selectOption({ value: kind });
          },
        }),
      ),
      tab("Themes"),
    ],
  },
  {
    name: "Theme Studio, the list of the person's own themes damaged",
    kind: "dialog",
    open: async ({ app, page }) => {
      wholeAgain = await answerInMain(app, "themes:list", {
        answer: { themes: [], damaged: true },
      });
      await chooseFromMenu(app, page, "Site", "Theme Studio…");
      const studio = await shown(page.getByRole("dialog", { name: "Theme Studio" }));
      await studio.getByRole("tab", { name: "Themes", exact: true }).click();
      await expect(studio.getByRole("alert")).toBeVisible();
      return studio;
    },
    after: answersAgain,
  },
  {
    name: "Colour picker",
    kind: "dialog",
    open: async ({ app, page }) => {
      const colours = await studioTab(app, page, "Colours");
      await colours.getByRole("button", { name: "Brand Page", exact: true }).click();
      return shown(page.getByRole("dialog", { name: "Colour picker" }));
    },
  },
  {
    name: "Style This Hero",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await selectHero(page);
      await panel.getByRole("tab", { name: "Style" }).click();
      await panel.getByRole("button", { name: "Style This Hero…" }).click();
      return shown(page.getByRole("dialog", { name: "Style this Hero" }));
    },
  },
  {
    // An item that shows nothing: no preview, its place kept, why in the canvas's words (#1785).
    name: "Style This Contact buttons, none turned on",
    kind: "dialog",
    open: async ({ page }) => {
      const left = await sideTab(page, "Left", "Add");
      await left.getByRole("button", { name: "Contact buttons", exact: true }).click();
      const panel = await sideTab(page, "Right", "Edit");
      // Its buttons are turned on and off in the Style tab's Options, beside Style This.
      await panel.getByRole("tab", { name: "Style" }).click();
      for (const name of ["Call button", "Email button"]) {
        await panel.getByRole("switch", { name }).click();
        await expect(panel.getByRole("switch", { name })).not.toBeChecked();
      }
      await panel.getByRole("button", { name: "Style This Contact buttons…" }).click();
      const dialog = await shown(page.getByRole("dialog", { name: "Style this Contact buttons" }));
      await expect(
        dialog.getByText("Turn on Call, WhatsApp or Email in Style › Options"),
      ).toBeVisible();
      return dialog;
    },
  },
  {
    name: "Settings",
    kind: "dialog",
    windows: BOTH,
    open: async ({ page }) => {
      await page.keyboard.press("ControlOrMeta+Comma");
      return shown(page.getByRole("dialog", { name: "Settings", exact: true }));
    },
    // Each of its sections in turn, as its side list names them.
    changes: [
      {
        name: "each section",
        run: async (target, { page, round }) => {
          const sections = target.getByRole("navigation").getByRole("tab");
          const before = await fitOf(target);
          const moved: FitFault[] = [];
          for (const section of await sections.all()) {
            const name = (await section.textContent()) ?? "";
            await section.click();
            const fit = await fitOf(target);
            moved.push(...movedFaults(before, fit, `its ${name} section`));
            moved.push(
              ...fitFaults(fit, round.rules, 0, round.scale !== undefined).map((fault) => ({
                ...fault,
                says: `in ${name}, ${fault.says}`,
              })),
            );
          }
          sectionFaults.set(page, moved);
        },
      },
    ],
  },
  {
    name: "Page Settings",
    kind: "dialog",
    open: async ({ page }) => {
      await pageActions(page, "Home");
      await page.getByRole("menuitem", { name: "Page Settings…" }).click();
      return shown(page.getByRole("dialog", { name: /^Settings for / }));
    },
    changes: pageSettingsTabs,
  },
  // An ordinary page's: all its toggles, the longest form (#1443).
  {
    name: "Page Settings for About us",
    kind: "dialog",
    open: async ({ page }) => {
      await pageActions(page, "About us");
      await page.getByRole("menuitem", { name: "Page Settings…" }).click();
      return shown(page.getByRole("dialog", { name: "Settings for “About us”" }));
    },
    changes: pageSettingsTabs,
  },
  {
    name: "Add Page",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await sideTab(page, "Right", "Site");
      await panel.getByRole("button", { name: "Add Page" }).click();
      await page.getByRole("menuitem", { name: "Blank Page…" }).click();
      return shown(page.getByRole("dialog", { name: "Add Page" }));
    },
    changes: [leftWrong("Page name", "")],
  },
  {
    name: "Link",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await selectHero(page);
      await panel.getByRole("tab", { name: "Content" }).click();
      await panel
        .locator('[data-field="buttonLink"]')
        .getByRole("button", { name: "Add Link…" })
        .click();
      return shown(page.getByRole("dialog", { name: "Link" }));
    },
    changes: [
      ...["Email", "Phone", "Web address"].map(
        (kind): Change => ({
          name: `the ${kind} link type`,
          run: (target) => target.getByRole("radio", { name: kind, exact: true }).click(),
        }),
      ),
      leftWrong("Web address", "not an address"),
      {
        name: "the Page link type",
        run: (target) => target.getByRole("radio", { name: "Page", exact: true }).click(),
      },
    ],
  },
  {
    name: "Add a device",
    kind: "dialog",
    open: async ({ page }) => {
      await page
        .getByRole("button", { name: /^Page size|^Devices$/ })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Add Device…" }).click();
      return shown(page.getByRole("dialog", { name: "Add a device" }));
    },
    changes: [leftWrong("Width in pixels", "99999", "spinbutton")],
  },
  {
    name: "New Theme",
    kind: "dialog",
    open: async ({ app, page }) => {
      const themes = await studioTab(app, page, "Themes");
      await themes.getByRole("button", { name: "New Theme…" }).click();
      return shown(page.getByRole("dialog", { name: "New Theme" }));
    },
    changes: [leftWrong("Theme name", "")],
  },
  {
    name: "Choose an Image",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await selectHero(page);
      await panel.getByRole("tab", { name: "Content" }).click();
      await panel.getByRole("button", { name: /(Choose an|Change) Image…$/i }).click();
      return shown(page.getByRole("dialog", { name: "Choose an image" }));
    },
    changes: [search("Search", "shop")],
  },
  {
    name: "Choose a Font",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await sideTab(page, "Right", "Theme");
      await panel.getByRole("button", { name: /^Headings / }).click();
      return shown(page.getByRole("dialog", { name: "Choose a font" }));
    },
  },
  // The same picker over Theme Studio, which has the fonts too (5.60).
  {
    name: "Choose a Font, from Theme Studio",
    kind: "dialog",
    open: async ({ app, page }) => {
      const text = await studioTab(app, page, "Text");
      await text.getByRole("button", { name: /^Headings / }).click();
      return shown(page.getByRole("dialog", { name: "Choose a font" }));
    },
  },
  // The seeded site has a destination (run.ts), so Publish lists it, and a web host is added from
  // Add Destination.
  {
    name: "Publish",
    kind: "dialog",
    open: async ({ page }) => {
      await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
      const publish = await shown(page.getByRole("dialog", { name: "Publish", exact: true }));
      await expect(publish.getByText("Rosa's web host")).toBeVisible();
      // With both its lines: an element not published (#1512) and an item left out (#2937).
      await expect(publish.getByRole("button", { name: "Show", exact: true })).toBeVisible();
      await expect(publish.getByRole("button", { name: "Show in Site Check" })).toBeVisible();
      return publish;
    },
  },
  // What a site with no destination shows first (#1014): the seeded one removed, as a person would,
  // and the app started again after it on a fresh site, which has it.
  {
    name: "Publish: first destination",
    kind: "dialog",
    changesTheSite: true,
    open: async ({ page }) => {
      await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
      const publish = page.getByRole("dialog", { name: "Publish", exact: true });
      await publish
        .getByRole("button", { name: "Remove \u201cRosa's web host\u201d\u2026" })
        .click();
      await answerQuestion(page.getByRole("alertdialog"), "Remove", "The question to remove it", {
        exact: true,
      });
      await expect(publish.getByRole("button", { name: "Next", exact: true })).toBeVisible();
      return shown(publish);
    },
  },
  {
    name: "Publish to Your Web Host",
    kind: "dialog",
    open: async ({ page }) => {
      await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Publish", exact: true })
        .getByRole("button", { name: "Add Destination", exact: true })
        .click();
      await page.getByRole("menuitem", { name: "Web Host with a Control Panel…" }).click();
      return shown(page.getByRole("dialog", { name: "Publish to your web host" }));
    },
    changes: [
      {
        name: "More Options",
        run: async (target) => {
          await target.getByRole("button", { name: "More Options" }).click();
          // No live check of the site's address: nothing leaves the computer.
          await target.getByLabel("Web address (optional)", { exact: true }).fill("");
        },
      },
      {
        name: "Save with its fields empty, showing their errors",
        run: async (target) => {
          await target.getByRole("button", { name: "Save", exact: true }).click();
          await expect(target.getByLabel("Host", { exact: true })).toHaveAttribute(
            "aria-invalid",
            "true",
          );
        },
      },
    ],
  },
  {
    name: "Export Site",
    kind: "dialog",
    open: async ({ page }) => {
      await page.getByRole("banner").getByRole("button", { name: "Export", exact: true }).click();
      return shown(page.getByRole("dialog", { name: "Export Site" }));
    },
    changes: [
      {
        name: "A ZIP file",
        run: (target) => target.getByRole("radio", { name: "A ZIP file" }).click(),
      },
    ],
  },
  {
    // A real export, so one round only.
    name: "Site Exported",
    kind: "dialog",
    when: (round) => round === ROUNDS[0],
    open: async ({ app, page }) => {
      const folder = mkdtempSync(join(tmpdir(), "webforge-fit-export-"));
      folders.push(folder);
      await stubFileDialogs(app, folder);
      await page.getByRole("banner").getByRole("button", { name: "Export", exact: true }).click();
      const dialog = await shown(page.getByRole("dialog", { name: "Export Site" }));
      await dialog.getByRole("radio", { name: "A folder" }).click();
      await dialog.getByRole("button", { name: /^Export/ }).click();
      const report = page.getByRole("dialog", { name: "Site exported" });
      await expect(report).toBeVisible({ timeout: 30_000 });
      return report;
    },
  },
  {
    name: "AI Apps",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "File", "AI Apps…");
      return shown(page.getByRole("dialog", { name: "AI Apps" }));
    },
    // On, it shows its address under the switch (#1624); off again, as the other cases expect.
    changes: [
      {
        name: "Let AI apps connect turned on",
        run: async (dialog) => {
          // A click, not check(): the box follows main's answer, a moment later.
          const allow = dialog.getByRole("checkbox", { name: "Let AI apps connect" });
          await allow.click();
          await expect(allow).toBeChecked();
          await expect(
            dialog.getByRole("region", { name: "Address for AI apps" }).locator("code"),
          ).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
        },
      },
      {
        // The form at its longest: why the app wasn't added, under its name (#3162).
        name: "an app that wasn't added, saying why",
        run: async (dialog) => {
          await dialog.getByRole("button", { name: "Add AI app" }).click();
          await dialog.getByRole("textbox", { name: "Name" }).fill("");
          await dialog.getByRole("button", { name: "Add", exact: true }).click();
          await expect(dialog.getByRole("alert")).toHaveText("Give the app a name.");
          await dialog.getByRole("button", { name: "Cancel" }).click();
        },
      },
      {
        // The longest setup: its own address, with its id, and the command holding it (AIA-19).
        name: "Claude Code added, its own address and command showing",
        run: async (dialog) => {
          await dialog.getByRole("button", { name: "Add AI app" }).click();
          await dialog.getByRole("radio", { name: "Claude Code" }).click();
          await dialog.getByRole("button", { name: "Add", exact: true }).click();
          await expect(
            dialog.getByRole("region", { name: "“Claude Code” is added" }).locator("dd code"),
          ).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f-]{36}$/);
        },
      },
      {
        // Its row, with its own address to copy (#2665): the longest a row shows.
        name: "Claude Code's row showing its own address",
        run: async (dialog) => {
          await dialog.getByRole("button", { name: "Done" }).click();
          const row = aiAppRow(dialog, "Claude Code");
          await expect(row.locator("dd code")).toHaveText(
            /^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f-]{36}$/,
          );
          await expect(
            row.getByRole("button", { name: "Copy this app's address: Claude Code" }),
          ).toBeVisible();
        },
      },
      {
        // Its row with the box ticked: on for this site until it's unticked (UA-9, #2659).
        name: "Work without asking on this site ticked for Claude Code",
        editorOnly: true,
        run: async (dialog) => {
          const box = dialog.getByRole("checkbox", {
            name: "Work without asking on this site: Claude Code",
          });
          // A click, not check(): the box follows main's answer, a moment later.
          await box.click();
          await expect(box).toBeChecked();
        },
      },
      {
        // Removing it clears its tick with it.
        name: "Claude Code removed again",
        run: async (dialog) => {
          await dialog.getByRole("button", { name: "Remove “Claude Code”" }).click();
          await answerQuestion(
            dialog.page().getByRole("alertdialog"),
            "Remove",
            "The question “Remove Claude Code?”",
          );
          await expect(dialog.getByRole("button", { name: "Remove “Claude Code”" })).toHaveCount(0);
        },
      },
      {
        name: "Let AI apps connect turned off again",
        run: async (dialog) => {
          // A click, not uncheck(): the box follows main's answer, a moment later.
          const allow = dialog.getByRole("checkbox", { name: "Let AI apps connect" });
          await allow.click();
          await expect(allow).not.toBeChecked();
          await expect(dialog.getByRole("region", { name: "Address for AI apps" })).toHaveCount(0);
        },
      },
    ],
  },
  {
    // Its file damaged (#3165): its longest message, over the switch.
    name: "AI Apps, the list it had lost",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      wholeAgain = await answerInMain(app, "mcp:status", {
        answer: {
          enabled: false,
          address: null,
          moved: false,
          lost: true,
          apps: [],
          unlisted: false,
        },
      });
      await chooseFromMenu(app, page, "File", "AI Apps…");
      const dialog = await shown(page.getByRole("dialog", { name: "AI Apps" }));
      await expect(dialog.getByRole("alert")).toBeVisible();
      return dialog;
    },
    after: answersAgain,
  },
  {
    name: "Preview on Your Phone",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "File", "Preview on Phone…");
      const dialog = await shown(page.getByRole("dialog", { name: "Preview on your phone" }));
      await expect(
        dialog.getByRole("img", { name: "QR code of the preview's address" }),
      ).toBeVisible();
      return dialog;
    },
  },
  {
    name: "Save Version",
    kind: "dialog",
    open: async ({ page }) => {
      await page.keyboard.press("ControlOrMeta+Alt+s");
      return shown(page.getByRole("dialog", { name: "Save Version" }));
    },
    changes: [
      {
        name: "not saved",
        run: async (target, context) => {
          // Off until it has a name.
          await target.getByRole("textbox").fill("Before the winter menu");
          await refused(context, target, "Save Version", "versions:save", {
            status: "failed",
            reason: "not-saved",
          });
        },
      },
    ],
  },
  {
    name: "Rename Version",
    kind: "dialog",
    open: async ({ page }) => {
      await versionMenu(page);
      await page.getByRole("menuitem", { name: "Rename…" }).click();
      return shown(page.getByRole("dialog", { name: "Rename Version" }));
    },
    changes: [
      {
        name: "not renamed",
        run: async (target, context) => {
          await target.getByRole("textbox").fill("Before the winter menu");
          await refused(context, target, "Rename", "versions:update", { status: "not-found" });
        },
      },
    ],
  },
  {
    name: "Assistant settings",
    kind: "dialog",
    open: ({ page }) => assistantSettings(page),
  },
  {
    // The app's consent (AIA-6), in its longest wording: OpenRouter's, the provider a new
    // installation has.
    name: "Turn On the Assistant?",
    kind: "dialog",
    open: async ({ page }) => {
      const consent = await assistantConsent(page);
      await expect(consent.getByText(/^OpenRouter and the model's maker receive it/)).toBeVisible();
      return consent;
    },
  },
  {
    // Things You Can Ask (5.21), checked since it gained an example (5.48, #2086).
    name: "Things You Can Ask",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", "Things You Can Ask the Assistant…");
      return shown(page.getByRole("dialog", { name: "Things You Can Ask" }));
    },
    changes: [search("Search the examples", "animation")],
  },
  rewriteText(),
  wordsForYourPages(),
  {
    name: "About",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", /^About /);
      return shown(page.getByRole("dialog"));
    },
  },
  {
    name: "Open-Source Licences",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", "Open-Source Licences");
      const dialog = await shown(page.getByRole("dialog", { name: "Open-Source Licences" }));
      await expect(
        dialog.getByRole("list", { name: "Open-source software" }).getByRole("listitem").first(),
      ).toBeVisible();
      return dialog;
    },
    changes: [search("Find a package or licence", "react")],
  },
  {
    name: "Diagnostics",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", "Diagnostics…");
      const dialog = await shown(page.getByRole("dialog", { name: "Diagnostics" }));
      await expect(dialog.getByText("Install number")).toBeVisible();
      return dialog;
    },
  },
  {
    name: "Report a Problem",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", "Report a Problem…");
      const dialog = await shown(page.getByRole("dialog", { name: "Report a Problem" }));
      await expect(dialog.getByText(/^Sent with it: /)).toBeVisible();
      return dialog;
    },
  },
  {
    name: "Keyboard Shortcuts",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", "Keyboard Shortcuts");
      return shown(page.getByRole("dialog", { name: "Keyboard Shortcuts" }));
    },
    changes: [search("Search shortcuts", "undo")],
  },
  {
    name: "Commands",
    kind: "dialog",
    windows: BOTH,
    open: async ({ page }) => {
      await page.getByRole("button", { name: /^Search commands/ }).click();
      return shown(page.getByRole("dialog", { name: "Commands" }));
    },
    changes: [
      {
        name: "a search for theme",
        run: async (_target, { page }) => page.keyboard.type("theme"),
      },
    ],
  },
  {
    // File › Open Recent › Clear Recent…, which is off with no unpinned site on the list. The site
    // seeded is on it in both windows, open in the editor's and just closed on the start screen,
    // which an app started again part-way reaches by closing its site too (round.ts).
    name: "Confirm: clear the recent sites",
    kind: "dialog",
    windows: BOTH,
    open: async ({ app, page }) => {
      await chooseFromSubmenu(app, page, "File", "Open Recent", "Clear Recent…");
      return shown(page.getByRole("alertdialog", { name: "Clear the list of recent sites?" }));
    },
  },
  {
    name: "Confirm: delete a page",
    kind: "dialog",
    open: async ({ page }) => {
      await pageActions(page, "About us");
      await page.getByRole("menuitem", { name: "Delete…" }).click();
      return shown(page.getByRole("alertdialog"));
    },
  },
  {
    name: "Confirm: switch the theme",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await sideTab(page, "Right", "Theme");
      const theme = panel.getByRole("combobox", { name: "Theme", exact: true });
      const other = await theme.evaluate(
        (select) =>
          [...(select as HTMLSelectElement).options].find((option) => !option.selected)?.value ??
          "",
      );
      await theme.selectOption(other);
      return shown(page.getByRole("alertdialog"));
    },
  },
  {
    // A paired AI app's question about a change to every page, with its offer to stop asking on
    // this site (UA-9, #2659): the widest row of buttons a question has. Esc, as the cases close,
    // is its Cancel.
    name: "Question: an AI app changes the theme",
    kind: "dialog",
    open: async ({ app, page }) => {
      // Not waited for: it waits for the answer, which closing the question gives.
      void askAiBridge(app, {
        kind: "command",
        name: "setThemeTokens",
        input: { tokens: { spacing: "roomy" } },
        app: "Claude",
        appId: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      }).catch(() => undefined);
      const question = await shown(
        page.getByRole("alertdialog", { name: "Allow Claude to Change the Theme?" }),
      );
      await expect(
        question.getByRole("button", { name: "Allow, and Don't Ask Again on This Site" }),
      ).toBeVisible();
      return question;
    },
  },
  {
    // Every setting it names (#3151), long: it scrolls, its buttons in view.
    name: "Confirm: an AI app's change to many settings",
    kind: "dialog",
    open: async ({ app, page }) => {
      // Not waited for, as above.
      void askAiBridge(app, {
        kind: "command",
        name: "updateSettings",
        input: {
          general: {
            name: "Rosa's Bakery and Tea Room",
            description: "Bread and cakes for the whole of Leeds. ".repeat(7).trim(),
            language: "fr",
            styleBrief: "Warm and calm, like the shop: cream and soft browns. ".repeat(30).trim(),
          },
          contact: {
            address: "The Old Mill, 1 High Street, Leeds",
            openingHours: [{ days: ["tue", "wed", "thu"], opens: "07:00", closes: "15:00" }],
            openingHoursNote: "Closed on bank holidays and for the first two weeks of August",
            geo: { latitude: 53.8, longitude: -1.55 },
          },
          search: { includeSitemap: false },
        },
        app: "Claude",
        appId: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      }).catch(() => undefined);
      const question = await shown(
        page.getByRole("alertdialog", { name: /^Allow Claude to Change Site Settings: / }),
      );
      await expect(question).toContainText("Language: from English (United Kingdom) to French.");
      for (const name of ["Allow", "Cancel"]) {
        await expect(question.getByRole("button", { name, exact: true })).toBeInViewport({
          ratio: 1,
        });
      }
      return question;
    },
  },
  {
    name: "Confirm: remove a destination",
    kind: "dialog",
    open: async ({ page }) => {
      await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Publish", exact: true })
        .getByRole("button", { name: "Remove “Rosa's web host”…" })
        .click();
      return shown(page.getByRole("alertdialog", { name: "Remove “Rosa's web host”?" }));
    },
  },
  {
    name: "Confirm: restore a version",
    kind: "dialog",
    open: async ({ page }) => {
      await versionMenu(page);
      await page.getByRole("menuitem", { name: "Restore…" }).click();
      return shown(page.getByRole("alertdialog"));
    },
  },
  // A dialog with a change, closed with Esc (#1439).
  {
    name: "Confirm: discard your changes",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Site", "Site Settings…");
      const settings = await shown(page.getByRole("dialog", { name: "Settings", exact: true }));
      // Another name than the seeded site's, so something has changed.
      await settings.getByRole("textbox", { name: "Site name" }).fill("Hightown Bakery");
      await page.keyboard.press("Escape");
      return shown(page.getByRole("alertdialog", { name: "Discard your changes?" }));
    },
  },
  {
    name: "Confirm: delete a picture",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await sideTab(page, "Right", "Media");
      const media = panel.getByRole("region", { name: "Media" });
      await media.getByRole("button", { name: "Shop front.jpg" }).click();
      await media.getByRole("button", { name: "Delete" }).click();
      return shown(page.getByRole("alertdialog"));
    },
  },

  // Menus. macOS has its menus in the system's menu bar, none in the title bar (LF-13).
  ...["File", "Edit", "View", "Site", "Help"].map(
    (menu): FitCase => ({
      name: `the ${menu} menu`,
      kind: "menu",
      // The start screen has no Edit or Site menu: both are for a site that's open.
      ...(menu === "Edit" || menu === "Site" ? {} : { windows: BOTH }),
      when: () => !nativeMenus,
      open: async ({ page }) => {
        await openTitleBarMenu(page, menu);
        return shown(page.getByRole("menu", { name: menu }));
      },
    }),
  ),
  // Edit › Undo naming a step with a long name in it (#1739): the item wraps, the menu stays in the
  // window. "Page not found" is renamed, as no other case looks for it.
  {
    name: "the Edit menu, Undo naming a long step",
    kind: "menu",
    when: () => !nativeMenus,
    open: async ({ page }) => {
      await (await pageActions(page, "Page not found"))
        .getByRole("menuitem", { name: "Rename…" })
        .click();
      // Typed once the field has the focus: the menu takes it back as it closes.
      const name = page.getByRole("dialog").getByRole("textbox", { name: "Page name" });
      await expect(name).toBeFocused();
      await name.fill(LONG_PAGE);
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await openTitleBarMenu(page, "Edit");
      const menu = page.getByRole("menu", { name: "Edit" });
      await expect(
        menu.getByRole("menuitem", { name: `Undo Renamed page “${LONG_PAGE}”` }),
      ).toBeVisible();
      return shown(menu);
    },
  },
  {
    name: "a page's actions",
    kind: "menu",
    open: async ({ page }) => shown(await pageActions(page, "Home")),
  },
  {
    name: "a version's menu",
    kind: "menu",
    open: async ({ page }) => shown(await versionMenu(page)),
  },
  {
    name: "the menu of a version Webforge saved",
    kind: "menu",
    open: async ({ page }) => shown(await versionMenu(page, "Start of the day")),
  },
  // The element's menu from a right-click on the canvas (#1713): where it's too tall for the room
  // on either side of the pointer, it opens under the title bar (#1536's clearance), beside the
  // pointer (#1771), with the room below it. Where it fits a side, it opens there.
  {
    name: "the element's menu, opened on the canvas",
    kind: "menu",
    open: async ({ page }) => {
      const hero = editor(page).canvas.locator(componentSelector("hero")).first();
      const box = await hero.boundingBox();
      if (box === null) throw new Error("The Hero isn't shown");
      await hero.click({ button: "right", position: { x: 40, y: box.height / 2 } });
      const menu = await shown(page.getByRole("menu", { name: "Element actions" }));
      const pointer = box.y + box.height / 2;
      const { top, needed, windowHeight } = await menu.evaluate((root) => ({
        top: root.getBoundingClientRect().top,
        needed: root.scrollHeight + root.getBoundingClientRect().height - root.clientHeight,
        windowHeight: window.innerHeight,
      }));
      // The app's own rule (ElementMenu.tsx): a side fits with a pixel to spare, past the 4 px gap
      // and, above, the 40 px title bar.
      if (needed + 1 > windowHeight - pointer - 4 && needed + 1 > pointer - 4 - 40) {
        expect.soft(top, "lifted to the title bar's foot").toBeGreaterThanOrEqual(39);
        expect.soft(top, "lifted to the title bar's foot").toBeLessThanOrEqual(60);
      }
      return menu;
    },
  },

  {
    name: "a spacing grip's picker, opened on the canvas (#1830)",
    kind: "menu",
    open: ({ page }) => openGripPicker(page),
  },

  // Panels: each side column's tabs, Layers, and the bottom drawer's two.
  ...["Add", "Undo History", "Version History", "Assistant"].map(
    (name): FitCase => ({
      name: `the ${name} panel`,
      kind: "panel",
      open: ({ page }) => sideTab(page, "Left", name),
    }),
  ),
  assistantTurnedOn(),
  {
    name: "the Layers panel",
    kind: "panel",
    open: async ({ page }) => {
      const column = await sideTab(page, "Left", "Add");
      return shown(column.getByRole("tree", { name: "Layers" }));
    },
  },
  // Drawn only where the column is too narrow for every button (#2729): the "the Layers panel"
  // case, at the column's default width, never shows it.
  ((): FitCase => {
    let wide = 0;
    return {
      name: "the Layers toolbar's More menu, at the column's narrowest (#2729)",
      kind: "menu",
      open: async ({ page }) => {
        const column = await sideTab(page, "Left", "Add");
        await shown(column.getByRole("tree", { name: "Layers" }));
        wide = await narrowestColumn(page, "left");
        await column
          .getByRole("toolbar", { name: "Layer actions" })
          .getByRole("button", { name: "More layer actions" })
          .click();
        return shown(page.getByRole("menu", { name: "More layer actions" }));
      },
      after: async ({ page }) => {
        await page.keyboard.press("Escape");
        if (wide > 0) await widenColumn(page, "left", wide);
      },
    };
  })(),
  {
    name: "the Edit panel",
    kind: "panel",
    open: ({ page }) => selectHero(page),
  },
  {
    name: "the Theme panel",
    kind: "panel",
    open: ({ page }) => sideTab(page, "Right", "Theme"),
    // The groups that start folded (TS-20): the longest rows, with codes and sizes.
    changes: [
      "Colours from an image",
      "Your colours",
      "Every colour",
      "Reversed sections",
      "Size of each kind of text",
      "Weight and line height",
    ].map(
      (group): Change => ({
        name: `${group} opened`,
        run: async (panel) => {
          const heading = panel.getByRole("button", { name: group, exact: true });
          if ((await heading.getAttribute("aria-expanded")) !== "true") await heading.click();
          await expect(heading).toHaveAttribute("aria-expanded", "true");
        },
      }),
    ),
  },
  ...["Site", "Media"].map(
    (name): FitCase => ({
      name: `the ${name} panel`,
      kind: "panel",
      open: ({ page }) => sideTab(page, "Right", name),
    }),
  ),
  {
    name: "the Site Check panel",
    kind: "panel",
    open: async ({ page }) => {
      await page
        .getByRole("banner")
        .getByRole("button", { name: /^Site Check: / })
        .click();
      return shown(editor(page).drawer);
    },
  },
  {
    name: "the Find and Replace panel",
    kind: "panel",
    open: async ({ page }) => {
      await page.keyboard.press("ControlOrMeta+f");
      return shown(editor(page).drawer);
    },
  },
  // A post's: its Date, Summary, Picture and Tags too (#1443). Near the end, after the dialogs and
  // panels that read the site as seeded, as it adds a Blog to the site: Add Page › Blog shows its
  // first post, and the Home page is shown again, as the cases after it expect.
  {
    name: "Page Settings for a blog post",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await sideTab(page, "Right", "Site");
      await panel.getByRole("button", { name: "Add Page" }).click();
      // Add Page › Blog does its work inside the click: the Blog, its first post and the switch to
      // it, which the click waits for. On a slow Windows runner that took over the click's usual
      // 10 s on CI once (#2481, 14 Dec 2026, run 49196985078, attempt 1): the case waits for it,
      // here and for the post shown, and the click's own cost is #2488.
      // The menu opened, in the usual time: only the click itself waits longer.
      const blog = page.getByRole("menuitem", { name: "Blog", exact: true });
      await expect(blog).toBeVisible();
      await blog.click({ timeout: ADD_BLOG_MS });
      // Its first post shown, which can switch the column to another tab: the Site tab again.
      const pages = (await sideTab(page, "Right", "Site")).getByRole("list", { name: "Pages" });
      await expect(pages.getByRole("button", { name: /^Our first post/ }).first()).toHaveAttribute(
        "aria-current",
        "page",
        { timeout: ADD_BLOG_MS },
      );
      // A page's button is named by its title, then what else it says of the page. Showing Home
      // is a page switch inside the click too: about a third of the Blog's time (1.6 s against
      // 5.3 s with the renderer slowed six times, #2481), so it waits as long.
      const home = pages.getByRole("button", { name: /^Home/ }).first();
      await home.click({ timeout: ADD_BLOG_MS });
      await expect(home).toHaveAttribute("aria-current", "page", { timeout: ADD_BLOG_MS });
      await pageActions(page, "Our first post");
      await page.getByRole("menuitem", { name: "Page Settings…" }).click();
      const settings = page.getByRole("dialog", { name: "Settings for “Our first post”" });
      await expect(settings.getByRole("textbox", { name: "Date" })).toBeVisible();
      return shown(settings);
    },
    changes: pageSettingsTabs,
  },
  // Delete Blog's question (#2543), which offers Don't ask me again: only a blog with no posts can
  // be deleted, so the post the case before added goes first, once its own question is answered.
  // Home stays shown, as the cases after expect.
  {
    name: "Confirm: delete a blog",
    kind: "dialog",
    open: async ({ page }) => {
      await pageActions(page, "Our first post");
      await page.getByRole("menuitem", { name: "Delete…" }).click();
      await answerQuestion(
        page.getByRole("alertdialog"),
        "Delete Page",
        "The question “Delete Page “Our first post”?”",
      );
      const pages = (await sideTab(page, "Right", "Site")).getByRole("list", { name: "Pages" });
      await expect(pages.getByRole("button", { name: /^Our first post/ })).toHaveCount(0);
      await pageActions(page, "Blog");
      await page.getByRole("menuitem", { name: "Delete…" }).click();
      return shown(page.getByRole("alertdialog", { name: "Delete Blog “Blog”?" }));
    },
  },
  // Add from a File… (#2165): a file whose form, and more, won't be on the website, then one with
  // mistakes, then the first again. Esc, as the cases close, adds nothing.
  {
    name: "Add from a File",
    kind: "dialog",
    open: async ({ app, page }) => {
      await addFromFile(app, page, "price-card.tsx", LOSES);
      const dialog = await shown(page.getByRole("dialog", { name: "Add from a File" }));
      await expect(dialog.getByText("This has a form")).toBeVisible({ timeout: CHECK_MS });
      return dialog;
    },
  },
  {
    name: "Add from a File: one with mistakes",
    kind: "dialog",
    open: async ({ app, page }) => {
      const mistakes = Array.from({ length: 12 }, (_, at) => `import "missing-${at}";`).join("\n");
      await addFromFile(app, page, "mistakes.tsx", `${mistakes}\n${LOSES}`);
      const dialog = await shown(page.getByRole("dialog", { name: "Add from a File" }));
      await expect(dialog.getByText("Line 12", { exact: true })).toBeAttached({
        timeout: CHECK_MS,
      });
      return dialog;
    },
  },
  // The question whether to keep the code of one that came with the site (#2165): the seeded one,
  // whose name is as long as one can be, found by picking the very file it was made from.
  {
    name: "Confirm: keep the code of a section made for the site",
    kind: "dialog",
    open: async ({ app, page }) => {
      await addFromFile(app, page, "opening-times.tsx", KEPT_ELSEWHERE.source);
      const dialog = await shown(page.getByRole("dialog", { name: "Add from a File" }));
      await dialog.getByRole("button", { name: "Keep the Code…" }).click({ timeout: CHECK_MS });
      return shown(page.getByRole("alertdialog", { name: /^Keep the Code in “Opening times/ }));
    },
  },
  // The review of one an AI made (#2170): what's to look at first, past what fits, beside its picture.
  // Left unkept, for the round's next look at it.
  {
    name: "Keep the Code: a section an AI made",
    kind: "dialog",
    open: async ({ app, page }) => {
      const own = Object.values((await readSite(page))?.components ?? {});
      if (!own.some(({ descriptor }) => descriptor.label === AI_MADE_NAME)) {
        const input = { source: AI_MADE };
        const made = await askAiBridge(app, {
          kind: "command",
          name: "createComponent",
          input,
          app: "Claude",
        });
        expect(made).toMatchObject({ status: "done" });
      }
      const panel = await sideTab(page, "Left", "Add");
      await panel.getByRole("button", { name: `Actions for “${AI_MADE_NAME}”` }).click();
      await page.getByRole("menuitem", { name: "Keep the Code…" }).click();
      const dialog = await shown(
        page.getByRole("dialog", { name: `Keep the Code in “${AI_MADE_NAME}”?` }),
      );
      await expect(dialog.getByText("This has a form")).toBeVisible({ timeout: CHECK_MS });
      return dialog;
    },
  },
  // Its Delete's question, which only one that's on a page has. The Home page keeps it after.
  {
    name: "Confirm: delete a section made for the site",
    kind: "dialog",
    open: async ({ app, page }) => {
      const panel = await addFromFile(app, page, "price-card.tsx", LOSES);
      const add = page.getByRole("button", { name: "Keep the Code and Add" });
      await add.click({ timeout: CHECK_MS });
      // Its own group's: once it's been placed, Recently used lists it too.
      const group = panel.getByRole("list", { name: "Made for your site" });
      await group.getByRole("button", { name: LOSES_NAME, exact: true }).click();
      await group.getByRole("button", { name: `Actions for “${LOSES_NAME}”` }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      return shown(page.getByRole("alertdialog", { name: `Delete “${LOSES_NAME}”` }));
    },
  },
  // A newer file of the one the case before left on the Home page, which holds something in four
  // fields it has no place for: the most the dialog says, then its code being kept, then not kept.
  {
    name: "Add from a File: one that replaces another",
    kind: "dialog",
    open: async ({ app, page }) => {
      await addFromFile(app, page, "newer.tsx", LOSES_MORE);
      const dialog = await shown(page.getByRole("dialog", { name: "Add from a File" }));
      await expect(dialog.getByText(/^The new one has no place for/)).toBeAttached({
        timeout: CHECK_MS,
      });
      return dialog;
    },
    changes: [
      {
        name: "the code being kept",
        run: async (dialog, { app }) => {
          const answer = { status: "failed", reason: "unknown" };
          trustAgain = await answerInMain(app, "trust:trust-code", { held: true, answer });
          await dialog.getByRole("button", { name: "Keep the Code and Replace" }).click();
          await expect(dialog.getByText(/^Replacing “/)).toBeVisible();
        },
      },
      {
        name: "the code not being kept",
        run: async (dialog) => {
          await trustAgain?.();
          await expect(dialog.getByRole("alert")).toBeVisible();
        },
      },
    ],
    // Once: the next round in this worker, which may drive no changes, has another app.
    after: async () => {
      const again = trustAgain;
      trustAgain = undefined;
      await again?.();
    },
  },
  // The Columns toolbar, at the breadcrumb line's end (UI5b, #1458): one line, its words never
  // wrapping up over the canvas toolbar (#1577). Near the end, as it adds to the Home page: a
  // Section, as the seeded page has none an element can go in, then Columns in it. The Add panel
  // back on Sections.
  {
    name: "the Columns toolbar",
    kind: "panel",
    open: async ({ page }) => {
      // On Home, as the blog post's case leaves it: a case before that left another page shown
      // fails here, naming its cause, not on a missing Hero later (#2481).
      await expect(
        canvas(page).locator(".site-hero").first(),
        "the Home page shown, with its Hero",
      ).toBeVisible();
      const panel = await sideTab(page, "Left", "Add");
      await panel.getByRole("tab", { name: "Sections", exact: true }).click();
      await panel.getByRole("button", { name: "Section", exact: true }).click();
      await panel.getByRole("tab", { name: "Elements", exact: true }).click();
      try {
        await panel.getByRole("button", { name: "Columns", exact: true }).click();
        return await shown(page.getByRole("toolbar", { name: "Selected element" }));
      } finally {
        await panel.getByRole("tab", { name: "Sections", exact: true }).click();
      }
    },
  },
  // A failed save's "Not saved" and its message (#2447): main refuses the save with the failure whose
  // message is longest, a read-only file (#2468). Its one change is an Undo of the Columns toolbar's
  // Columns, which the cases after don't need. The app is started again after it, as nothing saves
  // a read-only site until it's opened again. Measured as a menu is: nothing in
  // it takes the focus or scrolls.
  {
    name: "a failed save's message (#2447)",
    kind: "menu",
    changesTheSite: true,
    open: async ({ app, page }) => {
      await failSaves(app, "read-only");
      await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
      await expect(saveStatus(page)).toHaveAttribute("data-status", "error");
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Not saved", exact: true })
        .click();
      return shown(page.getByRole("dialog", { name: "Not saved", exact: true }));
    },
  },
  largerCode(),
  // Last of all, as it turns Advanced mode on, which no case before expects: the popover a grip's
  // picker gives way to for a size in px (C4a, #1830), and its field's message. Measured as a menu
  // is: one field, with no scroll area or round of Tab stops of its own.
  {
    name: "a spacing grip's px popover, in Advanced mode (#1830)",
    kind: "menu",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "View", "Use Advanced Mode");
      const menu = await openGripPicker(page);
      await menu.getByRole("menuitem", { name: "Size in px…" }).click();
      // The bottom grip's, as openGripPicker opens.
      const popover = page.getByRole("dialog", { name: "Space inside Bottom" });
      await expect(popover.getByRole("textbox", { name: "Size in px" })).toBeFocused();
      return shown(popover);
    },
    changes: [
      {
        name: "a px it doesn't take",
        run: async (popover) => {
          await popover.getByRole("textbox", { name: "Size in px" }).fill("401");
          await popover.getByRole("textbox", { name: "Size in px" }).press("Enter");
          await expect(popover.getByText("Use a whole number from 0 to 400.")).toBeVisible();
        },
      },
    ],
  },
];

/** The case named `name` in {@link CASES}, for a spec that checks one of them. */
export function caseNamed(name: string): FitCase {
  const found = CASES.find((each) => each.name === name);
  if (found === undefined) throw new Error(`no case ${name}`);
  return found;
}

/**
 * Pairs an AI app in AI apps… and connects it, as ai-apps.spec.ts does, so the title bar shows
 * that it's connected. `remove` takes it out again, and turns AI apps off as they were: the start
 * screen's AI Apps case, after it in the same app, turns them on (#2370).
 */
export async function connectAiApp({ app, page }: Context): Promise<{ remove(): Promise<void> }> {
  const dialog = page.getByRole("dialog", { name: "AI Apps" });
  await chooseFromMenu(app, page, "File", "AI Apps…");
  const allow = dialog.getByRole("checkbox", { name: "Let AI apps connect" });
  const wasOn = await allow.isChecked();
  if (!wasOn) await allow.click();
  await dialog.getByRole("button", { name: "Add AI app" }).click();
  await dialog.getByRole("radio", { name: "Another app" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Test client");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  // From here it's paired: removed again whatever happens next.
  let client: Client | undefined;
  const remove = async () => {
    try {
      await client?.close();
    } finally {
      await closeAll(page);
      await chooseFromMenu(app, page, "File", "AI Apps…");
      await dialog.getByRole("button", { name: "Remove “Test client”" }).click();
      await answerQuestion(
        page.getByRole("alertdialog"),
        "Remove",
        "The question “Remove Test client?”",
      );
      await expect(dialog.getByText("No AI apps yet.")).toBeVisible();
      if (!wasOn) {
        await allow.click();
        await expect(allow).not.toBeChecked();
      }
    }
  };
  try {
    const added = dialog.getByRole("region", { name: "“Test client” is added" });
    await expect(added.locator("dd code")).toBeVisible();
    // Its own address, which names it (AIA-19): no key.
    const [address = ""] = await added.locator("dd code").allTextContents();
    await added.getByRole("button", { name: "Done" }).click();
    client = new Client({ name: "e2e", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(address)));
    await client.listTools();
    // Connected, as AI apps says, before it closes: the title bar's status follows that (a 5 s
    // wait for the status alone, the dialog closed at once, missed it once on macOS).
    await expect(dialog.getByText("Connected", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(
      page.getByRole("button", { name: "Connected AI apps: Test client. Open AI apps." }),
    ).toBeVisible();
  } catch (error) {
    await remove().catch(() => undefined);
    throw error;
  }
  return { remove };
}
