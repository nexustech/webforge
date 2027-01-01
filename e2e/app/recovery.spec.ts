import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pageDocumentId, type SiteDoc } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { type RendererWindow, readSite, stubFileDialogs } from "./sites.js";
import { answerSystemBox } from "./system-box.js";
import { expect, test as fixture, writeSite } from "./test.js";

// Rolling backups and damaged-file recovery (F-SITE-6, ADR 0003 §4): a site torn by a sync client
// opens as "corrupt", and Webforge offers its backups instead of failing.

/** The folder holding the site and the app's user data, which the tests read. */
let dir: string;
let userData: string;
let sitePath: string;

/** The site written before the launch, as `writeSite` saved it (test.ts). */
let site: SiteDoc;

/** The backups Webforge has taken, across all sites. */
function backupFiles(): string[] {
  const root = join(userData, "backups");
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) =>
    name.endsWith(".wforge"),
  );
}

/** Damages the file as a torn sync copy would: the second half is gone. */
function tear(path: string): void {
  const bytes = readFileSync(path);
  writeFileSync(path, bytes.subarray(0, Math.floor(bytes.length / 2)));
}

/**
 * Leaves the site's file whole, with a home page that isn't one, which this version refuses.
 */
function spoilHome(path: string, { homePageId }: SiteDoc): void {
  const store = ProjectStore.open(path);
  try {
    store.commit([{ type: "put", id: pageDocumentId(homePageId), kind: "page", content: {} }]);
  } finally {
    store.close();
  }
}

/**
 * The fixture (test.ts), each test's app given Rosa's Bakery and its user data in the test's
 * folder, made before the launch and removed with it once the app has closed. With `start` "site",
 * the app opens Rosa's Bakery; with "torn", the site is torn first and the app opens a new one.
 */
const test = fixture.extend<{ readonly start: "site" | "torn" }>({
  start: ["site", { option: true }],
  launch: async ({ launch, start, folder }, use) => {
    dir = folder;
    userData = join(folder, "user-data");
    sitePath = join(folder, "Rosa's Bakery.wforge");
    writeSite(sitePath, {
      name: "Rosa's Bakery",
      build: (made) => {
        site = made;
      },
    });
    if (start === "torn") tear(sitePath);
    const args = [...(launch.args ?? []), ...(start === "torn" ? [] : [sitePath])];
    await use({ ...launch, userDataDir: userData, args });
  },
});

test.describe("a site this version can't read (#3164)", () => {
  /** Its contents refused, with a newer backup refused as well, as an earlier version took. */
  const refuse = () => {
    spoilHome(sitePath, site);
    const [good] = backupFiles();
    if (good === undefined) throw new Error("The opening took no backup");
    const newer = join(dirname(join(userData, "backups", good)), "20991231-235959-000.wforge");
    copyFileSync(sitePath, newer);
    return { good: join(userData, "backups", good), newer };
  };

  test("offers the newest backup it can read from the start screen, and opens it", async ({
    app: first,
    relaunch,
  }) => {
    await first.firstWindow();
    await expect.poll(backupFiles).toHaveLength(1);
    await first.close();
    refuse();
    const refused = readFileSync(sitePath);

    const { app, page } = await relaunch({ args: [], site: false });
    await stubFileDialogs(app, sitePath);
    const box = await answerSystemBox(app, "Restore This Backup");
    await page.getByRole("button", { name: "Open a Site…" }).click();

    await waitForCanvas(page);
    expect(await readSite(page)).toEqual({ status: "ok", site });
    const asked = await box.asked();
    expect(asked.map(({ message }) => message)).toEqual([
      "This version of Webforge can't open this site",
    ]);
    // The good one's date, never the newer one's.
    expect(asked[0]?.detail).not.toContain("2099");
    const [aside, ...others] = readdirSync(dir).filter((name) =>
      name.includes("(before restoring "),
    );
    expect(others).toEqual([]);
    expect(readFileSync(join(dir, aside ?? "")).equals(refused)).toBe(true);
  });

  test("says so when it has no backup it can open, keeping the site that's open and its backups", async ({
    app: first,
    relaunch,
  }) => {
    await first.firstWindow();
    await expect.poll(backupFiles).toHaveLength(1);
    await first.close();
    const { good } = refuse();
    copyFileSync(sitePath, good);

    const { app, page } = await relaunch({ args: [] });
    const box = await answerSystemBox(app, "Close");
    const before = backupFiles().filter((name) => name.includes("2099"));
    // Handed over by the system, as a double-click on it is: its box says it.
    await app.evaluate(({ app: electron }, path) => {
      electron.emit("second-instance", {}, ["webforge", path], "");
    }, sitePath);

    await expect.poll(() => box.asked()).toHaveLength(1);
    expect((await box.asked())[0]?.message).toContain(
      "This version of Webforge can't open this site, and found no backup of it that it can open.",
    );
    const open = await page.evaluate(() =>
      (window as unknown as RendererWindow).webforge.project.getCurrent(),
    );
    expect(open).not.toBeNull();
    expect(open?.fileName).not.toBe("Rosa's Bakery.wforge");
    expect(backupFiles().filter((name) => name.includes("2099"))).toEqual(before);
  });
});

test.describe("backups and recovery", () => {
  test.describe(() => {
    test.use({ start: "site" });

    test("restores a damaged site from the backup taken when it was opened", async ({
      app: first,
      relaunch,
    }) => {
      // Opening the site takes a backup.
      await first.firstWindow();
      await expect.poll(backupFiles).toHaveLength(1);
      await first.close();

      tear(sitePath);

      // Started again on the same user data, with a new site rather than the torn one.
      const { app, page } = await relaunch({ args: [] });
      await stubFileDialogs(app, sitePath);
      // "Restore latest backup", the first button of the recovery message box.
      await app.evaluate(({ dialog }) => {
        const asked: unknown[] = [];
        Object.assign(globalThis, { recoveryAsked: asked });
        Object.assign(dialog, {
          showMessageBox: async (...args: unknown[]) => {
            asked.push(args.at(-1));
            return { response: 0, checkboxChecked: false };
          },
        });
      });

      const result = await page.evaluate(async () => {
        const { project } = (window as unknown as RendererWindow).webforge;
        const opened = await project.open();
        return { opened, read: await project.readSite() };
      });

      expect(result.opened).toMatchObject({ status: "opened", project: { name: "Rosa's Bakery" } });
      expect(result.read).toEqual({ status: "ok", site });
      const asked = await app.evaluate(
        () => (globalThis as unknown as { recoveryAsked: { title: string }[] }).recoveryAsked,
      );
      expect(asked.map((options) => options.title)).toEqual(["Site File Damaged"]);
      // The damaged file is kept next to the restored one.
      expect(readdirSync(dir).filter((name) => name.includes("(damaged "))).toHaveLength(1);
    });
  });

  test.describe(() => {
    test.use({ start: "torn" });

    test("reports a damaged site without backups and opens nothing", async ({ app }) => {
      const page = await app.firstWindow();
      await stubFileDialogs(app, sitePath);
      // Counts the system's message boxes: none, as the editor's notice says it all (#1733).
      await app.evaluate(({ dialog }) => {
        const boxes = { shown: 0 };
        Object.assign(globalThis, { boxes });
        Object.assign(dialog, {
          showMessageBox: async () => {
            boxes.shown += 1;
            return { response: 0, checkboxChecked: false };
          },
        });
      });

      // The editor's Open Site…: the test's window has a site open.
      await chooseFromMenu(app, page, "File", "Open Site…");

      // One message, in a notice, with what to do next.
      await expect(
        page.getByText(
          "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
        ),
      ).toBeVisible();
      expect(
        await app.evaluate(
          () => (globalThis as unknown as { boxes: { shown: number } }).boxes.shown,
        ),
      ).toBe(0);
      expect(readdirSync(dir).filter((name) => name.includes("(damaged "))).toHaveLength(0);
    });
  });
});
