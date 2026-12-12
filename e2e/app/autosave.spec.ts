import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { ProjectStore } from "@webforge/storage";
import { UNTIL_SAVED } from "./budget.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { type LargeSiteEdits, largeSiteEdits } from "./large-site.js";
import { removeWhenFree, type WebforgeApp } from "./launch.js";
import { saveStatus } from "./save-status.js";
import type { RendererWindow } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Periodic autosave (P2, F-SITE-3): the site is saved about 2 s after editing pauses and when the
// window closes, so a crash loses at most the last few seconds.

const STARTER_HEADING = "Welcome to our business";

let sitePath: string;

/**
 * The fixture (test.ts), each test's app opening Autosave, a new, empty site in a folder of its own,
 * as a double-click on the file does; removed after the app has closed. With `largeSite`, the site
 * is `edits`' large one instead.
 */
const test = fixture.extend<{
  readonly largeSite: boolean;
  readonly edits: LargeSiteEdits | undefined;
}>({
  largeSite: [false, { option: true }],
  edits: async ({ largeSite }, use) => {
    await use(largeSite ? largeSiteEdits(7) : undefined);
  },
  launch: async ({ launch, edits }, use) => {
    const dir = mkdtempSync(join(tmpdir(), "webforge-autosave-"));
    try {
      sitePath = join(dir, "Autosave.wforge");
      // A new, empty site, as the start screen will create one (1.8).
      ProjectStore.create(sitePath, { name: "Autosave" }).close();
      if (edits !== undefined) {
        const store = ProjectStore.open(sitePath);
        store.saveSite(edits.site);
        store.close();
      }
      await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
    } finally {
      void removeWhenFree(dir);
    }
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
      UNTIL_SAVED,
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

  test("Ctrl/Cmd+S saves now", async ({ app, page }) => {
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);

    // Pressed while still typing on the canvas, where the habit kicks in.
    await typeIntoHeading(page, " now");
    await expect(saveStatus(page)).toHaveText("Saving…");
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

    // Well before the 2 s pause would have saved it.
    await expect(saveStatus(page)).toHaveText("Saved", { timeout: 1_500 });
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
      // Saved as it opens: the test wrote the site before the launch, so main has nothing to save.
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
