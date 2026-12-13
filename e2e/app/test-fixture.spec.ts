import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ProjectStore } from "@webforge/storage";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { isRunning, REMOVE_POLL_MS, userDataOf } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { expect, removeOnceGone, test, writeSite } from "./test.js";

// The app's specs' fixture (#1978, test.ts) checks itself: after a test that fails, the app it
// launched is closed, the site file it wrote is gone with its folder, so is the test's own user data
// folder (#1979), and the failure kept a screenshot of the window. The file runs in order, and a
// check reads what the test before it left.

/** What the failing test, and its fixtures' teardown, left for the next test to check. */
const left: {
  pid?: number | undefined;
  folder?: string | undefined;
  userData?: string | undefined;
  testFolder?: string | undefined;
  freshUserData?: string | undefined;
  preLaunchSite?: string | undefined;
  noAppFolder?: string | undefined;
  attachments?: readonly string[];
} = {};

/** The fixture, with what the failing test attached read last, once every other fixture is done. */
const checked = test.extend<{ attachments: undefined }>({
  attachments: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
    async ({}, use, testInfo) => {
      await use(undefined);
      left.attachments = testInfo.attachments.map((attachment) => attachment.name);
    },
    { auto: true },
  ],
});

checked.describe.configure({ mode: "serial" });
checked.use({ siteFile: { name: "Fixture", build: () => undefined } });

checked(
  "a failing test is failed, with the app and its site file up (expected to fail)",
  async ({ app, page, folder }) => {
    checked.fail();
    left.pid = app.process().pid;
    const site = (await app.evaluate(() => process.argv)).find((arg) => arg.endsWith(".wforge"));
    left.folder = site === undefined ? undefined : dirname(site);
    left.userData = await userDataOf(app);
    // A file of the test's own in its folder (#2342), which must go once its app has.
    writeFileSync(join(folder, "made.txt"), "the test's own");
    left.testFolder = folder;
    await expect(page.getByRole("banner")).toBeVisible();
    expect("a failure", "on purpose").toBe("the fixture's to clean up after");
  },
);

checked("closed the failed test's app, removed its folder and kept a screenshot", async () => {
  // Each test of this file reads what the one before it left: run the file whole.
  expect(left.pid, "the failing test ran first, in this worker").toBeDefined();
  await expect.poll(() => isRunning(left.pid), { timeout: 30_000 }).toBe(false);
  expect(left.folder, "the failing test's site folder").toBeDefined();
  expect(left.userData, "the failing test's user data folder").toBeDefined();
  expect(left.testFolder, "the failing test's own folder").toBeDefined();
  // As long as removeWhenFree may take on a busy Windows runner (#1112): 40 tries, 200 ms more
  // between each, about 164 s.
  checked.setTimeout(REMOVE_POLL_MS + 30_000);
  await expect.poll(() => existsSync(left.folder ?? ""), { timeout: REMOVE_POLL_MS }).toBe(false);
  await expect.poll(() => existsSync(left.userData ?? ""), { timeout: REMOVE_POLL_MS }).toBe(false);
  await expect
    .poll(() => existsSync(left.testFolder ?? ""), { timeout: REMOVE_POLL_MS })
    .toBe(false);
  expect(left.attachments).toContain("window");
});

// A relaunch (#1979) closes the test's app before it starts the next, on the same user data: the
// app's single-instance lock, which its user data folder keys, would end the next one at once.
// Its window is the test's from then on.
test("relaunch closes the app first, then starts it again on the same user data", async ({
  app,
  relaunch,
}) => {
  const first = app.process().pid;
  const userData = await userDataOf(app);
  // Asked as the next launch starts, before Electron does: the first app must be gone by then.
  let firstRunningAtStart: boolean | undefined;

  const again = await relaunch({
    beforeStart: () => {
      firstRunningAtStart = isRunning(first);
    },
  });

  expect(firstRunningAtStart, "the first app, as the second started").toBe(false);
  expect(again.app.process().pid).not.toBe(first);
  expect(await userDataOf(again.app)).toBe(userData);
  await expect(again.page.getByRole("banner")).toBeVisible();
});

// A relaunch on new user data (#1979) starts as on another computer: nothing the first app kept in
// its user data reaches it, and the launch's preferences are written there again. Its folder goes
// with the test's, which the next test checks.
test("relaunch on new user data starts on a folder of its own, without the first's", async ({
  app,
  relaunch,
}) => {
  const userData = await userDataOf(app);
  // Something the first app kept for the person: it mustn't reach the next.
  writeFileSync(join(userData, "kept-by-the-first.txt"), "");

  const again = await relaunch({ freshUserData: true });

  const fresh = await userDataOf(again.app);
  expect(fresh).not.toBe(userData);
  expect(existsSync(join(fresh, "kept-by-the-first.txt"))).toBe(false);
  // The launch's theme, written there again.
  await expect(again.page.locator("html")).toHaveAttribute("data-theme", "dark");
  left.freshUserData = fresh;
});

test("the new user data folder goes with the test's, once its app has closed", async () => {
  // A removal waited for, up to REMOVE_POLL_MS.
  test.setTimeout(REMOVE_POLL_MS + 30_000);
  expect(left.freshUserData, "the relaunch's new user data folder").toBeDefined();
  await expect
    .poll(() => existsSync(left.freshUserData ?? ""), { timeout: REMOVE_POLL_MS })
    .toBe(false);
});

// The guard (#2342): a test's own folder is never removed while an app it launched still runs.
// Given processes as Node keeps them, no app is launched: one that hasn't exited keeps the folder,
// and the test that would remove it fails, naming both; the site file's and user data's folders go
// either way, once nothing holds them. Once it has exited, the folder goes too.
test("keeps a test's folder while an app it launched still runs, and says so (#2342)", async () => {
  // Two removals waited for, each up to REMOVE_POLL_MS.
  test.setTimeout(2 * REMOVE_POLL_MS + 30_000);
  const folder = mkdtempSync(join(tmpdir(), "webforge-guard-test-"));
  const other = mkdtempSync(join(tmpdir(), "webforge-guard-other-"));
  const running = { pid: 4242, exitCode: null, signalCode: null };

  await expect(removeOnceGone([running], folder, [other], 300)).rejects.toThrow(
    `the test's folder ${folder} would be removed while its app still runs (process 4242, #2342)`,
  );
  expect(existsSync(folder), "the test's folder, kept").toBe(true);
  await expect.poll(() => existsSync(other), { timeout: REMOVE_POLL_MS }).toBe(false);

  await removeOnceGone(
    [
      { ...running, exitCode: 0 },
      { ...running, signalCode: "SIGTERM" },
    ],
    folder,
    [],
    300,
  );
  await expect.poll(() => existsSync(folder), { timeout: REMOVE_POLL_MS }).toBe(false);
});

/**
 * The fixture with a site the app opens, made in the test's own folder before the launch: the
 * shape a spec's `launch` override takes for files the app needs from its start (#1979).
 */
const opening = test.extend({
  launch: async ({ launch, folder }, use) => {
    const site = join(folder, "Before the launch.wforge");
    // A site saved under its own name: an empty one would open as the app's starter site.
    writeSite(site, { name: "Before the launch", build: () => undefined });
    left.preLaunchSite = site;
    await use({ ...launch, args: [...(launch.args ?? []), site] });
  },
});

opening.describe(() => {
  // The site made before the launch is the one the app opens, not the file's siteFile.
  opening.use({ siteFile: undefined });

  opening(
    "a launch override's file in the test's folder is there for the app's start",
    async ({ page }) => {
      await expect(page.getByRole("banner")).toContainText("Before the launch");
    },
  );
});

test("the launch override's file goes with the test's folder after the test", async () => {
  // A removal waited for, up to REMOVE_POLL_MS.
  test.setTimeout(REMOVE_POLL_MS + 30_000);
  expect(left.preLaunchSite, "the site made before the launch").toBeDefined();
  // The folder, which goes last, with the site in it.
  await expect
    .poll(() => existsSync(dirname(left.preLaunchSite ?? "")), { timeout: REMOVE_POLL_MS })
    .toBe(false);
});

// A test that launches no app: the folder's own teardown removes it, as no session took it.
test("a test with no app has a folder of its own too", ({ folder }) => {
  writeFileSync(join(folder, "made.txt"), "");
  left.noAppFolder = folder;
});

test("the folder of a test with no app goes after it", async () => {
  // A removal waited for, up to REMOVE_POLL_MS.
  test.setTimeout(REMOVE_POLL_MS + 30_000);
  expect(left.noAppFolder, "the folder of the test with no app").toBeDefined();
  await expect
    .poll(() => existsSync(left.noAppFolder ?? ""), { timeout: REMOVE_POLL_MS })
    .toBe(false);
});

// writeSite's defaults are the site every `siteFile` and launch override without them has always
// had (#2377): a spec that sets them gets its own site, one that doesn't keeps this one.
test("writeSite writes a site in English, with Home and Page not found, unless told", ({
  folder,
}) => {
  const read = (file: string) => {
    const store = ProjectStore.open(join(folder, file), { readOnly: true });
    try {
      const site = store.readSite();
      const titles = site.pageOrder.map((id) => site.pages[id]?.title);
      return { name: site.settings.general.name, language: site.settings.general.language, titles };
    } finally {
      store.close();
    }
  };
  writeSite(join(folder, "Plain.wforge"), { build: () => undefined });
  writeSite(join(folder, "Told.wforge"), {
    name: "Told",
    language: "en-GB",
    homeTitle: "Fresh bread",
    notFoundTitle: "Not found",
    build: () => undefined,
  });

  expect(read("Plain.wforge")).toEqual({
    name: "Site",
    language: "en",
    titles: ["Home", "Page not found"],
  });
  expect(read("Told.wforge")).toEqual({
    name: "Told",
    language: "en-GB",
    titles: ["Fresh bread", "Not found"],
  });
});

test("a launched app's window renders while it isn't on screen, so what waits on a frame comes (#2421)", async ({
  app,
  page,
}) => {
  // Both side columns open in a wide window: the window folds the left as it's made narrow,
  // on the resize a rendered frame fires (#1742).
  const { left, right, leftStrip } = editor(page);
  await sizeWindow(app, page, { width: 1440, height: 600 });
  if (!(await left.isVisible()))
    await chooseFromMenu(app, page, "View", "Show or Hide Left Panels");
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();

  // Hidden, as another window covering it on a shared machine would leave it, then made narrow.
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window?.hide();
    window?.setContentSize(960, 600);
  });
  try {
    await expect(leftStrip, "the left column, folded while the window is hidden").toBeVisible();
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.show());
  }
});
