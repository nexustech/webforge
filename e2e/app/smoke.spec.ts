import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { changedDocuments, createSite, type SiteDoc } from "@webforge/model";
import { FORMAT_VERSION } from "@webforge/storage";
import { desktopDir, desktopVersion, launchDesktopApp, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { type RendererWindow, stubFileDialogs } from "./sites.js";

// Smoke test of the desktop shell: it starts, shows its window and keeps the renderer locked down.
// It also covers the process entry points that unit coverage excludes (main, preload, renderer).

let app: ElectronApplication;
let page: Page;
const pageErrors: string[] = [];

test.beforeAll(async () => {
  app = await launchDesktopApp();
  page = await app.firstWindow();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      pageErrors.push(message.text());
    }
  });
  await page.waitForLoadState("domcontentloaded");
});

/**
 * The launcher's site open in the editor (#2250), for a check of what the editor draws: a Windows
 * runner can take far longer than an `expect`'s 5 s to open it (ADR 0014). Waited for in each test
 * that needs it, not before them all, so the checks that need no site (the sandbox, the CSP, the
 * build's files) still report if the editor never opens.
 */
const siteOpen = () => waitForCanvas(page);

const siteDir = mkdtempSync(join(tmpdir(), "webforge-e2e-"));

test.afterAll(async () => {
  await app.close();
  // The app holds the open site until it quits.
  rmSync(siteDir, { recursive: true, force: true });
});

test.describe("desktop shell", () => {
  test("opens a window showing Webforge and the version from the main process", async () => {
    // With a site open, the window's title names it (#1016): app.windowTitle, "{site} - {appName}",
    // set as the editor mounts with it. The launcher's new site is always "My site".
    await siteOpen();
    await expect(page).toHaveTitle("My site - Webforge");
    await expect(page.getByRole("heading", { level: 1, name: "Webforge" })).toBeAttached();
    // The version travels main → IPC → preload → renderer, so this proves the whole round trip.
    await chooseFromMenu(app, page, "Help", "About Webforge");
    await expect(page.getByRole("dialog").getByText(`Version ${desktopVersion}`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("draws its own title bar under the native window controls (1.2)", async () => {
    await siteOpen();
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

  test("is exactly as tall as the native window controls (#484)", async () => {
    test.skip(process.platform !== "win32", "Windows draws its controls at the overlay's height");
    await siteOpen();
    const heights = await page.evaluate(() => ({
      bar: document.querySelector("header")?.getBoundingClientRect().height,
      controls: (
        navigator as { windowControlsOverlay?: { getTitlebarAreaRect(): DOMRect } }
      ).windowControlsOverlay?.getTitlebarAreaRect().height,
    }));
    expect(heights.controls).toBe(40);
    expect(heights.bar).toBe(heights.controls);
  });

  test("loads the production renderer from the app's own scheme, never file:// (#652, S5)", async () => {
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
  });

  test("runs the renderer in an OS-level sandbox", async () => {
    test.skip(
      process.platform === "linux",
      "Electron reports OS sandboxing on Windows and macOS only",
    );

    const renderers = await app.evaluate(({ app: electronApp }) =>
      electronApp
        .getAppMetrics()
        .filter((metric) => metric.type === "Tab")
        .map((metric) => metric.sandboxed),
    );

    expect(renderers.length).toBeGreaterThan(0);
    expect(renderers.every((sandboxed) => sandboxed === true)).toBe(true);
  });

  test("gives the renderer no Node or Electron access, only window.webforge", async () => {
    const globals = await page.evaluate(() => ({
      require: typeof (globalThis as { require?: unknown }).require,
      process: typeof (globalThis as { process?: unknown }).process,
      webforgeKeys: Object.keys((globalThis as { webforge?: object }).webforge ?? {}),
    }));

    expect(globals).toEqual({
      require: "undefined",
      process: "undefined",
      webforgeKeys: [
        "ai",
        "app",
        "canvas",
        "clipboard",
        "fonts",
        "media",
        "prefs",
        "project",
        "site",
        "templates",
        "themes",
        "preview",
        "publish",
        "trust",
        "versions",
        "mcp",
        "help",
        "netlify",
        "updates",
        "posts",
        "assistant",
      ],
    });
  });

  test("ships without the performance-test hooks", async () => {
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

  test("enforces a strict Content Security Policy", async () => {
    const csp = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute("content");

    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    // Inline styles are allowed for the canvas engine (ADR 0004); inline scripts never are.
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("nonce-");

    const inlineScriptRan = await page.evaluate(() => {
      const script = document.createElement("script");
      script.textContent = "window.__inlineScriptRan = true";
      document.body.append(script);
      return (globalThis as { __inlineScriptRan?: boolean }).__inlineScriptRan === true;
    });
    expect(inlineScriptRan).toBe(false);
  });

  test("denies pop-up windows", async () => {
    const opened = await page.evaluate(() => window.open("https://example.com/") !== null);

    expect(opened).toBe(false);
    expect(app.windows()).toHaveLength(1);
  });

  test("blocks navigation away from the app", async () => {
    const appUrl = page.url();
    // The window's own frame only: the canvas's frame loads its `about:` document as the editor
    // opens, which isn't leaving the app (#2105). The tests before this one wait for the editor,
    // but if it never opened, it may still be loading here.
    const navigated = page
      .waitForEvent("framenavigated", {
        predicate: (frame) => frame === page.mainFrame(),
        timeout: 2_000,
      })
      .then(() => true)
      .catch(() => false);

    await page.evaluate(() => {
      window.location.href = "https://example.com/";
    });

    expect(await navigated).toBe(false);
    expect(page.url()).toBe(appUrl);
  });

  test("creates and reopens a site through the main process (better-sqlite3 in Electron)", async () => {
    const path = join(siteDir, "Rosa's Bakery.wforge");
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

  test("refuses to open a file that is not a site and keeps the current one", async () => {
    const path = join(siteDir, "notes.wforge");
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

  test("saves the site's documents over IPC and reads them back after reopening", async () => {
    const path = join(siteDir, "Documents.wforge");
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

  test("logs no errors in the renderer", () => {
    // The CSP test above triggers one expected violation report; ignore only that one.
    const unexpected = pageErrors.filter((text) => !text.includes("Content Security Policy"));
    expect(unexpected).toEqual([]);
  });
});
