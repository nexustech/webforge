import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { launchDesktopApp } from "./launch.js";
import { expectNoRendererErrors, letThroughOnce, watchRendererErrors } from "./renderer-errors.js";

// The renderer kept locked down (#2375, from smoke.spec.ts): an OS sandbox, no Node, a strict
// Content Security Policy, no pop-ups and no navigation away from the app.
//
// These are read-only checks of the app's security settings, which share one app to save a launch
// each, so this spec launches the app itself, as only the few in biome.json's exceptions may (their
// reasons in tools/biome/app-specs-use-fixture.grit). Each leaves the app as it found it. A check
// that changes anything (a setting, a site, a window) belongs in a spec on the app specs' fixture
// (test.ts) instead, with an app of its own; so does a check that needs the editor open, which no
// test here waits for.

let app: ElectronApplication;
let page: Page;
/** What the renderer reported as errors during the test: none, or the test fails. */
const errors: string[] = [];

test.beforeAll(async () => {
  app = await launchDesktopApp();
  page = await app.firstWindow();
  watchRendererErrors(page, errors);
  await page.waitForLoadState("domcontentloaded");
});

test.afterEach(() => {
  expectNoRendererErrors(errors.splice(0));
});

test.afterAll(async () => {
  try {
    // An error after the last test's check is still one.
    expectNoRendererErrors(errors.splice(0));
  } finally {
    await app?.close();
  }
});

test.describe("desktop shell", () => {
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
        "components",
      ],
    });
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

    // An inline script, refused: taken out of the page again, so the app is as it was.
    const inlineScriptRan = await page.evaluate(() => {
      const script = document.createElement("script");
      script.textContent = "window.__inlineScriptRan = true";
      document.body.append(script);
      script.remove();
      return (globalThis as { __inlineScriptRan?: boolean }).__inlineScriptRan === true;
    });
    expect(inlineScriptRan).toBe(false);

    // Its refusal is the one error this test lets through: its source an inline script, its
    // directive `script-src 'self'`, as Chromium words it.
    await letThroughOnce(
      errors,
      "Executing inline script violates the following Content Security Policy directive 'script-src 'self''.",
    );
  });

  test("denies pop-up windows", async () => {
    const opened = await page.evaluate(() => window.open("https://example.com/") !== null);

    expect(opened).toBe(false);
    expect(app.windows()).toHaveLength(1);
  });

  test("blocks navigation away from the app", async () => {
    const appUrl = page.url();
    // The window's own frame only: the canvas's frame loads its `about:` document as the editor
    // opens, which isn't leaving the app (#2105). No test here waits for the editor, so it may
    // still be loading.
    const navigated = page
      .waitForEvent("framenavigated", {
        predicate: (frame) => frame === page.mainFrame(),
        timeout: shortLimit(2_000, "waited out in full: nothing should navigate"),
      })
      .then(() => true)
      .catch(() => false);

    await page.evaluate(() => {
      window.location.href = "https://example.com/";
    });

    expect(await navigated).toBe(false);
    expect(page.url()).toBe(appUrl);
  });
});
