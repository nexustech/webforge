import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { changedDocuments, createSite, type SiteDoc } from "@webforge/model";
import { FORMAT_VERSION } from "@webforge/storage";
import { desktopDir, desktopVersion } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { expectNoRendererErrors, letThroughOnce, watchRendererErrors } from "./renderer-errors.js";
import { type RendererWindow, stubFileDialogs } from "./sites.js";
import { expect, test as fixture } from "./test.js";

// Smoke test of the desktop shell: it starts, shows its window, loads its renderer from its own
// scheme, ships without test hooks, and creates, opens and saves sites through the main process.
// It also covers the process entry points that unit coverage excludes (main, preload, renderer).
// The renderer's lock-down (sandbox, no Node, CSP, pop-ups, navigation) is security.spec.ts'.

/**
 * The app specs' fixture (test.ts), each test's app watched for errors in its renderer: a test
 * whose renderer reported any (an uncaught exception, a console error) fails at its end (#2375).
 * An app a test starts again with `relaunch()` is watched too, from once its canvas has loaded.
 */
const test = fixture.extend<{ readonly rendererErrors: string[] }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
  rendererErrors: async ({}, use) => {
    await use([]);
  },
  app: async ({ app, rendererErrors }, use) => {
    watchRendererErrors(await app.firstWindow(), rendererErrors);
    await use(app);
    expectNoRendererErrors(rendererErrors);
  },
  relaunch: async ({ relaunch, rendererErrors }, use) => {
    await use(async (options) => {
      const relaunched = await relaunch(options);
      watchRendererErrors(relaunched.page, rendererErrors);
      return relaunched;
    });
  },
});

test.describe("desktop shell", () => {
  test("opens a window showing Webforge and the version from the main process", async ({
    app,
    page,
  }) => {
    // With a site open, the window's title names it (#1016): app.windowTitle, "{site} - {appName}",
    // set as the editor mounts with it. The launcher's new site is always "My site".
    await expect(page).toHaveTitle("My site - Webforge");
    await expect(page.getByRole("heading", { level: 1, name: "Webforge" })).toBeAttached();
    // The version travels main → IPC → preload → renderer, so this proves the whole round trip.
    await chooseFromMenu(app, page, "Help", "About Webforge");
    await expect(page.getByRole("dialog").getByText(`Version ${desktopVersion}`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("draws its own title bar under the native window controls (1.2)", async ({ page }) => {
    await expect(page.getByRole("banner")).toBeVisible();
    test.skip(
      process.platform === "linux",
      "Window Controls Overlay is checked on Windows and macOS",
    );
    // titleBarOverlay gives the page the area the controls leave free (env(titlebar-area-*)).
    const visible = await page.evaluate(
      () =>
        (navigator as { windowControlsOverlay?: { visible: boolean } }).windowControlsOverlay
          ?.visible,
    );
    expect(visible).toBe(true);
  });

  test.describe(() => {
    // Skipped before its app launches, elsewhere.
    test.skip(process.platform !== "win32", "Windows draws its controls at the overlay's height");

    test("is exactly as tall as the native window controls (#484)", async ({ page }) => {
      const heights = await page.evaluate(() => ({
        bar: document.querySelector("header")?.getBoundingClientRect().height,
        controls: (
          navigator as { windowControlsOverlay?: { getTitlebarAreaRect(): DOMRect } }
        ).windowControlsOverlay?.getTitlebarAreaRect().height,
      }));
      expect(heights.controls).toBe(40);
      expect(heights.bar).toBe(heights.controls);
    });
  });

  test("loads the production renderer from the app's own scheme, never file:// (#652, S5)", async ({
    page,
    rendererErrors,
  }) => {
    // With the person's theme, for the start-up screen (#887).
    expect(page.url()).toBe("webforge-app://editor/index.html?theme=dark");
    // A file that is there, which a file:// page could have read.
    const file = pathToFileURL(join(desktopDir, "package.json")).href;
    const read = await page.evaluate(async (url) => {
      try {
        return `read: ${(await fetch(url)).status}`;
      } catch {
        return "refused";
      }
    }, file);
    expect(read).toBe("refused");
    // The refusal is the errors this test lets through, each once: the page's Content Security
    // Policy's (`connect-src 'self'`, for that file), and the fetch's own.
    await letThroughOnce(
      rendererErrors,
      `Connecting to '${file}' violates the following Content Security Policy directive: "connect-src 'self'".`,
    );
    await letThroughOnce(
      rendererErrors,
      `Fetch API cannot load ${file}. Refused to connect because it violates the document's Content Security Policy.`,
    );
  });

  test("ships without the performance-test hooks", async ({ page }) => {
    // Only `electron-vite build --mode perf` includes them (e2e/perf, ADR 0007).
    const perfHooks = await page.evaluate(
      () => typeof (globalThis as { __webforgePerf?: unknown }).__webforgePerf,
    );
    const rendererFiles = readdirSync(join(desktopDir, "out/renderer/assets"))
      .filter((file) => file.endsWith(".js"))
      .map((file) => readFileSync(join(desktopDir, "out/renderer/assets", file), "utf8"));

    expect(perfHooks).toBe("undefined");
    expect(rendererFiles.filter((code) => code.includes("__webforgePerf"))).toEqual([]);
  });

  test("ships without the test-only dialog answers (ADR 0005)", () => {
    // Only `electron-vite build --mode e2e` (pnpm e2e:packaged) includes them.
    const mainDir = join(desktopDir, "out/main");
    const mainFiles = readdirSync(mainDir, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".js"))
      .map((file) => readFileSync(join(mainDir, file), "utf8"));

    expect(mainFiles.length).toBeGreaterThan(0);
    expect(mainFiles.filter((code) => code.includes("WEBFORGE_E2E_DIALOGS"))).toEqual([]);
  });

  test("creates and reopens a site through the main process (better-sqlite3 in Electron)", async ({
    app,
    page,
    folder,
  }) => {
    const path = join(folder, "Rosa's Bakery.wforge");
    await stubFileDialogs(app, path);
    const project = {
      // A new one for each opening of the site (R6).
      sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: "Rosa's Bakery",
      fileName: "Rosa's Bakery.wforge",
      formatVersion: FORMAT_VERSION,
      syncService: null,
    };

    const created = await page.evaluate(() =>
      (window as unknown as RendererWindow).webforge.project.create({
        name: "Rosa's Bakery",
        theme: "light",
      }),
    );
    expect(created).toEqual({ status: "opened", project });
    expect(readFileSync(path).subarray(0, 16).toString("latin1")).toBe("SQLite format 3\0");

    const opened = await page.evaluate(() =>
      (window as unknown as RendererWindow).webforge.project.open(),
    );
    expect(opened).toEqual({ status: "opened", project });
    const current = await page.evaluate(() =>
      (window as unknown as RendererWindow).webforge.project.getCurrent(),
    );
    expect(current).toEqual(project);
  });

  test("refuses to open a file that is not a site and keeps the current one", async ({
    app,
    page,
    folder,
  }) => {
    // The site it keeps: one it creates first, as the test above does.
    await stubFileDialogs(app, join(folder, "Rosa's Bakery.wforge"));
    expect(
      await page.evaluate(() =>
        (window as unknown as RendererWindow).webforge.project.create({
          name: "Rosa's Bakery",
          theme: "light",
        }),
      ),
    ).toMatchObject({ status: "opened" });

    const path = join(folder, "notes.wforge");
    writeFileSync(path, "Just some text, not a Webforge site.");
    await stubFileDialogs(app, path);

    const opened = await page.evaluate(() =>
      (window as unknown as RendererWindow).webforge.project.open(),
    );
    expect(opened).toEqual({ status: "failed", reason: "not-a-project" });
    const current = await page.evaluate(() =>
      (window as unknown as RendererWindow).webforge.project.getCurrent(),
    );
    expect(current?.fileName).toBe("Rosa's Bakery.wforge");
  });

  test("saves the site's documents over IPC and reads them back after reopening", async ({
    app,
    page,
    folder,
  }) => {
    const path = join(folder, "Documents.wforge");
    await stubFileDialogs(app, path);
    const site = createSite({
      name: "Documents",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Page not found",
    });

    // New Site writes the Blank site, named as typed (2.14a).
    const created = (await page.evaluate(async () => {
      const { project } = (window as unknown as RendererWindow).webforge;
      await project.create({ name: "Documents", theme: "light" });
      return project.readSite();
    })) as { status: string; site: SiteDoc };
    expect(created.status).toBe("ok");
    expect(created.site.settings.general.name).toBe("Documents");

    const result = await page.evaluate(
      async ({ changes }) => {
        const { project } = (window as unknown as RendererWindow).webforge;
        const saved = await project.commit((await project.getCurrent())?.sessionId ?? "", changes);
        await project.open();
        return { saved, read: await project.readSite() };
      },
      { changes: changedDocuments(created.site, site) },
    );

    expect(result).toEqual({ saved: { status: "saved" }, read: { status: "ok", site } });
  });

  test("logs no errors in the renderer", async ({ page, rendererErrors }) => {
    // Every test here fails at its end if its renderer reported an error: the `app` fixture's
    // check, above. This one checks that check. An error thrown in the renderer on purpose is kept,
    // and the check fails naming it.
    const message = "Thrown on purpose by the smoke test's probe";
    const thrown = page.waitForEvent("pageerror", {
      predicate: (error) => error.message === message,
    });
    await page.evaluate((text) => {
      setTimeout(() => {
        throw new Error(text);
      }, 0);
    }, message);
    await thrown;
    expect(rendererErrors).toEqual([message]);
    expect(() => expectNoRendererErrors(rendererErrors)).toThrow(message);
    // The error stays, so the fixture's check at the test's end must fail it. Marked only now, as
    // anything above failing fails the test (anti-pattern 30): from here, only that check can.
    test.fail(true, "the `app` fixture's check fails on the probe's error, as it should");
  });
});
