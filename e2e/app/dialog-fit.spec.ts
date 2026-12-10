import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { componentSelector } from "@webforge/engine/puck-dom";
import { createSite, type MediaId, newId } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { timeForRun } from "./budget.js";
import { overlapping, selectSection, sideBandOnPage } from "./canvas-click.js";
import { cutSelects } from "./cut-text.js";
import {
  type Fit,
  type FitFault,
  type FitRule,
  fitFaults,
  fitOf,
  movedFaults,
  sizeWindow,
  titleBarFaults,
  titleBarLayout,
} from "./fits.js";
import {
  HAS_KEYCHAIN,
  launchDesktopApp,
  newUserDataDir,
  removeWhenFree,
  type WebforgeApp,
  waitForCanvas,
} from "./launch.js";
import { LONG_PAGE } from "./long-names.js";
import { reasonlessItems } from "./menu-reasons.js";
import { chooseFromMenu, openTitleBarMenu } from "./menus.js";
import { settled } from "./settled.js";
import { stubFileDialogs } from "./sites.js";

// Every dialog and panel fits the window (product owner, 26 Nov 2026; #1433): each one the UX/UI
// review of 25 Nov 2026 opened (its §2), at 960 × 600 and 1366 × 768, in Dark and Light, and at
// 125% text, held to the same rules (`fits.ts`):
// - 2: inside the window, its top below the title bar;
// - 3: nothing in it scrolls sideways;
// - 4: when something inside it scrolls, it doesn't scroll itself as well;
// - 5: its top stays put through each change of state driven here;
// - 6: the title bar fits with every optional control showing;
// - 9: a select's choice cut short shows whole in its tooltip (#2050), in every round;
// - 10: a menu's item that's off says why, under it or under the last of its run (UR-11, UR-13,
//   #2251), in every round that opens menus, on opening and after each change.
// A dialog, panel or title bar control added later is added to CASES (`docs/extending.md`).
//
// One broken dialog doesn't hide the rest: each case is a step whose rules are soft, and a case
// that leaves something open relaunches the app for the next. A fault known and filed is listed
// in KNOWN_FAULTS, which asserts that exact fault is still there until its fix removes the entry.

/** A round: one window size, appearance and text size, with the rules checked in it. */
type Round = {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  readonly theme: "dark" | "light";
  readonly rules: readonly FitRule[];
  /** Whether each case's changes of state are driven, for rule 5. */
  readonly changes: boolean;
  /** Whether only dialogs are opened, not menus or panels. */
  readonly dialogsOnly?: true;
};

const ROUNDS: readonly Round[] = [
  {
    name: "960 × 600, Dark",
    width: 960,
    height: 600,
    zoom: 1,
    theme: "dark",
    // Tab round each dialog at a person's pace (8) once, here: its tooltips' waits make it about
    // 30 s a round, and the Tab order doesn't change with the window's size or colours.
    rules: [2, 3, 4, 5, 6, 8, 9, 10],
    changes: true,
  },
  // Appearance changes colours, not layout: Light skips the changes of state, which Dark covers.
  {
    name: "960 × 600, Light",
    width: 960,
    height: 600,
    zoom: 1,
    theme: "light",
    rules: [2, 3, 4, 6, 9, 10],
    changes: false,
  },
  {
    name: "1366 × 768, Dark",
    width: 1366,
    height: 768,
    zoom: 1,
    theme: "dark",
    // The keyboard's ends (7) once, here: they don't change with the window's size or colours.
    rules: [2, 3, 4, 5, 6, 7, 9, 10],
    changes: true,
  },
  {
    name: "1366 × 768, Light",
    width: 1366,
    height: 768,
    zoom: 1,
    theme: "light",
    rules: [2, 3, 4, 6, 9, 10],
    changes: false,
  },
  // At 125% the smallest window allowed, 1200 × 750, lays out as 960 × 600 does, so the round at
  // 125% is the larger window: 1366 × 768, laid out at about 1093 × 614. Don't add 960 × 600 at 125%.
  {
    name: "1366 × 768 at 125%, Dark",
    width: 1366,
    height: 768,
    zoom: 1.25,
    theme: "dark",
    rules: [2, 3, 4, 5, 6, 9, 10],
    changes: true,
  },
  // Dialogs below the title bar at 150% text (#1411): Theme Studio's X was under the window's own
  // close button. The interface zoom scales the title bar and the window controls alike.
  {
    name: "1440 × 900 at 150%, Dark",
    width: 1440,
    height: 900,
    zoom: 1.5,
    theme: "dark",
    rules: [2, 6, 9],
    changes: false,
    dialogsOnly: true,
  },
];

/** The app, its window and the round it's in. */
type Context = { readonly app: WebforgeApp; readonly page: Page; readonly round: Round };

/** A change of state inside a dialog, through which its top stays put (rule 5). */
type Change = { readonly name: string; run(target: Locator, context: Context): Promise<void> };

/** A dialog, menu or panel: how to open it, and the changes of state to drive in it. */
type FitCase = {
  readonly name: string;
  readonly kind: "dialog" | "menu" | "panel";
  /** Opens it, and gives the element measured: the dialog, the menu or the panel's region. */
  open(context: Context): Promise<Locator>;
  readonly changes?: readonly Change[];
  /** Whether it's checked in `round` on this system; every round by default. */
  when?(round: Round): boolean;
};

/**
 * A fault found and filed, not yet fixed: the check asserts that exact rule still fails for that
 * case, in the rounds named, so a new fault in the same dialog still fails, and the fix fails the
 * check until it removes the entry.
 */
type KnownFault = {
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

const KNOWN_FAULTS: readonly KnownFault[] = [
  // The first page's Move Up, off with no reason: the Pages panel's menu takes `unavailable` in
  // #2251's second PR, which removes this entry.
  { case: "a page's actions", rule: 10, issue: 2251 },
];

/** Whether an AI app's key can be kept: Windows' and macOS's keychains (ADR 0006 §5, ADR 0021). */

/** Whether macOS's menu bar holds the menus, so the title bar has none (LF-13). */
const nativeMenus = process.platform === "darwin";

/** Page Settings' tabs, each chosen in turn (#1443): through which its top stays put. */
const pageSettingsTabs: readonly Change[] = ["Search engines", "Social & sharing", "General"].map(
  (tab): Change => ({
    name: `the ${tab} tab`,
    run: (target) => target.getByRole("tab", { name: tab, exact: true }).click(),
  }),
);

const canvas = (page: Page) => page.frameLocator(".editor__canvas iframe");

/**
 * Opens the side column's tab `tab`: from the column's tabs, or, where the window is too narrow to
 * show the column, from the strip it folds into (#1166).
 */
async function sideTab(page: Page, side: "Left" | "Right", tab: string): Promise<Locator> {
  const region = page.getByRole("region", { name: `${side} panels` });
  if (await region.isVisible()) {
    await region.getByRole("tab", { name: tab, exact: true }).click();
  } else {
    await page
      .getByRole("navigation", { name: `${side} panels, collapsed` })
      .getByRole("button", { name: tab, exact: true })
      .click();
  }
  await expect(region).toBeVisible();
  return region;
}

/** Selects the home page's Hero, from the canvas, and shows its Edit panel. */
async function selectHero(page: Page): Promise<Locator> {
  await canvas(page).locator(".site-hero h1").click();
  const panel = await sideTab(page, "Right", "Edit");
  await expect(panel.getByRole("heading", { name: "Hero", exact: true })).toBeVisible();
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
async function shown(target: Locator): Promise<Locator> {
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

/**
 * Opens the picker of the seeded Hero's bottom padding grip with a click (#1830), checking the grip
 * is what's under the click, and the picker opens beside it and the band its side takes.
 */
async function openGripPicker(page: Page): Promise<Locator> {
  // The Edit panel first, where selectSection looks for the selection: the case mustn't depend
  // on the cases before it, and one of them (the Media dialog's) leaves the column on Media.
  await sideTab(page, "Right", "Edit");
  // The seeded page's one section is its Hero.
  const canvas = page.frameLocator(".editor__canvas iframe");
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

const CASES: readonly FitCase[] = [
  // Dialogs.
  {
    name: "Start a Site",
    kind: "dialog",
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
    ],
  },
  {
    name: "New Site",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "File", "New Site…");
      return shown(page.getByRole("dialog", { name: "New Site" }));
    },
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
    name: "Colour picker",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Site", "Theme Studio…");
      const studio = await shown(page.getByRole("dialog", { name: "Theme Studio" }));
      await studio.getByRole("tab", { name: "Colours", exact: true }).click();
      // Its panel shown before its swatch is clicked, not clicked into while it draws (#1687).
      await shown(studio.getByRole("tabpanel", { name: "Colours" }));
      await studio.getByRole("button", { name: "Brand Page", exact: true }).click();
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
            moved.push(...movedFaults(before, await fitOf(target), `its ${name} section`));
            moved.push(
              ...fitFaults(await fitOf(target), round.rules).map((fault) => ({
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
      await chooseFromMenu(app, page, "Site", "Theme Studio…");
      const studio = await shown(page.getByRole("dialog", { name: "Theme Studio" }));
      // It opens on the section it was last left on.
      await studio.getByRole("tab", { name: "Themes", exact: true }).click();
      await studio.getByRole("button", { name: "New Theme…" }).click();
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
  {
    name: "Publish",
    kind: "dialog",
    open: async ({ page }) => {
      await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
      return shown(page.getByRole("dialog", { name: "Publish", exact: true }));
    },
  },
  {
    name: "Publish to Your Web Host",
    kind: "dialog",
    open: async ({ page }) => {
      await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Publish", exact: true })
        .getByRole("button", { name: "Next", exact: true })
        .click();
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
    name: "Preview on Your Phone",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "File", "Preview on Phone…");
      const dialog = await shown(page.getByRole("dialog", { name: "Preview on your phone" }));
      await expect(
        dialog.getByRole("img", { name: "QR code of the preview's address" }),
      ).toBeVisible({ timeout: 15_000 });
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
  },
  {
    name: "Rename Version",
    kind: "dialog",
    open: async ({ page }) => {
      await versionMenu(page);
      await page.getByRole("menuitem", { name: "Rename…" }).click();
      return shown(page.getByRole("dialog", { name: "Rename Version" }));
    },
  },
  {
    name: "Assistant settings",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await sideTab(page, "Left", "Assistant");
      await panel.getByRole("button", { name: "Set Up the Assistant…" }).click();
      return shown(page.getByRole("dialog", { name: "Assistant" }));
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
  {
    name: "About",
    kind: "dialog",
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", /^About /);
      return shown(page.getByRole("dialog"));
    },
  },
  {
    name: "Open-Source Licences",
    kind: "dialog",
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
    open: async ({ app, page }) => {
      await chooseFromMenu(app, page, "Help", "Keyboard Shortcuts");
      return shown(page.getByRole("dialog", { name: "Keyboard Shortcuts" }));
    },
    changes: [search("Search shortcuts", "undo")],
  },
  {
    name: "Commands",
    kind: "dialog",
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
      const hero = page
        .frameLocator(".editor__canvas iframe")
        .locator(componentSelector("hero"))
        .first();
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
  {
    name: "the Layers panel",
    kind: "panel",
    open: async ({ page }) => {
      const column = await sideTab(page, "Left", "Add");
      return shown(column.getByRole("tree", { name: "Layers" }));
    },
  },
  {
    name: "the Edit panel",
    kind: "panel",
    open: ({ page }) => selectHero(page),
  },
  ...["Site", "Theme", "Media"].map(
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
      return shown(page.getByRole("region", { name: "Bottom panel" }));
    },
  },
  {
    name: "the Find and Replace panel",
    kind: "panel",
    open: async ({ page }) => {
      await page.keyboard.press("ControlOrMeta+f");
      return shown(page.getByRole("region", { name: "Bottom panel" }));
    },
  },
  // A post's: its Date, Summary, Picture and Tags too (#1443). Last, as it adds a Blog to the
  // site: Add Page › Blog shows its first post, and the Home page is shown again, as the other
  // cases expect it.
  {
    name: "Page Settings for a blog post",
    kind: "dialog",
    open: async ({ page }) => {
      const panel = await sideTab(page, "Right", "Site");
      await panel.getByRole("button", { name: "Add Page" }).click();
      await page.getByRole("menuitem", { name: "Blog", exact: true }).click();
      // Its first post shown, which can switch the column to another tab: the Site tab again.
      const pages = (await sideTab(page, "Right", "Site")).getByRole("list", { name: "Pages" });
      await expect(pages.getByRole("button", { name: /^Our first post/ }).first()).toHaveAttribute(
        "aria-current",
        "page",
      );
      // A page's button is named by its title, then what else it says of the page.
      await pages.getByRole("button", { name: /^Home/ }).first().click();
      await expect(pages.getByRole("button", { name: /^Home/ }).first()).toHaveAttribute(
        "aria-current",
        "page",
      );
      await pageActions(page, "Our first post");
      await page.getByRole("menuitem", { name: "Page Settings…" }).click();
      const settings = page.getByRole("dialog", { name: "Settings for “Our first post”" });
      await expect(settings.getByRole("textbox", { name: "Date" })).toBeVisible();
      return shown(settings);
    },
    changes: pageSettingsTabs,
  },
  // The Columns toolbar, at the breadcrumb line's end (UI5b, #1458): one line, its words never
  // wrapping up over the canvas toolbar (#1577). Last, as it adds to the Home page: a Section, as the
  // seeded page has none an element can go in, then Columns in it. The Add panel back on Sections.
  {
    name: "the Columns toolbar",
    kind: "panel",
    open: async ({ page }) => {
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

/**
 * Pairs an AI app in AI apps… and connects it, as ai-apps.spec.ts does, so the title bar shows
 * that it's connected. `remove` takes it out again, and its key out of the system's keychain.
 */
async function connectAiApp({ app, page }: Context): Promise<{ remove(): Promise<void> }> {
  const dialog = page.getByRole("dialog", { name: "AI Apps" });
  await chooseFromMenu(app, page, "File", "AI Apps…");
  const allow = dialog.getByRole("checkbox", { name: "Let AI apps connect" });
  if (!(await allow.isChecked())) await allow.click();
  await dialog.getByRole("button", { name: "Add AI app" }).click();
  await dialog.getByRole("radio", { name: "Another app" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Test client");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  // From here its key is in the keychain: removed again whatever happens next.
  let client: Client | undefined;
  const remove = async () => {
    try {
      await client?.close();
    } finally {
      await closeAll(page);
      await chooseFromMenu(app, page, "File", "AI Apps…");
      await dialog.getByRole("button", { name: "Remove “Test client”" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
      await expect(dialog.getByText("No AI apps yet.")).toBeVisible();
    }
  };
  try {
    const added = dialog.getByRole("region", { name: "“Test client” is added" });
    await expect(added.getByText(/You won't see it again/)).toBeVisible();
    const [address, key] = await added.locator("dd code").allTextContents();
    if (address === undefined || key === undefined) throw new Error("no address or key shown");
    await added.getByRole("button", { name: "Done" }).click();
    client = new Client({ name: "e2e", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(address), {
        requestInit: { headers: { authorization: `Bearer ${key}` } },
      }),
    );
    await client.listTools();
    // Connected, as AI apps says, before it closes: the title bar's status follows that (a 5 s
    // wait for the status alone, the dialog closed at once, missed it once on macOS).
    await expect(dialog.getByText("Connected", { exact: true })).toBeVisible({ timeout: 15_000 });
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(
      page.getByRole("button", { name: "Connected AI apps: Test client. Open AI apps." }),
    ).toBeVisible({ timeout: 15_000 });
  } catch (error) {
    await remove().catch(() => undefined);
    throw error;
  }
  return { remove };
}

/** The faults Settings' sections showed, kept by its change for its case to report. */
const sectionFaults = new WeakMap<Page, FitFault[]>();

/**
 * A site with what the cases need: a Hero with a picture from Media placed on it, a heading set to
 * Don't Publish (Publish's line, #1512), a second page to delete, a web address (so Export doesn't
 * ask for one first), and a version.
 */
function seedSite(folder: string): string {
  const path = join(folder, "Rosa's Bakery.wforge");
  const store = ProjectStore.create(path, { name: "Rosa's Bakery" });
  try {
    const { hash } = store.putAsset({
      mediaId: "shop",
      data: heroPhoto(),
      mime: "image/jpeg",
      width: 1600,
      height: 1000,
      originalName: "Shop front.jpg",
    });
    const site = createSite({
      name: "Rosa's Bakery",
      language: "en-GB",
      homeTitle: "Home",
      notFoundTitle: "Page not found",
    });
    site.media = {
      ["shop" as MediaId]: {
        id: "shop" as MediaId,
        hash,
        name: "shop-front",
        fileName: "Shop front.jpg",
        kind: "image",
        mimeType: "image/jpeg",
        width: 1600,
        height: 1000,
        alt: "Our shop front",
      },
    };
    site.settings.address.url = "https://rosas.example";
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      { type: "Hero", props: { id: "hero", title: "Fresh bread", image: { mediaId: "shop" } } },
      // Set to Don't Publish: Publish says so, in a line of its own (#1512).
      { type: "Heading", props: { id: "kept", text: "Opening soon", hidden: true } },
    ];
    const about = structuredClone(home);
    about.id = newId("page");
    about.slug = "about-us";
    about.title = "About us";
    about.doc.content = [];
    site.pages[about.id] = about;
    site.pageOrder.splice(1, 0, about.id);
    store.saveSite(site);
    store.saveVersion("First draft", "manual");
    // Two {appName} saved, whose menus have Keep This Version too (#1494): a round that runs past
    // midnight saves a second "Start of the day" itself, so the case is seeded with it (#2079).
    store.saveVersion("", "daily");
    store.saveVersion("", "daily");
  } finally {
    store.close();
  }
  return path;
}

/** Folders a round made, removed once it's done. */
const folders: string[] = [];

/** Launches the app on a seeded site, in `round`'s appearance, size and text size. */
async function start(round: Round): Promise<Context> {
  const userData = newUserDataDir();
  const siteFolder = mkdtempSync(join(tmpdir(), "webforge-fit-"));
  folders.push(userData, siteFolder);
  const app = await launchDesktopApp({
    userDataDir: userData,
    args: [seedSite(siteFolder)],
    theme: round.theme,
  });
  try {
    const page = await app.firstWindow();
    // A case that can't find what it clicks gives up in 10 s, not at the test's timeout; locally
    // in three times that, on a machine that may be busy (#1690).
    page.setDefaultTimeout(timeForRun(10_000));
    await waitForCanvas(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", round.theme);
    await sizeWindow(app, page, round);
    return { app, page, round };
  } catch (error) {
    await app.close().catch(() => undefined);
    throw error;
  }
}

/** What's open over the editor: dialogs, alert dialogs and menus. */
const overlays = (page: Page) =>
  page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, [role="menu"]:visible');

/**
 * Closes whatever a case left open: Escape, or Discard where a dialog with changes asks first
 * (#1439).
 * Whether everything closed.
 */
async function closeAll(page: Page): Promise<boolean> {
  for (let tries = 0; tries < 5; tries++) {
    if ((await overlays(page).count()) === 0) return true;
    const discard = page.getByRole("alertdialog").getByRole("button", { name: /^Discard/ });
    if (await discard.isVisible()) await discard.click();
    else await page.keyboard.press("Escape");
    await expect(overlays(page))
      .toHaveCount(0, { timeout: 1_500 })
      .catch(() => undefined);
  }
  return (await overlays(page).count()) === 0;
}

/** Whether the known fault `entry` accounts for `fault`: its rule, after its change if it names one. */
const covers = (entry: KnownFault, fault: FitFault) =>
  entry.rule === fault.rule && (entry.change === undefined || entry.change === fault.change);

/**
 * `faults` against the faults known for `name` in `round` (from `knownFaults`, by default
 * {@link KNOWN_FAULTS}): the rules broken that no known fault accounts for, the known faults that
 * no longer show, and a message naming the case, the round and every number measured.
 */
function faultReport(
  name: string,
  round: Round,
  faults: readonly FitFault[],
  knownFaults: readonly KnownFault[] = KNOWN_FAULTS,
): { unexpected: FitRule[]; fixed: KnownFault[]; message: string } {
  const known = knownFaults.filter(
    (fault) =>
      fault.case === name &&
      round.rules.includes(fault.rule) &&
      (fault.rule !== 5 || round.changes) &&
      (fault.rounds === undefined || fault.rounds.includes(round.name)) &&
      (fault.systems === undefined || fault.systems.includes(process.platform)),
  );
  const unexpected = faults.filter((fault) => !known.some((entry) => covers(entry, fault)));
  const fixed = known.filter((entry) => !faults.some((fault) => covers(entry, fault)));
  const notes = [
    ...faults.map(
      (fault) => `rule ${fault.rule}: ${fault.says}${unexpected.includes(fault) ? "" : " (known)"}`,
    ),
    ...fixed.map(
      (entry) =>
        `rule ${entry.rule}${entry.change === undefined ? "" : ` after ${entry.change}`} passes: fixed, so remove its KNOWN_FAULTS entry (#${entry.issue})`,
    ),
  ];
  return {
    unexpected: [...new Set(unexpected.map((fault) => fault.rule))].sort(),
    fixed,
    message: `${name}, ${round.name}: ${notes.join("; ") || "fits"}`,
  };
}

/** Checks `faults` are the ones known for `name` in `round` ({@link faultReport}). */
function expectFaults(name: string, round: Round, faults: readonly FitFault[]): void {
  const { unexpected, fixed, message } = faultReport(name, round, faults);
  expect.soft({ unexpected, fixed: fixed.map((entry) => entry.issue) }, message).toEqual({
    unexpected: [],
    fixed: [],
  });
}

/** An error's first line and, when it timed out, what it was waiting for. */
function firstLines(error: unknown): string {
  const lines = String(error).split("\n");
  const waiting = lines.map((line) => line.trim()).find((line) => line.startsWith("- waiting for"));
  return waiting === undefined ? (lines[0] ?? "") : `${lines[0]} (${waiting.slice(2)})`;
}

/**
 * Focuses `dialog`'s first or last control, as a focus trap counts them: the elements it holds in
 * the tab order, shown and enabled. Marks where the focus went (a list of tabs hands it on to its
 * active tab) with `data-fit-from`, and gives it in words with how many controls there are; none
 * when there's only one (the Commands box), as wrapping to itself is then right.
 */
function focusEnd(dialog: Locator, end: "first" | "last") {
  return dialog.evaluate((element, which) => {
    const tabbable = [
      ...element.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter(
      (each) =>
        each.tabIndex >= 0 &&
        !(each as HTMLButtonElement).disabled &&
        each.getClientRects().length > 0 &&
        each.closest("[inert]") === null,
    );
    if (tabbable.length < 2) return null;
    const chosen = which === "first" ? tabbable[0] : tabbable.at(-1);
    if (chosen === undefined) return null;
    chosen.focus();
    const focused = document.activeElement as HTMLElement | null;
    focused?.setAttribute("data-fit-from", "");
    const label = focused?.getAttribute("aria-label") ?? focused?.textContent ?? "";
    return {
      from: `${focused?.tagName.toLowerCase()} "${label.trim().slice(0, 30)}"`,
      count: tabbable.length,
    };
  }, end);
}

/** Takes off {@link focusEnd}'s mark. */
function unmark(dialog: Locator): Promise<void> {
  return dialog.evaluate((element) => {
    for (const each of element.querySelectorAll("[data-fit-from]")) {
      each.removeAttribute("data-fit-from");
    }
  });
}

/**
 * Rule 7 (#1650): from `dialog`'s first control Shift+Tab, and from its last Tab, moves the focus to
 * another element inside it, where it has more than one. A trap puts it back on the same one; a
 * dialog's focus trap wraps it to the other end.
 */
async function keyboardFaults(page: Page, dialog: Locator): Promise<FitFault[]> {
  const faults: FitFault[] = [];
  for (const [end, key] of [
    ["first", "Shift+Tab"],
    ["last", "Tab"],
  ] as const) {
    const start = await focusEnd(dialog, end);
    if (start === null) continue;
    await page.keyboard.press(key);
    const after = await dialog.evaluate((element) => {
      const focused = document.activeElement;
      const stuck = focused?.hasAttribute("data-fit-from") === true;
      for (const each of element.querySelectorAll("[data-fit-from]")) {
        each.removeAttribute("data-fit-from");
      }
      return { stuck, inside: focused !== null && element.contains(focused) };
    });
    if (after.stuck || !after.inside) {
      faults.push({
        rule: 7,
        says: `${key} from its ${end} control, ${start.from}, ${after.stuck ? "stayed on it" : "left the dialog"}`,
      });
    }
  }
  return faults;
}

/** How long rule 8 gives a tooltip to open on the control the focus reached: its delay and more. */
const TOOLTIP_OPENS_MS = 800;

/**
 * The most keys rule 8 presses: a dialog with a long list (the licences) isn't gone all round, as
 * the trap it looks for shows within its first few controls, wherever a tooltip is.
 */
const TAB_ROUND_MOST = 60;

/**
 * Rule 8 (#1672): Tab from `dialog`'s first control goes round every control, back to that one
 * (or {@link TAB_ROUND_MOST} of them), never landing on the dialog itself or leaving it. At a
 * person's pace: where the focus reaches a control with a tooltip, the tooltip opens before the
 * next key, as it does for someone reading it. A node removed from a dialog as the focus moved (a
 * tooltip's description, as its tooltip closed) threw the focus back to the dialog, and Tab went
 * round the top of it for good.
 */
async function tabRoundFaults(page: Page, dialog: Locator): Promise<FitFault[]> {
  const start = await focusEnd(dialog, "first");
  if (start === null) return [];
  const passed: string[] = [];
  const fault = (says: string): FitFault[] => [
    {
      rule: 8,
      says: `Tab from its first control, ${start.from}, ${says}, past ${passed.join(", ")}`,
    },
  ];
  try {
    // A list of tabs or a group of options is one stop, and a scroll area with nothing to focus
    // in it one more, so the controls and a few are the most it takes to come round.
    const round = start.count + 5;
    const most = Math.min(round, TAB_ROUND_MOST);
    for (let pressed = 1; pressed <= most; pressed++) {
      await page.keyboard.press("Tab");
      const at = await dialog.evaluate((element) => {
        const focused = document.activeElement;
        const label = focused?.getAttribute("aria-label") ?? focused?.textContent ?? "";
        return {
          dialog: focused?.matches('[role="dialog"], [role="alertdialog"]') === true,
          inside: focused !== null && element.contains(focused),
          back: focused?.hasAttribute("data-fit-from") === true,
          name: `${focused?.tagName.toLowerCase()} "${label.trim().slice(0, 30)}"`,
        };
      });
      if (at.dialog) return fault(`went to the dialog itself at key ${pressed}`);
      if (!at.inside) return fault(`left the dialog at key ${pressed}, to ${at.name}`);
      if (at.back) return [];
      passed.push(at.name);
      // Its own tooltip open, not the last control's still fading: the trigger says when. Off a
      // trigger this holds at once; one that opens only when its text is cut short stays shut, and
      // then this is the wait.
      await page
        .waitForFunction(
          () =>
            document.activeElement
              ?.closest('[data-slot="tooltip-trigger"]')
              ?.getAttribute("data-state") !== "closed",
          undefined,
          { timeout: TOOLTIP_OPENS_MS },
        )
        .catch(() => undefined);
    }
    return most < round ? [] : fault(`didn't come back to it in ${most} keys`);
  } finally {
    await unmark(dialog);
  }
}

/** How long rule 9 lets a select's tooltip catch up with its width (CI's; longer on a busy machine). */
const SELECT_SETTLE_MS = 1000;

/**
 * Rule 9: each select drawn in `target` whose choice is cut short with no tooltip saying it.
 * `Select` gives its tooltip after a `ResizeObserver` and a render, so a cut one is measured again
 * for up to {@link SELECT_SETTLE_MS} before it's a fault (#2149); one that fits ends it at once.
 */
/** Rule 10 (#2251): a menu's items that are off without saying why, once under their run. */
async function reasonFaults(
  each: FitCase,
  rules: readonly FitRule[],
  target: Locator,
): Promise<FitFault[]> {
  if (!rules.includes(10) || each.kind !== "menu") return [];
  return (await reasonlessItems(target)).map((says) => ({ rule: 10, says }));
}

async function selectFaults(target: Locator): Promise<FitFault[]> {
  const until = Date.now() + timeForRun(SELECT_SETTLE_MS);
  let { cut } = await cutSelects(target);
  while (cut.length > 0 && Date.now() < until) {
    await target.page().waitForTimeout(100);
    ({ cut } = await cutSelects(target));
  }
  return cut.map((says) => ({ rule: 9, says: `a select's choice cut short: ${says}` }));
}

/** Opens `each`, measures it, drives its changes, and checks what it found. */
async function checkCase(context: Context, each: FitCase): Promise<void> {
  const { page, round } = context;
  const target = await each.open(context);
  // A menu holds no scroll area of its own to check rule 4 against.
  const rules = round.rules.filter((rule) => rule !== 6 && (each.kind !== "menu" || rule !== 4));
  // A menu hangs from its title in the title bar, over its last 2 px.
  const overlap = each.kind === "menu" ? 2 : 0;
  let fit: Fit = await fitOf(target);
  const faults = fitFaults(fit, rules, overlap);
  if (rules.includes(9)) faults.push(...(await selectFaults(target)));
  faults.push(...(await reasonFaults(each, rules, target)));
  if (rules.includes(7) && each.kind === "dialog")
    faults.push(...(await keyboardFaults(page, target)));
  if (rules.includes(8) && each.kind === "dialog")
    faults.push(...(await tabRoundFaults(page, target)));
  if (round.changes) {
    for (const change of each.changes ?? []) {
      await change.run(target, context);
      const after = await fitOf(target);
      for (const fault of movedFaults(fit, after, change.name)) {
        faults.push({ ...fault, change: change.name });
      }
      const changed = [
        ...fitFaults(after, rules, overlap),
        ...(rules.includes(9) ? await selectFaults(target) : []),
        ...(await reasonFaults(each, rules, target)),
      ];
      for (const fault of changed) {
        faults.push({ ...fault, says: `after ${change.name}, ${fault.says}`, change: change.name });
      }
      fit = after;
    }
    for (const fault of sectionFaults.get(page) ?? []) {
      faults.push({ ...fault, change: "each section" });
    }
    sectionFaults.delete(page);
  }
  expectFaults(each.name, round, faults);
}

test.afterAll(() => {
  // Not awaited: it retries for as long as the app's files stay locked, past the hook's timeout.
  for (const folder of folders.splice(0)) void removeWhenFree(folder);
});

/** How many cases a round may fail to check before it stops: past that, what they share is broken. */
const GIVE_UP_AFTER = 5;

for (const round of ROUNDS) {
  test(`every dialog and panel fits the window, ${round.name} (#1433)`, async () => {
    // About forty cases, each opened, measured and closed: under a minute and a half a round in CI,
    // the whole file 3 to 4 minutes in one shard. A round whose cases can't be checked stops after
    // GIVE_UP_AFTER of them, each given up in 10 s, well within this. Locally, three times as long:
    // a machine busy with other worktrees' checks ran rounds 4–10 times slower than CI (#1690).
    test.setTimeout(timeForRun(4 * 60_000));
    let context: Context | undefined = await start(round);
    const unchecked: string[] = [];
    let failed = 0;
    try {
      for (const each of CASES) {
        if (each.when?.(round) === false) continue;
        if (round.dialogsOnly === true && each.kind !== "dialog") continue;
        if (failed >= GIVE_UP_AFTER) {
          unchecked.push(`the rest: ${failed} cases couldn't be checked, so the round stopped`);
          break;
        }
        const current: Context = context;
        const before = unchecked.length;
        try {
          await test.step(each.name, () => checkCase(current, each));
        } catch (error) {
          unchecked.push(`${each.name}: ${firstLines(error)}`);
        }
        if (!(await closeAll(current.page).catch(() => false))) {
          unchecked.push(`${each.name}: left something open, so the app was started again`);
          await current.app.close().catch(() => undefined);
          context = undefined;
          try {
            context = await start(round);
          } catch (error) {
            unchecked.push(`the app couldn't be started again: ${firstLines(error)}`);
          }
        }
        if (unchecked.length > before) failed++;
        if (context === undefined) break;
      }
      const ready = context;

      // The title bar with its optional controls showing: the phone preview's cue (left on by its
      // case), the Advanced mark (#1749), Site Check's longest count, Undo with steps, and the
      // connected AI apps' status. That
      // needs an app's key in the system's keychain, which Linux's runners haven't got, so Linux
      // checks the title bar without it; Windows and macOS with it.
      if (ready !== undefined && failed < GIVE_UP_AFTER) {
        await test
          .step("the title bar, its optional controls showing", async () => {
            const { app, page } = ready;
            if (
              (await page
                .getByRole("banner")
                .getByRole("button", { name: /Phone Preview|Phone preview on/ })
                .count()) === 0
            ) {
              await chooseFromMenu(app, page, "File", "Preview on Phone…");
              const dialog = page.getByRole("dialog", { name: "Preview on your phone" });
              await expect(
                dialog.getByRole("img", { name: "QR code of the preview's address" }),
              ).toBeVisible({ timeout: 15_000 });
              await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
            }
            // A step to undo: a section added.
            const add = await sideTab(page, "Left", "Add");
            await add.getByRole("button", { name: "Hero", exact: true }).click();
            await expect(
              page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }),
            ).toBeEnabled();
            const connected = HAS_KEYCHAIN ? await connectAiApp(ready) : undefined;
            try {
              // In each mode, as New and Open and Undo's steps fold at other widths in Advanced
              // (#1749): Simple first, then Advanced mode's mark, at every width (UR-9). The px
              // popover's case, last, leaves Advanced on; a round that skips it doesn't.
              const mark = page
                .getByRole("banner")
                .getByRole("button", { name: "Advanced", exact: true });
              for (const level of ["Simple", "Advanced"] as const) {
                const shown = (await mark.count()) > 0;
                if (shown !== (level === "Advanced")) {
                  await chooseFromMenu(app, page, "View", `Use ${level} Mode`);
                }
                if (level === "Advanced") await expect(mark).toBeVisible();
                else await expect(mark).toHaveCount(0);
                let faults: FitFault[] = [];
                await expect
                  .poll(async () => {
                    faults = titleBarFaults(await titleBarLayout(page, "99 to fix"));
                    return faults.length;
                  })
                  .toBe(0)
                  .catch(() => undefined);
                expectFaults(`the title bar in ${level} mode`, round, faults);
              }
            } finally {
              await connected?.remove();
            }
          })
          .catch((error: unknown) => {
            unchecked.push(`the title bar: ${firstLines(error)}`);
          });
      }
    } finally {
      await context?.app.close().catch(() => undefined);
    }
    expect(unchecked, `${round.name}: cases that couldn't be checked`).toEqual([]);
  });
}

test("the Link dialog keeps its height through its link types after the window is resized (#1715)", async () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  // Opened in a larger window, which is then made the round's size with it open.
  const context = await start({ ...round, width: 1366, height: 768 });
  const { app, page } = context;
  try {
    const link = CASES.find((each) => each.name === "Link");
    if (link === undefined) throw new Error("no Link case");
    const dialog = await link.open(context);
    // Read once the box has settled (anti-pattern 19): a dialog opens zooming in from 95%, so a
    // read during it is up to 5% short, as one on a slow macOS runner was (260 for 274, #1964).
    const height = async () => Math.round((await settled(dialog, "the Link dialog")).height);
    const choose = async (kind: string) => {
      await dialog.getByRole("radio", { name: kind, exact: true }).click();
      await expect(dialog.getByRole("radio", { name: kind, exact: true })).toBeChecked();
    };
    // Opened on Page, the tallest: what it keeps.
    const kept = await height();
    expect(kept).toBeGreaterThan(0);
    const kinds = ["Email", "Phone", "Web address", "File", "Page"];
    // Resized on a shorter type (Email), then back on the tallest (Page): neither resize loses it,
    // so no type shows it shorter or taller after.
    for (const [before, size] of [
      ["Email", round],
      ["Page", { ...round, width: 1366, height: 768 }],
    ] as const) {
      await choose(before);
      await sizeWindow(app, page, size);
      for (const kind of kinds) {
        await choose(kind);
        expect(await height(), `resized on ${before}, then ${kind}`).toBe(kept);
      }
    }
  } finally {
    await context.app.close();
  }
});

test("a known fault holds only after its change, and says when it's fixed (#1433)", () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  // Theme Studio's known faults as they were until #1535 was fixed: rule 3 and rule 4 after the
  // Colours tab, in this round.
  const studio: readonly KnownFault[] = [
    { case: "Theme Studio", rule: 3, issue: 1535, change: "the Colours tab" },
    { case: "Theme Studio", rule: 4, issue: 1535, change: "the Colours tab" },
  ];
  const scrolls = (rule: 3 | 4, change: string): FitFault => ({
    rule,
    says: `${change}: it scrolls as well as its contents`,
    change,
  });
  const colours = [scrolls(3, "the Colours tab"), scrolls(4, "the Colours tab")];
  // Still there, after its change: nothing to report.
  const still = faultReport("Theme Studio", round, colours, studio);
  expect(still.unexpected, still.message).toEqual([]);
  expect(still.fixed).toEqual([]);
  // The same rule broken after another change in the same dialog: a new fault.
  const other = faultReport(
    "Theme Studio",
    round,
    [...colours, scrolls(3, "the Fonts tab")],
    studio,
  );
  expect(other.unexpected, other.message).toEqual([3]);
  // Gone: fixed, and the message says to remove the entry.
  const fixed = faultReport("Theme Studio", round, [scrolls(4, "the Colours tab")], studio);
  expect(fixed.unexpected).toEqual([]);
  expect(fixed.fixed.map((entry) => entry.issue)).toEqual([1535]);
  expect(fixed.message).toBe(
    "Theme Studio, 960 × 600, Dark: rule 4: the Colours tab: it scrolls as well as its contents (known); rule 3 after the Colours tab passes: fixed, so remove its KNOWN_FAULTS entry (#1535)",
  );
  // An entry for any change holds whichever change shows it, as the View menu's did (#1536).
  const over: FitFault = {
    rule: 2,
    says: "a submenu: it opens over the title bar",
    change: "a submenu",
  };
  const anyChange: KnownFault = { case: "the View menu", rule: 2, issue: 1536 };
  expect(faultReport("the View menu", round, [over], [anyChange]).unexpected).toEqual([]);
});

test("rule 2 fails when no title bar is measured (#1433)", () => {
  const fit: Fit = {
    top: 100,
    left: 100,
    right: 860,
    bottom: 500,
    titleBar: 40,
    bar: 40,
    window: { width: 960, height: 600 },
    sideways: [],
    ownScroll: 0,
    innerScrolls: [],
  };
  expect(fitFaults(fit, [2, 3, 4])).toEqual([]);
  expect(fitFaults({ ...fit, titleBar: 0, bar: 0 }, [2, 3, 4])).toEqual([
    { rule: 2, says: 'no title bar measured: no [data-slot="title-bar"] drawn' },
  ]);
  expect(fitFaults({ ...fit, titleBar: 0, bar: 0 }, [3, 4])).toEqual([]);
});

test("an unchecked case says what it was waiting for (#1433)", () => {
  expect(
    firstLines(
      new Error(
        "locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for getByRole(“button”, { name: “Add Page” })",
      ),
    ),
  ).toBe(
    "Error: locator.click: Timeout 10000ms exceeded. (waiting for getByRole(“button”, { name: “Add Page” }))",
  );
  expect(firstLines(new Error("no address or key shown"))).toBe("Error: no address or key shown");
});

/** Breaks `dialog` in the page by running `breaking` on it, as a fault would. */
const breakIt = (dialog: Locator, breaking: (element: HTMLElement) => void) =>
  dialog.evaluate(breaking);

test("each rule fails when broken on purpose, naming the dialog, the window and what it measured (#1433)", async () => {
  const round = ROUNDS[0];
  if (round === undefined) throw new Error("no rounds");
  const context = await start(round);
  const { app, page } = context;
  const open = async () => {
    await closeAll(page);
    await chooseFromMenu(app, page, "Help", "Keyboard Shortcuts");
    return shown(page.getByRole("dialog", { name: "Keyboard Shortcuts" }));
  };
  /** The report for Keyboard Shortcuts' `faults`, which must break `rule` alone. */
  const expectCaught = (faults: readonly FitFault[], rule: FitRule, measured: RegExp) => {
    const { unexpected, fixed, message } = faultReport("Keyboard Shortcuts", round, faults);
    expect(unexpected, message).toEqual([rule]);
    expect(fixed).toEqual([]);
    expect(message).toContain("Keyboard Shortcuts, 960 × 600, Dark:");
    expect(message).toMatch(measured);
  };
  try {
    // 2: pushed up under the title bar.
    let dialog = await open();
    await breakIt(dialog, (element) => {
      element.style.marginTop = "-2000px";
    });
    expectCaught(
      fitFaults(await fitOf(dialog), [2, 3, 4]),
      2,
      /rule 2: box .* the title bar ending at \d/,
    );

    // 3: something in it wider than it, where it scrolls sideways.
    dialog = await open();
    await breakIt(dialog, (element) => {
      const wide = document.createElement("div");
      wide.style.cssText = "overflow-x: auto; width: 100px";
      wide.ariaLabel = "Too wide";
      wide.append(
        Object.assign(document.createElement("div"), { style: "width: 3000px; height: 1px" }),
      );
      element.append(wide);
    });
    expectCaught(
      fitFaults(await fitOf(dialog), [2, 3, 4]),
      3,
      /rule 3: scrolls sideways: Too wide \(\d+ in 100\)/,
    );

    // 4: scrolling itself while a list inside it scrolls.
    dialog = await open();
    await breakIt(dialog, (element) => {
      element.style.overflowY = "auto";
      const inner = document.createElement("div");
      inner.style.cssText = "overflow-y: auto; height: 40px";
      inner.ariaLabel = "Inner list";
      inner.append(Object.assign(document.createElement("div"), { style: "height: 400px" }));
      element.append(
        inner,
        Object.assign(document.createElement("div"), { style: "height: 3000px" }),
      );
    });
    expectCaught(
      fitFaults(await fitOf(dialog), [2, 3, 4]).filter((fault) => fault.rule !== 2),
      4,
      /rule 4: scrolls \d+ px itself while .*Inner list/,
    );

    // 5: its top moving as its content changes, as a centred dialog's did before they hung from
    // their tops (#1441): moved here by hand.
    dialog = await open();
    const before = await fitOf(dialog);
    await breakIt(dialog, (element) => {
      element.style.top = `${element.getBoundingClientRect().top + 40}px`;
    });
    expectCaught(
      movedFaults(before, await fitOf(dialog), "an error shown"),
      5,
      /rule 5: an error shown: its top moved from [\d.]+ to [\d.]+/,
    );

    // 6: a title bar control reaching under the window's own buttons.
    await closeAll(page);
    await page.getByRole("banner").evaluate((header) => {
      const wide = document.createElement("button");
      wide.textContent = "Too wide";
      wide.style.cssText = "width: 3000px; flex: none";
      header.append(wide);
    });
    expectCaught(titleBarFaults(await titleBarLayout(page, "99 to fix")), 6, /rule 6: .*Too wide/);
  } finally {
    await app.close();
  }
});
