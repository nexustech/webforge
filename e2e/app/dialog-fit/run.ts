import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { type MediaId, newId } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { timeForRun } from "../budget.js";
import { cutSelects } from "../cut-text.js";
import {
  type Fit,
  type FitFault,
  type FitRule,
  fitFaults,
  fitOf,
  movedFaults,
  sizeWindow,
} from "../fits.js";
import {
  closedIfItThrows,
  launchDesktopApp,
  newUserDataDir,
  type WebforgeApp,
  waitForCanvas,
} from "../launch.js";
import { reasonlessItems } from "../menu-reasons.js";
import { chooseFromMenu } from "../menus.js";
import { pressSave, saveStatus } from "../save-status.js";
import { writeSite } from "../test.js";
import {
  type Context,
  type FitCase,
  type FitWindow,
  KNOWN_FAULTS,
  type KnownFault,
  nameIn,
} from "./cases.js";
import { keyboardFaults, tabRoundFaults } from "./keyboard.js";
import type { Round } from "./rounds.js";
import { closeAll, folders, sectionFaults } from "./state.js";

// How dialog-fit's rounds run a case (#1433): the app started with its seeded site, each case
// opened, held to its round's rules and closed, and the faults reported. Split out of
// dialog-fit.spec.ts (#1984).

/** The seeded destination's id: a fixed one, so each round's site has the same. */
const FIT_DESTINATION_ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

/**
 * A site with what the cases need: a Hero with a picture from Media placed on it, a heading set to
 * Don't Publish (Publish's line, #1512), a second page to delete, a web address (so Export doesn't
 * ask for one first), a version, and a destination to publish to, whose Remove asks (#2009).
 */
export function seedSite(folder: string): string {
  const path = join(folder, "Rosa's Bakery.wforge");
  writeSite(path, {
    name: "Rosa's Bakery",
    language: "en-GB",
    build: (site, store) => {
      const { hash } = store.putAsset({
        mediaId: "shop",
        data: heroPhoto(),
        mime: "image/jpeg",
        width: 1600,
        height: 1000,
        originalName: "Shop front.jpg",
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
    },
  });
  // Its versions, of the site as saved: writeSite's build runs before the save.
  const store = ProjectStore.open(path);
  try {
    store.saveVersion("First draft", "manual");
    // Two {appName} saved, whose menus have Keep This Version too (#1494): a round that runs past
    // midnight saves a second "Start of the day" itself, so the case is seeded with it (#2079).
    store.saveVersion("", "daily");
    store.saveVersion("", "daily");
    // A web host with no password saved on this computer: removing it touches no keychain entry,
    // and its question's Esc removes nothing.
    store.writeMeta("publishDestinations", [
      {
        id: FIT_DESTINATION_ID,
        name: "Rosa's web host",
        kind: "file-transfer",
        settings: {
          protocol: "ftps",
          host: "ftp.rosas.example",
          user: "rosa",
          folder: "/public_html",
        },
      },
    ]);
  } finally {
    store.close();
  }
  return path;
}

/**
 * Launches the app on a seeded site, in `round`'s appearance, size, text size and display
 * scaling. Not the app specs' fixture (`test.ts`, #1978): a round launches again mid-test when a
 * case leaves something open, and a fixture owns only the test's first launch.
 */
export async function start(round: Round): Promise<Context> {
  const userData = newUserDataDir();
  const siteFolder = mkdtempSync(join(tmpdir(), "webforge-fit-"));
  folders.push(userData, siteFolder);
  const app = await launchDesktopApp({
    userDataDir: userData,
    args: [
      seedSite(siteFolder),
      ...(round.scale === undefined ? [] : [`--force-device-scale-factor=${round.scale}`]),
    ],
    theme: round.theme,
  });
  // Closed if a step after the launch throws, the step's own error going on (#2292).
  let page: Page | undefined;
  await closedIfItThrows(app, async () => {
    page = await app.firstWindow();
    await readyForRound(app, page, round);
  });
  if (page === undefined) throw new Error("the app gave no window");
  return { app, page, window: "editor", round };
}

/**
 * How long File › Close Site may take to show the start screen, on CI: the last save, then the home
 * page's picture for the Recent list, 5 s each (`start-screen.spec.ts`).
 */
const CLOSE_SITE_MS = 15_000;

/**
 * The start screen, reached from the editor as a person reaches it, with File › Close Site (#2370):
 * in the app already running, so a round's start screen costs no launch. The window starts over, so
 * it's made ready for the round again: the text size is only checked, as `sizeWindow` presses keys
 * for a zoom that has changed and fails where they do nothing.
 */
export async function showStartScreen(context: Context): Promise<Context> {
  const { app, page, round } = context;
  if (!(await closeAll(page))) throw new Error("something stayed open over the editor");
  // Saved first: the title bar's step ends on a refused save, which Close Site would try again.
  await pressSave(app);
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saved", {
    timeout: timeForRun(CLOSE_SITE_MS),
  });
  await chooseFromMenu(app, page, "File", "Close Site");
  await expect(
    page.getByRole("heading", { name: "Get started" }),
    "File › Close Site shows the start screen, asking nothing",
  ).toBeVisible({ timeout: timeForRun(CLOSE_SITE_MS) });
  await asRound(app, page, round);
  return { ...context, window: "start" };
}

/** The app started for `round`, showing `window`: what a case that breaks it is followed by. */
export async function startIn(window: FitWindow, round: Round): Promise<Context> {
  const context = await start(round);
  if (window === "editor") return context;
  let shown = context;
  await closedIfItThrows(context.app, async () => {
    shown = await showStartScreen(context);
  });
  return shown;
}

/**
 * The window made ready for `round`: its waits shortened, its canvas shown, in the round's
 * appearance, at its size, text size and display scaling.
 */
export async function readyForRound(app: WebforgeApp, page: Page, round: Round): Promise<void> {
  // A case that can't find what it clicks gives up in 10 s, not at the test's timeout; locally
  // in three times that, on a machine that may be busy (#1690).
  page.setDefaultTimeout(timeForRun(10_000));
  await waitForCanvas(page);
  await asRound(app, page, round);
}

/** The window in `round`'s appearance, at its size, text size and display scaling. */
async function asRound(app: WebforgeApp, page: Page, round: Round): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-theme", round.theme);
  await sizeWindow(app, page, round);
  // Drawn at that size: the side columns fold to their strips a render after the window narrows, and
  // a case opened before then clicked a tab that had just gone (6 of 20 starts, 24 Dec 2026, #2657).
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve)));
      }),
  );
  // At the round's display scaling, or it fails, never skips (#2639): a system that ignored the
  // switch would check the round at 100% and pass. Only a round that sets one: the others run at
  // the screen's own scaling (2 on a Retina Mac), which `sizeWindow`'s zoom counts from.
  if (round.scale !== undefined) {
    const scale = round.scale * round.zoom;
    await expect
      .poll(() => page.evaluate(() => window.devicePixelRatio), {
        message: `${round.name}: the page's devicePixelRatio isn't ${scale}. Did the app ignore --force-device-scale-factor=${round.scale}?`,
        timeout: timeForRun(10_000),
      })
      .toBeCloseTo(scale, 3);
  }
}

/** Whether the known fault `entry` accounts for `fault`: its rule, after its change if it names one. */
const covers = (entry: KnownFault, fault: FitFault) =>
  entry.rule === fault.rule && (entry.change === undefined || entry.change === fault.change);

/**
 * `faults` against the faults known for `name` in `round` (from `knownFaults`, by default
 * {@link KNOWN_FAULTS}): the rules broken that no known fault accounts for, the known faults that
 * no longer show, and a message naming the case, the round and every number measured.
 */
export function faultReport(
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
export function expectFaults(name: string, round: Round, faults: readonly FitFault[]): void {
  const { unexpected, fixed, message } = faultReport(name, round, faults);
  expect.soft({ unexpected, fixed: fixed.map((entry) => entry.issue) }, message).toEqual({
    unexpected: [],
    fixed: [],
  });
}

/** An error's first line and, when it timed out, what it was waiting for. */
export function firstLines(error: unknown): string {
  const lines = String(error).split("\n");
  const waiting = lines.map((line) => line.trim()).find((line) => line.startsWith("- waiting for"));
  return waiting === undefined ? (lines[0] ?? "") : `${lines[0]} (${waiting.slice(2)})`;
}

/** How long rule 9 lets a select's tooltip catch up with its width (CI's; longer on a busy machine). */
const SELECT_SETTLE_MS = 1000;

/**
 * Rule 9: each select drawn in `target` whose choice is cut short with no tooltip saying it.
 * `Select` gives its tooltip after a `ResizeObserver` and a render, so a cut one is measured again
 * for up to {@link SELECT_SETTLE_MS} before it's a fault (#2149); one that fits ends it at once.
 */
async function selectFaults(target: Locator): Promise<FitFault[]> {
  const until = Date.now() + timeForRun(SELECT_SETTLE_MS);
  let { cut } = await cutSelects(target);
  while (cut.length > 0 && Date.now() < until) {
    await target.page().waitForTimeout(100);
    ({ cut } = await cutSelects(target));
  }
  return cut.map((says) => ({ rule: 9, says: `a select's choice cut short: ${says}` }));
}

/** Rule 10 (#2251): a menu's items that are off without saying why, once under their run. */
async function reasonFaults(
  each: FitCase,
  rules: readonly FitRule[],
  target: Locator,
): Promise<FitFault[]> {
  if (!rules.includes(10) || each.kind !== "menu") return [];
  return (await reasonlessItems(target)).map((says) => ({ rule: 10, says }));
}

/** Opens `each`, measures it, drives its changes, and checks what it found. */
export async function checkCase(context: Context, each: FitCase): Promise<void> {
  const { page, round } = context;
  const target = await each.open(context);
  const onStart = context.window === "start";
  const rules = round.rules.filter(
    (rule) =>
      rule !== 6 &&
      // A menu holds no scroll area of its own to check rule 4 against.
      (each.kind !== "menu" || rule !== 4) &&
      // The keyboard's two are the editor's alone (`Round.rules`).
      (!onStart || (rule !== 7 && rule !== 8)),
  );
  // A menu hangs from its title in the title bar, over its last 2 px.
  const overlap = each.kind === "menu" ? 2 : 0;
  let fit: Fit = await fitOf(target);
  // To the window's exact edge at a display scaling (#2639).
  const exact = round.scale !== undefined;
  const faults = fitFaults(fit, rules, overlap, exact);
  if (rules.includes(9)) faults.push(...(await selectFaults(target)));
  faults.push(...(await reasonFaults(each, rules, target)));
  if (rules.includes(7) && each.kind === "dialog")
    faults.push(...(await keyboardFaults(page, target)));
  if (rules.includes(8) && each.kind === "dialog")
    faults.push(...(await tabRoundFaults(page, target)));
  if (round.changes) {
    for (const change of each.changes ?? []) {
      if (onStart && change.editorOnly === true) continue;
      await change.run(target, context);
      const after = await fitOf(target);
      for (const fault of movedFaults(fit, after, change.name)) {
        faults.push({ ...fault, change: change.name });
      }
      const changed = [
        ...fitFaults(after, rules, overlap, exact),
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
  expectFaults(nameIn(each.name, context.window), round, faults);
}
