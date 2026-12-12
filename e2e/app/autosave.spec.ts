import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { ProjectStore } from "@webforge/storage";
import { UNTIL_SAVED } from "./budget.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { type LargeSiteEdits, largeSiteEdits } from "./large-site.js";
import type { WebforgeApp } from "./launch.js";
import { saveStatus } from "./save-status.js";
import type { RendererWindow } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Periodic autosave (P2, F-SITE-3): the site is saved about 2 s after editing pauses and when the
// window closes, so a crash loses at most the last few seconds.

const STARTER_HEADING = "Welcome to our business";

/**
 * How long autosave waits after the last change before it saves: `IDLE_MS` in
 * apps/desktop/src/renderer/storage/autosave.ts, copied here as the renderer can't be imported.
 */
const IDLE_MS = 2_000;

/**
 * The kill test's wait for its edit's save: generous for a stalled disk (#2398), but under
 * autosave's 30 s fallback (`MAX_WAIT_MS`), timed from the edit's first change. So only the save
 * 2 s after the edit can meet it (#2414), unless the run stalls 10 s between that change and the
 * wait.
 */
const UNTIL_IDLE_SAVED = { timeout: 20_000 } as const;

let sitePath: string;

/**
 * The fixture (test.ts), each test's app opening Autosave, a new, empty site in the test's folder,
 * as a double-click on the file does. With `largeSite`, the site is `edits`' large one instead.
 */
const test = fixture.extend<{
  readonly largeSite: boolean;
  readonly edits: LargeSiteEdits | undefined;
}>({
  largeSite: [false, { option: true }],
  edits: async ({ largeSite }, use) => {
    await use(largeSite ? largeSiteEdits(7) : undefined);
  },
  launch: async ({ launch, edits, folder }, use) => {
    sitePath = join(folder, "Autosave.wforge");
    // A new, empty site, as the start screen will create one (1.8).
    ProjectStore.create(sitePath, { name: "Autosave" }).close();
    if (edits !== undefined) {
      const store = ProjectStore.open(sitePath);
      store.saveSite(edits.site);
      store.close();
    }
    await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
  },
});

/**
 * Ends the app abruptly, as a crash or a power cut would: no close handlers, no last save. The
 * whole process tree goes, so no orphaned renderer keeps the site folder busy on Windows.
 */
async function killApp(app: WebforgeApp): Promise<void> {
  const child = app.process();
  const closed = app.waitForEvent("close").catch(() => undefined);
  if (child.pid !== undefined && process.platform === "win32") {
    execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  } else {
    child.kill("SIGKILL");
  }
  await closed;
}

/** Closes the window as the user does (the title bar's close button), then waits for the app. */
async function closeWindow(app: WebforgeApp): Promise<void> {
  // Once it has closed, not once Electron has torn its process down, which can take a minute (#534).
  const closed = app.untilClosed();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });
  await closed;
}

const canvas = (page: Page) => editor(page).canvas;

/**
 * When, by the renderer's clock (`Date.now()`, the same in the canvas's frame and the window), the
 * last key went into the canvas and a save began; kept on each frame's `window`.
 */
type SaveTimes = { lastKeyAt?: number; savingAt?: number };

/**
 * Starts recording {@link SaveTimes} in `page`: each key typed into the canvas without Ctrl or
 * Cmd, and the first time after this that the title bar's save status says a save has begun
 * (`data-status` "saving", not "unsaved": both read "Saving…").
 */
async function recordSaveTimes(page: Page): Promise<void> {
  await canvas(page)
    .locator("h1")
    .evaluate((heading) => {
      const times = window as unknown as SaveTimes;
      heading.ownerDocument.addEventListener(
        "keydown",
        (event) => {
          if (!event.ctrlKey && !event.metaKey) times.lastKeyAt = Date.now();
        },
        { capture: true },
      );
    });
  await page.getByRole("banner").evaluate((banner) => {
    const times = window as unknown as SaveTimes;
    const saving = () => banner.querySelector('[role="status"][data-status="saving"]') !== null;
    const observer = new MutationObserver(() => {
      if (times.savingAt === undefined && saving()) {
        times.savingAt = Date.now();
        observer.disconnect();
      }
    });
    observer.observe(banner, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-status"],
    });
  });
}

/** The {@link SaveTimes} recorded in `page` since {@link recordSaveTimes}. */
async function saveTimes(
  page: Page,
): Promise<{ [Time in keyof SaveTimes]-?: SaveTimes[Time] | undefined }> {
  const { lastKeyAt } = await canvas(page)
    .locator("h1")
    .evaluate(() => ({ lastKeyAt: (window as unknown as SaveTimes).lastKeyAt }));
  const { savingAt } = await page.evaluate(() => ({
    savingAt: (window as unknown as SaveTimes).savingAt,
  }));
  return { lastKeyAt, savingAt };
}

/** Types `text` at the end of the starter heading, as a user editing it on the canvas. */
async function typeIntoHeading(page: Page, text: string): Promise<void> {
  const field = canvas(page).locator("h1 [contenteditable]");
  await field.hover();
  await expect(field).toHaveAttribute("contenteditable", "plaintext-only");
  await field.click();
  await placeCaret(field, "end");
  await page.keyboard.type(text, { delay: 20 });
  await expect(canvas(page).locator("h1")).toHaveText(`${STARTER_HEADING}${text}`);
}

test.describe("autosave", () => {
  test("writes a new site straight away and shows Saved", async ({ page }) => {
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
    await expect(canvas(page).locator("h1")).toHaveText(STARTER_HEADING);
  });

  test("keeps a saved edit when the app is then killed", async ({ app, page: first, relaunch }) => {
    let page = first;
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);

    await typeIntoHeading(page, " today");
    await expect(saveStatus(page)).toHaveText("Saving…");
    // Killed once the title bar says Saved, as a person is told the edit is kept then (help:
    // saving-and-backups). Not a fixed time after the edit (#2389's 3 s): a runner whose disk
    // stalled took longer than that to save, and a kill in the middle of a save rolls it back,
    // as it should (#2398). A save that never finishes fails here, naming the status it shows.
    await expect(saveStatus(page), "the save status, once the edit has saved").toHaveText(
      "Saved",
      UNTIL_IDLE_SAVED,
    );
    await killApp(app);

    // Started again on the site, as a double-click on it does, with user data of its own.
    ({ page } = await relaunch({ freshUserData: true }));
    await expect(canvas(page).locator("h1")).toHaveText(`${STARTER_HEADING} today`);
  });

  test("saves the last edit when the window closes, without waiting for the pause", async ({
    app,
    page: first,
    relaunch,
  }) => {
    let page = first;
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);

    await typeIntoHeading(page, "!");
    await closeWindow(app);

    ({ page } = await relaunch({ freshUserData: true }));
    await expect(canvas(page).locator("h1")).toHaveText(`${STARTER_HEADING}!`);
  });

  test("Ctrl/Cmd+S saves now", async ({ app, page }, testInfo) => {
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
    await recordSaveTimes(page);

    // Pressed while still typing on the canvas, where the habit kicks in.
    await typeIntoHeading(page, " now");
    await expect(saveStatus(page)).toHaveText("Saving…");
    // Main takes the key (the page never sees it), so the press is timed just before it, in the
    // page: on the renderer's clock, as the other times are. Main's can be a clock tick apart on
    // Windows.
    const pressedAt = await page.evaluate(() => Date.now());
    // Through Electron's input pipeline, as a real key press arrives: Playwright's keyboard goes
    // straight to the page and skips the main process's before-input-event.
    await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents;
      const modifiers = [process.platform === "darwin" ? "meta" : "control"] as (
        | "meta"
        | "control"
      )[];
      contents?.sendInputEvent({ type: "keyDown", keyCode: "S", modifiers });
      contents?.sendInputEvent({ type: "keyUp", keyCode: "S", modifiers });
    });
    // However long the disk takes to write it (#2398).
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);

    // Which save it was, from when it began, not from when Saved showed (#2414): autosave's own
    // save can't begin until IDLE_MS after the last key, so one that began between the press and
    // then was Ctrl/Cmd+S's.
    const { lastKeyAt, savingAt } = await saveTimes(page);
    if (lastKeyAt === undefined) throw new Error("no key was seen going into the canvas");
    if (savingAt === undefined) throw new Error('no save status "saving" was seen after the edit');
    // The gaps, for a slow run's report.
    testInfo.annotations.push({
      type: "save times",
      description: `ms from the last key: the press ${pressedAt - lastKeyAt}, the save's start ${
        savingAt - lastKeyAt
      }`,
    });
    // A runner too busy to press well within IDLE_MS of the last key can't tell the two saves
    // apart: 500 ms is left for the press to reach the renderer and the save to begin.
    expect(pressedAt - lastKeyAt, "ms from the last key to the press").toBeLessThan(IDLE_MS - 500);
    // Not a save already under way when the key went down, which Ctrl/Cmd+S would only wait for.
    expect(savingAt - pressedAt, "ms from the press to the save's start").toBeGreaterThanOrEqual(0);
    // Not autosave's save after the pause, however late Saved then showed.
    expect(savingAt - lastKeyAt, "ms from the last key to the save's start").toBeLessThan(IDLE_MS);
  });

  test.describe(() => {
    // Autosave, written as the large site before the app opens it.
    test.use({ largeSite: true });

    test("commits one changed page of a 225-node site at a time, each one saved", async ({
      app,
      page,
      edits,
    }) => {
      // How long such a commit takes is measured by `pnpm e2e:perf` (perf/commit.perf.ts, ADR
      // 0007), not here: on a shared runner, the first commits after the site opens wait for the
      // renderer drawing the page and the canvas CSS compiling, up to 480 ms against a few ms
      // after (#338).
      if (edits === undefined) throw new Error("no large site");
      const { site, changeLists, lastTitle } = edits;
      expect(changeLists.map((list) => list.length)).toEqual(changeLists.map(() => 1));
      // Saved as it opens: the test wrote the site before the launch, so autosave has nothing to
      // send.
      await expect(saveStatus(page)).toHaveText("Saved");

      const statuses = await page.evaluate(
        async ({ changes }) => {
          const { project } = (window as unknown as RendererWindow).webforge;
          const sessionId = (await project.getCurrent())?.sessionId ?? "";
          const results: string[] = [];
          for (const list of changes) {
            results.push(((await project.commit(sessionId, list)) as { status: string }).status);
          }
          return results;
        },
        { changes: changeLists },
      );
      expect(statuses).toEqual(changeLists.map(() => "saved"));

      await closeWindow(app);
      const saved = ProjectStore.open(sitePath, { readOnly: true });
      expect(saved.readSite().pages[site.homePageId]?.title).toBe(lastTitle);
      saved.close();
    });
  });
});
