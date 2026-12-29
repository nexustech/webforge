import { execFileSync } from "node:child_process";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { RICH_TEXT } from "@webforge/engine/puck-dom";
import { ProjectStore } from "@webforge/storage";
import { preparedPowerShell } from "../windows-shell.js";
import { LOOK_WAIT, UNTIL_SAVED } from "./budget.js";
import { placeCaret } from "./caret.js";
import { editor } from "./editor.js";
import { type LargeSiteEdits, largeSiteEdits } from "./large-site.js";
import type { WebforgeApp } from "./launch.js";
import { failSaves, holdSaves, IDLE_MS, pressSave, saveStatus } from "./save-status.js";
import { settled } from "./settled.js";
import type { RendererWindow } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Periodic autosave (P2, F-SITE-3): the site is saved about 2 s after editing pauses and when the
// window closes, so a crash loses at most the last few seconds.

const STARTER_HEADING = "Welcome to our business";

/**
 * How soon after the last key a save must begin to be autosave's save after the pause, not its
 * fallback: that one (`MAX_WAIT_MS`, 30 s in autosave.ts) is timed from the edit's first change, a
 * fraction of a second before its last key, so it can't begin until about 29.8 s after it (#2414).
 */
const BEFORE_FALLBACK_MS = 10_000;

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

/**
 * Windows' end-of-session messages for `app`'s own window, as a shutdown, restart or sign-out
 * sends them to every window (#2432): `WM_QUERYENDSESSION`, and with `end`, `WM_ENDSESSION`
 * straight after, as "Shut down anyway" does. Nothing is shut down, and only the test app's window
 * gets them, through `user32`'s `SendMessage` to its handle:
 * - PowerShell sends only on `send`'s own line, never on its input closing (a worker that ends
 *   early), and `dispose` ends it if `send` never came ({@link preparedPowerShell});
 * - before each message it checks the handle is still a window of the app's main process, so a
 *   handle Windows has given to another program's window since gets nothing.
 * PowerShell starts, and compiles the calls, before this returns, so `send` reaches the window at
 * once, well inside autosave's 2 s. It resolves with the query's answer, 0 when the app holds the
 * end back.
 */
async function sessionEnder(
  app: WebforgeApp,
  { end = false } = {},
): Promise<{ send(): Promise<number>; dispose(): void }> {
  // The main process owns the window: its id, not the launcher's.
  const target = await app.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows()[0];
    return main === undefined
      ? undefined
      : { handle: String(main.getNativeWindowHandle().readBigUInt64LE(0)), owner: process.pid };
  });
  if (target === undefined) throw new Error("The app has no window to send to");
  const ours = `$owner = [uint32]0; [void][Webforge.User32]::GetWindowThreadProcessId($window, [ref]$owner); if ($owner -ne ${target.owner}) { [Console]::Out.WriteLine('not the app''s window'); exit 3 }`;
  const script = [
    'Add-Type -Name User32 -Namespace Webforge -MemberDefinition \'[DllImport("user32.dll")] public static extern System.IntPtr SendMessage(System.IntPtr window, uint message, System.IntPtr w, System.IntPtr l); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint process);\'',
    `$window = [System.IntPtr]::new([long]${target.handle})`,
    "[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()",
    "if ([Console]::In.ReadLine() -ne 'send') { exit 2 }",
    ours,
    "$answer = [Webforge.User32]::SendMessage($window, 0x11, [System.IntPtr]::Zero, [System.IntPtr]::Zero)",
    ...(end
      ? [
          ours,
          "[void][Webforge.User32]::SendMessage($window, 0x16, [System.IntPtr]::new(1), [System.IntPtr]::Zero)",
        ]
      : []),
    "[Console]::Out.WriteLine([long]$answer)",
  ].join("; ");
  const shell = await preparedPowerShell(script, { word: "send" });
  return {
    async send() {
      const result = await shell.act();
      if (result.code !== 0 || !/^-?\d+$/.test(result.last)) {
        throw new Error(
          `PowerShell didn't send: it exited ${String(result.code)}, printing ${result.output || "nothing"}`,
        );
      }
      return Number(result.last);
    },
    dispose: () => shell.dispose(),
  };
}

/**
 * Undefined once Webforge has said it has closed (`saidClosed`), or else why not: it hadn't when
 * the fixture's close gave up and ended it (30 s), and what `lookAt` last saw of its window, read
 * every half second until then (anti-pattern 20).
 */
async function closedByItself(
  app: WebforgeApp,
  lookAt: () => Promise<string>,
): Promise<string | undefined> {
  let seen = "nothing yet";
  const looking = setInterval(() => {
    void lookAt().then(
      (what) => {
        seen = `its window still open, ${what}`;
      },
      () => {
        seen = "its window gone";
      },
    );
  }, 500);
  try {
    const how = await Promise.race([
      app.saidClosed.then(() => "said" as const),
      app.untilClosed().then(() => "ended" as const),
    ]);
    return how === "said"
      ? undefined
      : `it didn't say it had closed before the fixture ended it; last seen, ${seen}`;
  } finally {
    clearInterval(looking);
  }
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
 * When things happened since {@link recordSaveTimes} began: the last key typed into the canvas,
 * and the first time the title bar's save status said a save had begun (`data-status` "saving",
 * not "unsaved": both read "Saving…"). In ms, by the window's `performance.now()`, which the
 * canvas's frame reads too: one clock, which unlike `Date.now()` never steps.
 */
type SaveTimes = { lastKeyAt?: number; savingAt?: number };

/** Where {@link recordSaveTimes} keeps its recording, on the window and the canvas's frame. */
type Recording = {
  saveTimes?: SaveTimes;
  saveTimesObserver?: MutationObserver;
  saveTimesKeys?: true;
};

/** The window's `performance.now()`, the clock {@link SaveTimes} are on. */
const now = (page: Page) => page.evaluate(() => performance.now());

/** Starts recording {@link SaveTimes} in `page` afresh. */
async function recordSaveTimes(page: Page): Promise<void> {
  await page.getByRole("banner").evaluate((banner) => {
    const recording = window as unknown as Recording;
    recording.saveTimesObserver?.disconnect();
    const times: SaveTimes = {};
    recording.saveTimes = times;
    const observer = new MutationObserver(() => {
      if (banner.querySelector('[role="status"][data-status="saving"]') !== null) {
        times.savingAt = performance.now();
        observer.disconnect();
      }
    });
    observer.observe(banner, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-status"],
    });
    recording.saveTimesObserver = observer;
  });
  await canvas(page)
    .locator("h1")
    .evaluate((heading) => {
      // Once for the frame: the listener writes to whichever recording is the window's now.
      const frame = window as unknown as Recording;
      if (frame.saveTimesKeys === true) return;
      frame.saveTimesKeys = true;
      const host = window.parent;
      heading.ownerDocument.addEventListener(
        "keydown",
        (event) => {
          const times = (host as unknown as Recording).saveTimes;
          if (times !== undefined && !event.ctrlKey && !event.metaKey) {
            times.lastKeyAt = host.performance.now();
          }
        },
        { capture: true },
      );
    });
}

/** The {@link SaveTimes} recorded in `page` since {@link recordSaveTimes}. */
async function saveTimes(page: Page): Promise<SaveTimes> {
  return page.evaluate(() => ({ ...(window as unknown as Recording).saveTimes }));
}

/** `at` as ms after `from`, rounded, for a test's report: "+1234". */
const after = (at: number | undefined, from: number) =>
  at === undefined ? "not seen" : `+${Math.round(at - from)}`;

/**
 * Why a Ctrl/Cmd+S try can't show that Ctrl/Cmd+S began its save, or undefined when it does: the
 * save began after the press, and less than IDLE_MS after the last key, before autosave's own
 * could have (#2414).
 */
function spoiledTry(lastKeyAt: number, pressedAt: number, savingAt: number): string | undefined {
  // Too late to tell the saves apart: 500 ms is left for the press to reach the renderer and the
  // save to begin.
  if (pressedAt - lastKeyAt >= IDLE_MS - 500) return "pressed too late to tell";
  // A save already under way, which Ctrl/Cmd+S would only wait for.
  if (savingAt < pressedAt) return "a save began before the press";
  if (savingAt - lastKeyAt >= IDLE_MS)
    return `the save began ${IDLE_MS} ms or more after the last key`;
  return undefined;
}

/**
 * Types `text` at the end of the starter heading, as a user editing it on the canvas, after what
 * the test typed `before`.
 */
async function typeIntoHeading(page: Page, text: string, before = ""): Promise<void> {
  const field = canvas(page).locator("h1 [contenteditable]");
  await field.hover();
  await expect(field).toHaveAttribute("contenteditable", "plaintext-only");
  await field.click();
  await placeCaret(field, "end");
  await page.keyboard.type(text, { delay: 20 });
  await expect(canvas(page).locator("h1")).toHaveText(`${STARTER_HEADING}${before}${text}`);
}

test.describe("autosave", () => {
  test("writes a new site straight away and shows Saved", async ({ page }) => {
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
    await expect(canvas(page).locator("h1")).toHaveText(STARTER_HEADING);
  });

  test("keeps a saved edit when the app is then killed", async ({ app, page: first, relaunch }) => {
    let page = first;
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
    await recordSaveTimes(page);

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
    // Saved by autosave's save after the pause, not by its 30 s fallback, which would also meet
    // that wait (#2414): told apart by when the save began.
    const { lastKeyAt, savingAt } = await saveTimes(page);
    if (lastKeyAt === undefined) throw new Error("no key was seen going into the canvas");
    expect(
      (savingAt ?? Number.POSITIVE_INFINITY) - lastKeyAt,
      "ms from the last key to the save's start",
    ).toBeLessThan(BEFORE_FALLBACK_MS);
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

  test("keeps rich text typed just before the window closes (#2430)", async ({ app, page }) => {
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
    // The starter page's Text, its rich text being edited, the caret at its end.
    const text = canvas(page).locator(".site-text").first();
    const richText = text.locator(RICH_TEXT);
    await text.click();
    await richText.click();
    await expect(richText).toBeFocused();
    await placeCaret(richText, "end");

    // The window closes the moment the editor shows the text: after the keys, as a person's close
    // would come, but while the editor still holds them back (Puck sends them 50 ms later). Main
    // closes it, as the title bar's button, Alt+F4 and quitting do (flush-on-close.ts), told by
    // the page's console: `window.close()` from the page would skip main's save altogether.
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows()[0];
      main?.webContents.on("console-message", (event) => {
        if (event.message === "webforge-e2e: typed") main.close();
      });
    });
    await richText.evaluate((field) => {
      const observer = new MutationObserver(() => {
        if ((field.textContent ?? "").endsWith(" Open daily.")) {
          observer.disconnect();
          console.info("webforge-e2e: typed");
        }
      });
      observer.observe(field, { subtree: true, childList: true, characterData: true });
    });
    const closed = app.untilClosed();
    await page.keyboard.type(" Open daily.", { delay: 0 });
    // A close that never comes names what the editor last showed (anti-pattern 20).
    const notClosed = await closedByItself(
      app,
      async () => `the editor showing "${await richText.textContent({ timeout: LOOK_WAIT })}"`,
    );
    if (notClosed !== undefined) throw new Error(`the window didn't close: ${notClosed}`);
    await closed;

    const saved = ProjectStore.open(sitePath, { readOnly: true });
    try {
      expect(JSON.stringify(saved.readSite()), "the site as saved").toContain(" Open daily.");
    } finally {
      saved.close();
    }
  });

  // Windows ending the session never sends the window its close (#2432): main holds the end back
  // on its query, saves, and quits.
  test.describe(() => {
    test.skip(process.platform !== "win32", "Windows' end of a session; macOS and Linux quit");

    test("saves the last edit when Windows ends the session, then quits (#2432)", async ({
      app,
      page,
    }) => {
      await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
      const ender = await sessionEnder(app);
      try {
        await typeIntoHeading(page, " today");
        // Not saved yet: autosave waits 2 s after the last key, and the query comes now.
        await expect(saveStatus(page)).toHaveAttribute("data-status", "unsaved");

        expect(await ender.send(), "the query's answer: 0, the end held back").toBe(0);
      } finally {
        ender.dispose();
      }
      // Webforge's own word that it has closed, which a kill never gives.
      const notClosed = await closedByItself(
        app,
        async () =>
          `its save status "${await saveStatus(page).getAttribute("data-status", { timeout: LOOK_WAIT })}"`,
      );
      expect(notClosed, "Webforge quit once saved").toBeUndefined();

      const saved = ProjectStore.open(sitePath, { readOnly: true });
      try {
        expect(JSON.stringify(saved.readSite()), "the site as saved").toContain(" today");
      } finally {
        saved.close();
      }
    });

    test("leaves the site file whole when Windows ends the session at once (#2432)", async ({
      app,
      page,
    }) => {
      await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
      const ender = await sessionEnder(app, { end: true });
      const closed = app.untilClosed();
      try {
        await typeIntoHeading(page, " today");
        // "Shut down anyway": Electron ends the process as the end comes, around the save's start.
        await ender.send();
      } finally {
        ender.dispose();
      }
      await closed;

      // The last completed save, the edit's or the one before, never a half-written file. Opened
      // to write, as the app opens it, so SQLite rolls back a save cut off mid-commit.
      const saved = ProjectStore.open(sitePath);
      try {
        expect(saved.readSite().pages[saved.readSite().homePageId], "the home page").toBeDefined();
      } finally {
        saved.close();
      }
    });
  });

  test("a save that fails while searching commands moves nothing there (#2514)", async ({
    app,
    page,
  }) => {
    await expect(saveStatus(page)).toHaveAttribute("data-status", "saved", UNTIL_SAVED);
    const letGo = await holdSaves(app, { thenRefused: true });
    await typeIntoHeading(page, " today");
    await expect(saveStatus(page)).toHaveAttribute("data-status", "saving");
    // In an edited heading the key is the page's: the button in the title bar opens the same box.
    await page
      .getByRole("banner")
      .getByRole("button", { name: /^Search commands/ })
      .click();
    const search = page.getByRole("dialog", { name: "Commands", exact: true });
    await search.getByRole("combobox").fill("pre");
    const before = await settled(search);

    // Refused, and any save after it, which would show "Saved" again.
    await letGo();
    await failSaves(app);
    // Behind the dialog, which hides the title bar from a screen reader: found by its attribute.
    await expect(page.locator('[data-status="error"]')).toHaveCount(1);
    expect(await search.boundingBox()).toEqual(before);
    await expect(search.getByRole("combobox")).toHaveValue("pre");
    await expect(search.getByRole("combobox")).toBeFocused();
  });

  test("says a write-protected site's changes aren't saved, and saves again once it can (#2468)", async ({
    page: first,
    relaunch,
  }) => {
    await expect(saveStatus(first)).toHaveText("Saved", UNTIL_SAVED);
    // Protected while it's open, which stops nothing until it's opened again.
    chmodSync(sitePath, 0o444);
    try {
      const { page } = await relaunch();
      await typeIntoHeading(page, " today");
      await expect(saveStatus(page)).toHaveAttribute("data-status", "error", UNTIL_SAVED);
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Not saved", exact: true })
        .click();
      await expect(page.getByRole("dialog", { name: "Not saved", exact: true })).toContainText(
        "this site's file is read-only",
      );
    } finally {
      // Before the clean-up too: Windows can't delete a write-protected file.
      chmodSync(sitePath, 0o644);
    }

    const { page } = await relaunch();
    await expect(canvas(page).locator("h1")).toHaveText(STARTER_HEADING);
    await typeIntoHeading(page, " daily");
    await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
  });

  test("Ctrl/Cmd+S saves now", async ({ app, page }, testInfo) => {
    // Which save it was, from when it began, not from when Saved showed (#2414): autosave's own
    // save can't begin until IDLE_MS after the last key, so one that began between the press and
    // then was Ctrl/Cmd+S's. A runner that stalls for a second or more between the last key and
    // the save's start can spoil a try, so there are three; a Ctrl/Cmd+S that does nothing spoils
    // every one, as its save always begins IDLE_MS or more after the last key.
    const tries: string[] = [];
    let current = "";
    let typed = "";
    try {
      for (let attempt = 1; attempt <= 3; attempt++) {
        await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
        await recordSaveTimes(page);
        // Pressed while still typing on the canvas, where the habit kicks in.
        await typeIntoHeading(page, " now", typed);
        typed += " now";
        await expect(saveStatus(page)).toHaveText("Saving…");
        current = `try ${attempt}: not pressed`;
        const pressedAt = await now(page);
        await pressSave(app);
        const sentAt = await now(page);
        current = `try ${attempt}: not saved`;
        // However long the disk takes to write it (#2398).
        await expect(saveStatus(page), `the save status, try ${attempt}`).toHaveText(
          "Saved",
          UNTIL_SAVED,
        );

        const { lastKeyAt, savingAt } = await saveTimes(page);
        if (lastKeyAt === undefined) throw new Error("no key was seen going into the canvas");
        current = [
          `try ${attempt}, ms after the last key: pressed ${after(pressedAt, lastKeyAt)}`,
          `sent ${after(sentAt, lastKeyAt)}`,
          `the save began ${after(savingAt, lastKeyAt)}`,
        ].join(", ");
        if (savingAt === undefined) throw new Error(`no save was seen beginning: ${current}`);
        const spoiled = spoiledTry(lastKeyAt, pressedAt, savingAt);
        tries.push(spoiled === undefined ? current : `${current} (${spoiled})`);
        current = "";
        if (spoiled === undefined) return;
      }
      throw new Error(`no try showed Ctrl/Cmd+S beginning the save: ${tries.join("; ")}`);
    } finally {
      // The times, for a slow or failed run's report, a try cut short included.
      const report = [...tries, ...(current === "" ? [] : [current])];
      testInfo.annotations.push({ type: "save times", description: report.join("; ") });
    }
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
