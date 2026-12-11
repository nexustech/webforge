import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { createSite, type PageId } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { startSftpServer } from "@webforge/test-utils/sftp";
import { UNTIL_SAVED } from "./budget.js";
import { editor } from "./editor.js";
import { expectGone } from "./gone.js";
import { needsKeychain, removeWhenFree } from "./launch.js";
import { expect, test as fixture } from "./test.js";

// A made-up password: the test never touches a real credential.
const PASSWORD = "test-only-sftp-password";

type SftpServer = Awaited<ReturnType<typeof startSftpServer>>;

/** The site the app opens: new and empty, or with its web address, and an About page too. */
type Opens = "empty" | "addressed" | "with About";

let sitePath: string;
/** The SFTP test server, in a test that has one (`host`). */
let server: SftpServer;

/** Writes Rosa's Bakery at `path`, as `opens` says. */
function writeSite(path: string, opens: Opens): void {
  if (opens === "empty") {
    ProjectStore.create(path, { name: "Rosa's Bakery" }).close();
    return;
  }
  const created = ProjectStore.create(path, { name: "Rosa's Bakery" });
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  site.settings.address.url = "https://www.rosas-bakery.example";
  if (opens === "with About") {
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const about = "page-about" as PageId;
    site.pages[about] = { ...structuredClone(home), id: about, slug: "about", title: "About" };
    site.pageOrder.splice(1, 0, about);
  }
  created.saveSite(site);
  created.close();
}

/**
 * The fixture (test.ts), each test given a folder of its own holding Rosa's Bakery, which the app
 * opens as `opens` says, and with `host`, the SFTP test server; removed and stopped after the app
 * has closed. A test with the server keeps its password in the OS keychain, so a system without one
 * skips it before anything starts.
 */
const test = fixture.extend<{ readonly opens: Opens; readonly host: boolean }>({
  opens: ["empty", { option: true }],
  host: [false, { option: true }],
  launch: async ({ launch, opens, host }, use) => {
    if (host) needsKeychain("the OS keychain is Windows' and macOS's (ADR 0006 §5)");
    const dir = mkdtempSync(join(tmpdir(), "webforge-publish-"));
    let started: SftpServer | undefined;
    try {
      if (host) {
        started = await startSftpServer({ user: "baker", password: PASSWORD });
        server = started;
      }
      sitePath = join(dir, "Rosa's Bakery.wforge");
      writeSite(sitePath, opens);
      await use({ ...launch, args: [...(launch.args ?? []), sitePath] });
    } finally {
      await started?.stop();
      void removeWhenFree(dir);
    }
  },
});

/**
 * Adds the SFTP test server as destination "Test host", from the Publish dialog showing on `page`,
 * trusting its key and saving its password.
 */
async function addTestHost(page: Page, sftp: SftpServer) {
  const publish = page.getByRole("dialog", { name: "Publish" });
  // The site's first: where it's hosted, a web host already chosen, then Next (#1014, #1750).
  await publish.getByRole("button", { name: "Next", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Publish to your web host" });
  await form.getByLabel("Host", { exact: true }).fill("127.0.0.1");
  await form.getByLabel("User name", { exact: true }).fill("baker");
  await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
  // The rest is folded (#1172).
  await form.getByRole("button", { name: "More Options" }).click();
  await form.getByLabel("Connection", { exact: true }).selectOption("sftp");
  await form.getByLabel("Port (optional)", { exact: true }).fill(String(sftp.port));
  await form.getByLabel("Folder", { exact: true }).fill("/site");
  await form.getByLabel("Name (optional)", { exact: true }).fill("Test host");
  // No web address, though the form starts with Site Settings' (#1014): the live check then
  // reaches no other website.
  await form.getByLabel("Web address (optional)", { exact: true }).fill("");
  await form.getByRole("button", { name: "Test Connection" }).click();
  await form.getByRole("button", { name: "Trust This Host" }).click();
  await expect(form.getByText(/Connected/)).toBeVisible();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
}

/** The Publish dialog, opened on `page`, showing the site's destinations. */
async function openPublish(page: Page): Promise<Page> {
  await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Publish" })).toBeVisible();
  return page;
}

test.describe(() => {
  // A site with its web address.
  test.use({ opens: "addressed" });

  test("starts the host form at the site's web address, and tests only a filled-in form (#1014)", async ({
    page,
  }) => {
    await openPublish(page);
    await page
      .getByRole("dialog", { name: "Publish" })
      .getByRole("button", { name: "Next", exact: true })
      .click();
    const form = page.getByRole("dialog", { name: "Publish to your web host" });
    // The address from Site Settings, not asked for again: folded under More Options (#1172).
    await expect(form.getByLabel("Web address (optional)", { exact: true })).toHaveCount(0);
    await form.getByRole("button", { name: "More Options" }).click();
    await expect(form.getByLabel("Web address (optional)", { exact: true })).toHaveValue(
      "https://www.rosas-bakery.example",
    );

    // Test Connection on a form with no host marks what's missing, starts at it, and connects to
    // nothing.
    await form.getByRole("button", { name: "Test Connection" }).click();
    const host = form.getByLabel("Host", { exact: true });
    await expect(host).toHaveAttribute("aria-invalid", "true");
    await expect(host).toBeFocused();
    await expect(
      form.getByText("Enter your host's address, such as ftp.example.com."),
    ).toBeVisible();
    await expect(form.getByText("Enter the user name your host gave you.")).toBeVisible();
    await expect(form.getByText("Connecting…")).toHaveCount(0);
    await expect(
      form.getByText(
        "The connection didn't work. Check the host, user name and password, then try again.",
      ),
    ).toHaveCount(0);
  });
});

test("keeps the host form's Test Connection, Back and Save in view in the smallest window (#1172)", async ({
  app,
  page,
}) => {
  await openPublish(page);
  // The app's smallest window (MIN_WINDOW_SIZE).
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window?.unmaximize();
    window?.setBounds({ x: 40, y: 40, width: 960, height: 600 });
  });
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBeLessThanOrEqual(600);
  await page
    .getByRole("dialog", { name: "Publish" })
    .getByRole("button", { name: "Next", exact: true })
    .click();
  const form = page.getByRole("dialog", { name: "Publish to your web host" });
  const buttons = ["Test Connection", "Back", "Save"].map((name) =>
    form.getByRole("button", { name, exact: true }),
  );
  for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 });

  // More Options open: the fields scroll, and Back and Save stay where they are.
  await form.getByRole("button", { name: "More Options" }).click();
  await expect(form.getByLabel("Folder", { exact: true })).toBeVisible();
  for (const button of buttons.slice(1)) await expect(button).toBeInViewport({ ratio: 1 });
});

test.describe(() => {
  // A new, empty site, and the SFTP test server.
  test.use({ host: true });

  test("adds an SFTP destination and keeps its password in the keychain, never the site file (4.4a)", async ({
    app,
    page,
    relaunch,
  }) => {
    await openPublish(page);
    const publish = page.getByRole("dialog", { name: "Publish" });
    // None yet: where it's hosted, as cards, a web host chosen, the protocol left to the form (#1014, #1750).
    await expect(
      publish.getByRole("group", { name: "Where is your website hosted?" }),
    ).toBeVisible();
    await expect(
      publish.getByRole("radio", { name: "I don't have a host yet", exact: true }),
    ).toBeVisible();
    await expect(publish.getByRole("button", { name: "Add Destination" })).toHaveCount(0);
    await publish.getByRole("button", { name: "Next", exact: true }).click();

    const form = page.getByRole("dialog", { name: "Publish to your web host" });
    await form.getByLabel("Host", { exact: true }).fill("127.0.0.1");
    await form.getByLabel("User name", { exact: true }).fill("baker");
    await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await form.getByRole("button", { name: "More Options" }).click();
    await form.getByLabel("Connection", { exact: true }).selectOption("sftp");
    await form.getByLabel("Port (optional)", { exact: true }).fill(String(server.port));
    await form.getByLabel("Folder", { exact: true }).fill("/site");
    await form.getByLabel("Name (optional)", { exact: true }).fill("Test host");
    await form
      .getByLabel("Web address (optional)", { exact: true })
      .fill("https://www.rosas-bakery.example");
    // The host's key is trusted the first time, then the sign-in tested.
    await form.getByRole("button", { name: "Test Connection" }).click();
    await form.getByRole("button", { name: "Trust This Host" }).click();
    await expect(form.getByText(/Connected/)).toBeVisible();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();

    // Listed, and tested from the list with the password main keeps.
    await expect(publish.getByText("127.0.0.1 · /site")).toBeVisible();
    await publish.getByRole("button", { name: "Test the connection to “Test host”" }).click();
    await expect(publish.getByText(/Connected/)).toBeVisible();
    // Closed before the file is read; the relaunch's own close waits for this one.
    await app.close();

    // Neither the password nor the host's key is in the site's file; its web address is filled in.
    const file = readFileSync(sitePath);
    expect(file.includes(PASSWORD)).toBe(false);
    expect(file.includes("SHA256:")).toBe(false);
    const store = ProjectStore.open(sitePath, { readOnly: true });
    try {
      expect(store.readMeta("publishDestinations")).toEqual([
        expect.objectContaining({ name: "Test host", kind: "file-transfer" }),
      ]);
      expect(store.readSite().settings.address.url).toBe("https://www.rosas-bakery.example");
    } finally {
      store.close();
    }

    // The next run, on the same user data, reads the password back from the keychain (DPAPI,
    // Keychain).
    const again = await openPublish((await relaunch()).page);
    const reopened = again.getByRole("dialog", { name: "Publish" });
    await reopened.getByRole("button", { name: "Test the connection to “Test host”" }).click();
    await expect(reopened.getByText(/Connected/)).toBeVisible();
  });
});

test.describe(() => {
  // A site Site Check lets publish: nothing to fill in, and its web address. The destination has
  // none, so the live check reaches no other website. And the SFTP test server.
  test.use({ opens: "addressed", host: true });

  test("publishes the site to an SFTP host, then keeps the version it went live with (4.5)", async ({
    app,
    page,
  }) => {
    await openPublish(page);
    const publish = page.getByRole("dialog", { name: "Publish" });
    await addTestHost(page, server);

    await publish.getByRole("button", { name: "Publish to “Test host”" }).click();
    const live = page.getByRole("dialog", { name: "Your site is live" });
    await expect(live).toBeVisible({ timeout: 60_000 });
    await expect(live.getByText(/Edit the destination to add its web address/)).toBeVisible();
    await expect(live.getByText(/^Sent: \d+ · Unchanged: 0 · Removed: 0$/)).toBeVisible();
    await expect(live.getByText(/Version History/)).toHaveCount(0);
    // On the host: the built site, with the record that names it as this site's.
    expect(existsSync(join(server.site, "index.html"))).toBe(true);
    expect(readFileSync(join(server.site, "index.html"), "utf8")).toContain("<html");
    await live.getByRole("button", { name: "Done" }).click();

    // Published again, nothing has changed: nothing is sent.
    await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Publish" })
      .getByRole("button", { name: "Publish to “Test host”" })
      .click();
    await expect(live.getByText(/^Sent: 0 · Unchanged: \d+ · Removed: 0$/)).toBeVisible({
      timeout: 60_000,
    });
    // Closed before the file is read; the fixture's close after the test waits for this one.
    await app.close();

    // Each publish kept the version it went live with, recording where it went.
    const store = ProjectStore.open(sitePath, { readOnly: true });
    try {
      const versions = store.listVersions().filter(({ reason }) => reason === "on-publish");
      expect(versions.length).toBeGreaterThanOrEqual(1);
      expect(versions[0]).toMatchObject({
        publishedTo: expect.objectContaining({ check: "unchecked" }),
      });
      // And when it last went live, for the year Site Check says it shows (F-CM-8).
      expect(store.readMeta("lastPublishedAt")).toBe(versions[0]?.publishedTo?.publishedAt);
    } finally {
      store.close();
    }
  });
});

test.describe(() => {
  // A site with an About page, which the person deletes after saving a version with it, and the
  // SFTP test server.
  test.use({ opens: "with About", host: true });

  test("republishes an earlier version, the site as it is left be, and says where it went (4.6b)", async ({
    app,
    page,
  }) => {
    await openPublish(page);
    await addTestHost(page, server);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Publish" })).toBeHidden();

    await page.keyboard.press("ControlOrMeta+Alt+s");
    const naming = page.getByRole("dialog", { name: "Save Version" });
    await naming.getByLabel("Version name").fill("With About");
    await naming.getByRole("button", { name: "Save Version" }).click();
    // Once Windows CI kept it in the page past 5 s (#1463): this says what kept it, if it does again.
    await expectGone(naming, "The Save Version dialog");
    await editor(page).right.getByRole("tab", { name: "Site" }).click();
    const pages = page.getByRole("list", { name: "Pages" });
    await pages.getByRole("button", { name: "Actions for “About”" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("button", { name: "Delete Page" }).click();
    // Closed first: while it's open, the window behind it is hidden from the accessibility tree, so
    // About's button would count as gone whether or not it is (#2216).
    await expectGone(confirm, "The confirmation “Delete Page “About”?”");
    await expect(pages.getByRole("button", { name: /^About/ })).toHaveCount(0, UNTIL_SAVED);

    // The site as it is, without About, goes live first.
    const live = page.getByRole("dialog", { name: "Your site is live" });
    await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Publish" })
      .getByRole("button", { name: "Publish to “Test host”" })
      .click();
    await expect(live).toBeVisible({ timeout: 60_000 });
    await live.getByRole("button", { name: "Done" }).click();
    expect(existsSync(join(server.site, "index.html"))).toBe(true);
    expect(existsSync(join(server.site, "about.html"))).toBe(false);

    // Then the version with About, from Version History.
    await editor(page).left.getByRole("tab", { name: "Version History" }).click();
    const versions = page.getByRole("list", { name: "Versions" });
    await versions.getByRole("button", { name: "More for “With About”" }).click();
    await page.getByRole("menuitem", { name: "Republish…" }).click();
    await page
      .getByRole("dialog", { name: "Republish “With About”" })
      .getByRole("button", { name: "Republish to “Test host”" })
      .click();
    await expect(live).toBeVisible({ timeout: 60_000 });
    await live.getByRole("button", { name: "Done" }).click();

    // On the host: the version's About page. In the editor: still none.
    expect(readFileSync(join(server.site, "about.html"), "utf8")).toContain("About");
    await expect(pages.getByRole("button", { name: /^About/ })).toHaveCount(0);
    // The version says where it went; republishing saved no version of its own.
    const withAbout = versions.getByRole("listitem").filter({ hasText: "With About" });
    await expect(withAbout).toContainText("Published to “Test host”");
    // Closed before the file is read; the fixture's close after the test waits for this one.
    await app.close();

    const store = ProjectStore.open(sitePath, { readOnly: true });
    try {
      const listed = store.listVersions();
      expect(listed.filter(({ reason }) => reason === "on-publish")).toHaveLength(1);
      const republished = listed.find(({ name }) => name === "With About");
      expect(republished?.publishedTo).toMatchObject({ check: "unchecked" });
      expect(store.readMeta("lastPublishedAt")).toBe(republished?.publishedTo?.publishedAt);
    } finally {
      store.close();
    }
  });
});
