import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { insertPage, newId } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { startFtpServer } from "../../packages/publish/src/ftp-server.test-helper.js";
import { timeForRun, UNTIL_SAVED } from "./budget.js";
import { editor } from "./editor.js";
import { launchSecondInstance, needsKeychain, userDataOf, type WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { type MockNetlify, netlifyTest, publishable } from "./netlify-mock.js";
import { failSaves, saveStatus } from "./save-status.js";
import { sessionEnder } from "./session-end.js";
import { closeSite, closeWindow, type RendererWindow } from "./sites.js";
import { answerSystemBox, leaveSystemBoxUp } from "./system-box.js";
import { expect } from "./test.js";

// Closing while the site is being published (#3178, #3233): the system's box asks first, and what
// became of a publish nobody heard the end of is said when the site is opened again. Netlify is the
// mock on this computer, holding a deploy it has every file of; the web host is the FTP test server,
// holding a publish between two of its pages.

// A made-up password: the test never touches a real credential.
const PASSWORD = "test-only-ftp-password";
const WAITS = ["Wait", "Close Anyway"];

// A sign-in is kept in the OS keychain, so a system without one skips the file before anything
// starts.
needsKeychain("the sign-in is kept in the OS keychain, Windows' and macOS's (ADR 0006 §5)");

type FtpServer = Awaited<ReturnType<typeof startFtpServer>>;

/** The app on Rosa's Bakery, its home and two pages more, with the mock and a web host. */
const test = netlifyTest.extend<{ readonly host: FtpServer }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
  host: async ({}, use) => {
    const server = await startFtpServer({ user: "baker", password: PASSWORD });
    try {
      await use(server);
    } finally {
      await server.stop();
    }
  },
});
test.use({
  siteFile: {
    name: "Rosa's Bakery",
    build: (site) => {
      site.settings.address.url = "https://www.rosas-bakery.example";
      insertPage(site, newId("page"), "About");
      insertPage(site, newId("page"), "Visit");
    },
  },
});

const notices = (page: Page) => page.locator("[data-sonner-toast]");

/** Presses Publish, then the button named `name` in its dialog. */
async function publishTo(page: Page, name: string): Promise<void> {
  await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish", exact: true });
  await dialog.getByRole("button", { name: `Publish to “${name}”` }).click();
}

/** Waits for *Your site is live*, and closes it. */
async function expectLive(page: Page): Promise<void> {
  const live = page.getByRole("dialog", { name: /^Your site is live$/i });
  await expect(live).toBeVisible({ timeout: timeForRun(60_000) });
  await live.getByRole("button", { name: "Done" }).click();
}

/** Saves the mock's site as destination "Netlify", and publishes until Netlify has every file. */
async function publishHeld(page: Page, netlify: MockNetlify): Promise<void> {
  const siteId = await netlify.addSite("rosas-bakery");
  await publishable(page);
  await page.evaluate(
    async ({ token, siteId }) => {
      type Calls = {
        signInWithToken(token: string): Promise<{ handle?: string }>;
        saveDestination(session: string, draft: object, signIn: object): Promise<unknown>;
      };
      const { webforge } = window as unknown as RendererWindow & {
        webforge: { netlify: Calls };
      };
      const sessionId = (await webforge.project.getCurrent())?.sessionId ?? "";
      const { handle } = await webforge.netlify.signInWithToken(token);
      const site = { id: siteId, name: "rosas-bakery" };
      await webforge.netlify.saveDestination(sessionId, { name: "Netlify", site }, { handle });
    },
    { token: netlify.token, siteId },
  );
  netlify.holdDeploy("too-late");
  await publishTo(page, "Netlify");
  // Asked how it's going: every file is there.
  await expect
    .poll(
      () =>
        netlify.requests.filter(({ method, path }) => method === "GET" && /\/deploys\//.test(path))
          .length,
      { timeout: timeForRun(60_000) },
    )
    .toBeGreaterThan(0);
}

/** Adds the FTP test server as destination "Test host". */
async function addHost(page: Page, host: FtpServer): Promise<void> {
  await publishable(page);
  await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish", exact: true });
  await publish.getByRole("button", { name: "Next", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Publish to your web host" });
  await form.getByLabel("Host", { exact: true }).fill("127.0.0.1");
  await form.getByLabel("User name", { exact: true }).fill("baker");
  await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await form.getByRole("button", { name: "More Options" }).click();
  await form.getByLabel("Connection", { exact: true }).selectOption("ftp");
  await page.getByRole("button", { name: "Use Plain FTP Anyway" }).click();
  await form.getByLabel("Port (optional)", { exact: true }).fill(String(host.port));
  await form.getByLabel("Folder", { exact: true }).fill("/site");
  await form.getByLabel("Name (optional)", { exact: true }).fill("Test host");
  await form.getByLabel("Web address (optional)", { exact: true }).fill("");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(publish).toHaveCount(0);
}

/** Publishes to the test host until its About page is there, and nothing after it. */
async function publishPartWay(page: Page, host: FtpServer): Promise<void> {
  const landed = Promise.withResolvers<void>();
  host.hold((command) => {
    if (command === "RNTO" || !existsSync(join(host.site, "about.html"))) return undefined;
    landed.resolve();
    return new Promise(() => undefined);
  });
  await publishTo(page, "Test host");
  await landed.promise;
}

/** Lets the host answer again, its held publish gone. */
function hostAnswers(host: FtpServer): void {
  host.drop();
  host.hold();
}

const currentFile = (page: Page) =>
  page.evaluate(
    async () =>
      (await (window as unknown as RendererWindow).webforge.project.getCurrent())?.fileName,
  );

const askToClose = (app: WebforgeApp) =>
  app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });

test("quitting as Netlify finishes asks; the site says it went live when it's next opened, once (#3178)", async ({
  app,
  page,
  netlify,
  relaunch,
}) => {
  await publishHeld(page, netlify);
  const { asked } = await answerSystemBox(app, "Wait");
  await app.evaluate(({ app }) => app.quit());
  await expect.poll(async () => (await asked()).length).toBe(1);
  expect((await asked())[0]).toEqual({
    message: "Your site is still being published to Netlify. Close anyway?",
    detail:
      "Netlify may put it live after “Rosa's Bakery” closes. Webforge checks the next time you open it, and says what happened.",
    buttons: WAITS,
  });
  expect(await currentFile(page)).toBeDefined();

  await answerSystemBox(app, "Close Anyway");
  await closeWindow(app);
  netlify.finishDeploys();
  const again = (await relaunch()).page;
  await expect(notices(again)).toContainText("“Netlify” went live with what you sent on", {
    timeout: timeForRun(20_000),
  });
  await again.getByRole("tab", { name: "Version History" }).first().click();
  await expect(again.getByText(/^Published to “Netlify”/).first()).toBeVisible();

  const third = (await relaunch()).page;
  await publishable(third);
  await third.getByRole("tab", { name: "Version History" }).first().click();
  await expect(third.getByText(/^Published to “Netlify”/).first()).toBeVisible();
  await expect(notices(third)).toHaveCount(0);
});

test("the question goes as Netlify finishes, leaving the window to say the site is live (#3178)", async ({
  app,
  page,
  netlify,
}) => {
  await publishHeld(page, netlify);
  const box = await leaveSystemBoxUp(app);
  await askToClose(app);
  await expect.poll(box.up).toBe(true);
  netlify.finishDeploys();
  await expect.poll(box.up, { timeout: timeForRun(30_000) }).toBe(false);
  await expectLive(page);
});

test("closing part-way through a publish to a web host asks, and is said until it's published again (#3233)", async ({
  app,
  page,
  host,
  relaunch,
}) => {
  await addHost(page, host);
  await publishPartWay(page, host);
  const { asked } = await answerSystemBox(app, "Wait");
  await chooseFromMenu(app, page, "File", "Close Site");
  await expect.poll(async () => (await asked()).length).toBe(1);
  expect((await asked())[0]).toEqual({
    message: "Your site is still being published. Close anyway?",
    detail: "If you close now, your website may be left unfinished until you publish again.",
    buttons: WAITS,
  });
  expect(await currentFile(page)).toBeDefined();

  await answerSystemBox(app, "Close Anyway");
  await closeSite(app, page);
  hostAnswers(host);
  expect(existsSync(join(host.site, "visit.html"))).toBe(false);

  const said = "was cut off, so that website may be unfinished. Publish again to finish.";
  const again = (await relaunch()).page;
  await expect(notices(again)).toContainText(said, { timeout: timeForRun(20_000) });
  await publishTo(again, "Test host");
  await expectLive(again);
  await expect(notices(again)).toHaveCount(0);
  expect(existsSync(join(host.site, "visit.html"))).toBe(true);

  const third = (await relaunch()).page;
  await publishable(third);
  await third.getByRole("tab", { name: "Version History" }).first().click();
  await expect(third.getByText(/^Published to “Test host”/).first()).toBeVisible();
  await expect(notices(third)).toHaveCount(0);
});

test("a publish the app was ended during is said too, and both reasons are asked in one box (#3178, #3233)", async ({
  app,
  page,
  host,
  folder,
  relaunch,
}) => {
  await addHost(page, host);
  await expect(saveStatus(page)).toHaveText("Saved", UNTIL_SAVED);
  await publishPartWay(page, host);
  await failSaves(app);
  const { asked } = await answerSystemBox(app, "Keep Working");
  await editor(page).addFromPanel("Sections", "Hero");
  await expect(saveStatus(page)).toHaveAttribute("data-status", "error", UNTIL_SAVED);

  const florist = join(folder, "Florist.wforge");
  ProjectStore.create(florist, { name: "Florist" }).close();
  await launchSecondInstance({ args: [florist], userDataDir: await userDataOf(app) });
  await expect.poll(async () => (await asked()).length).toBe(1);
  expect((await asked())[0]).toMatchObject({
    message:
      "Your latest changes aren't saved, and your site is still being published. Close anyway?",
    buttons: ["Keep Working", "Close Without Saving"],
  });
  expect(await currentFile(page)).not.toBe("Florist.wforge");

  // Ended outright, as Task Manager does: nothing is asked or tidied up.
  const ended = app.untilClosed();
  // Its main process: on Windows, not always the one Playwright started.
  process.kill(await app.evaluate(() => process.pid), "SIGKILL");
  await ended;
  hostAnswers(host);
  const again = (await relaunch()).page;
  await expect(notices(again)).toContainText("was cut off", { timeout: timeForRun(20_000) });
});

test.describe(() => {
  test.skip(process.platform !== "win32", "Windows' end of a session; macOS and Linux quit");

  test("Windows shutting down isn't held up by a publish (#3178)", async ({
    app,
    page,
    netlify,
  }) => {
    await publishHeld(page, netlify);
    // Asked, it would stay.
    await answerSystemBox(app, "Wait");
    const ender = await sessionEnder(app);
    const closed = app.untilClosed();
    try {
      await ender.send();
    } finally {
      ender.dispose();
    }
    await closed;
  });
});
