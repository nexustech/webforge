import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { FONTSOURCE_API, PACKAGE_FILES, PACKAGE_LISTINGS } from "@webforge/themes/font-plan";
import { UNTIL_SAVED } from "./budget.js";
import { editor } from "./editor.js";
import { desktopDir, removeWhenFree } from "./launch.js";
import { exportFromEditor, stubFileDialogs } from "./sites.js";
import { expect, type SiteFile, test } from "./test.js";

// A font downloaded on demand (2.2, S4, PH2-8) works offline. It comes once from a stand-in for
// Fontsource and jsDelivr, then shows on the canvas and goes into an export after the app has
// started again with every request refused. Launched with `WEBFORGE_E2E_FONTS=1`, the main process
// fetches fonts through `webforgeFontFetch` on its globals when one is there, looked up as it
// downloads, so putting one there works, as replacing the file dialogs does.

/** The test font: any real WOFF2 works, as its family name comes from its metadata. */
const FILE = "test-script-latin-400-normal.woff2";
const BYTES = readFileSync(join(desktopDir, "out/fonts/pacifico-latin-400-normal.woff2"));
const PACKAGE = "@fontsource/test-script";

/** What Fontsource and jsDelivr answer for the font `test-script`, by URL, as the real ones do. */
const ANSWERS: Readonly<Record<string, unknown>> = {
  // Fontsource's whole list, for Browse all fonts (2.3c): Test Script only.
  [`${FONTSOURCE_API}/fonts`]: [
    {
      id: "test-script",
      family: "Test Script",
      subsets: ["latin"],
      category: "handwriting",
      license: "OFL-1.1",
      variable: false,
    },
  ],
  [`${FONTSOURCE_API}/fonts/test-script`]: {
    id: "test-script",
    family: "Test Script",
    subsets: ["latin"],
    weights: [400],
    styles: ["normal"],
    variable: false,
    category: "handwriting",
    license: "OFL-1.1",
    unicodeRange: { latin: "U+0000-00FF" },
  },
  [`${PACKAGE_LISTINGS}/${PACKAGE}/resolved?specifier=latest`]: { version: "5.3.0" },
  [`${PACKAGE_LISTINGS}/${PACKAGE}@5.3.0?structure=flat`]: {
    files: [
      {
        name: `/files/${FILE}`,
        hash: createHash("sha256").update(BYTES).digest("base64"),
        size: BYTES.byteLength,
      },
    ],
  },
};

/** Makes the main process's font fetch answer as Fontsource would for Test Script, and nothing else. */
async function standInForFontsource(app: ElectronApplication): Promise<void> {
  await app.evaluate(
    (_electron, { answers, fontUrl, font }) => {
      const requests: string[] = [];
      Object.assign(globalThis, { fontRequests: requests });
      const webforgeFontFetch = async (url: string) => {
        requests.push(url);
        if (url === fontUrl) return new Response(Buffer.from(font, "base64"));
        const answer = answers[url];
        return answer === undefined
          ? new Response("Not found", { status: 404 })
          : Response.json(answer);
      };
      Object.assign(globalThis, { webforgeFontFetch });
    },
    {
      answers: ANSWERS,
      fontUrl: `${PACKAGE_FILES}/${PACKAGE}@5.3.0/files/${FILE}`,
      font: BYTES.toString("base64"),
    },
  );
}

/** Makes every request of the main process fail, as with no network; records what was tried. */
async function cutOffTheNetwork(app: ElectronApplication): Promise<void> {
  await app.evaluate(() => {
    const requests: string[] = [];
    const webforgeFontFetch = async (url: string) => {
      requests.push(url);
      throw new TypeError("net::ERR_INTERNET_DISCONNECTED");
    };
    Object.assign(globalThis, { fontRequests: requests, webforgeFontFetch });
  });
}

const requestsTried = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { fontRequests: string[] }).fontRequests);

/** A site with a Hero, its text set in Test Script, which the computer doesn't have yet. */
const IN_TEST_SCRIPT: SiteFile = {
  name: "Fonts",
  build: (site) => {
    site.theme = {
      ...site.theme,
      // Headings too: the Hero's title is in the heading font (#419).
      fonts: {
        heading: { family: "Test Script", fallback: "serif" },
        body: { family: "Test Script", fallback: "serif" },
        accent: { family: "Test Script", fallback: "serif" },
      },
    };
    site.pages[site.homePageId]?.doc.content.push({
      type: "Hero",
      props: { id: "hero", title: "Fresh bread daily" },
    });
  },
};

const canvas = (page: Page) => editor(page).canvas;

/**
 * The status of each of the canvas's faces of Test Script ("loaded"…), which it loads through the
 * main process's `webforge-font:` scheme.
 */
const testScriptStatuses = (page: Page) =>
  canvas(page)
    .locator("body")
    .evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter((font) => font.family.replaceAll('"', "") === "Test Script")
        .map((font) => font.status);
    });

/** Whether the canvas loaded Test Script, through the main process's `webforge-font:` scheme. */
const testScriptLoaded = async (page: Page) => (await testScriptStatuses(page)).includes("loaded");

/** The folder the export goes into, removed after the test. */
let dir: string;

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "webforge-e2e-fonts-"));
});

test.afterEach(() => {
  void removeWhenFree(dir);
});

test.describe(() => {
  // In place before the window asks for anything, as the font's requests are counted from launch.
  test.use({ siteFile: IN_TEST_SCRIPT, launch: { afterStart: standInForFontsource } });

  test("a downloaded font shows and exports offline, after a restart", async ({
    app: firstApp,
    page: firstPage,
    relaunch,
  }) => {
    // The fixture's app (test.ts) on the site, then the relaunched one's.
    let app = firstApp;
    let page = firstPage;
    expect(await testScriptLoaded(page)).toBe(false);

    const downloaded = await page.evaluate(() =>
      (
        window as unknown as { webforge: { fonts: { download(id: string): Promise<unknown> } } }
      ).webforge.fonts.download("test-script"),
    );
    expect(downloaded).toMatchObject({
      status: "downloaded",
      font: { family: "Test Script", source: "downloaded" },
    });

    // Started again on the same user data and site (test.ts), its window waited for.
    // Cut off as it starts, before the window asks for anything.
    ({ app, page } = await relaunch({ afterStart: cutOffTheNetwork }));

    await expect(canvas(page).locator(".site-hero h1")).toHaveCSS("font-family", /Test Script/);
    await expect.poll(() => testScriptStatuses(page)).toContain("loaded");

    const folder = join(dir, "export");
    await stubFileDialogs(app, folder);
    expect(await exportFromEditor(page)).toContain("Saved in the folder “export”.");
    expect(readFileSync(join(folder, "assets", "fonts", FILE))).toEqual(BYTES);
    const [css] = readdirSync(join(folder, "assets", "css"));
    expect(readFileSync(join(folder, "assets", "css", css ?? ""), "utf8")).toContain(
      `src: url("../fonts/${FILE}") format("woff2")`,
    );
    // Everything came from the computer: nothing was even tried over the network.
    expect(await requestsTried(app)).toEqual([]);
  });
});

test.describe(() => {
  // In place before the window asks for anything: the picker asks for nothing until it's asked.
  test.use({ launch: { afterStart: standInForFontsource } });

  test("the font picker lists the fonts to download only when asked, and uses one once downloaded", async ({
    app,
    page,
  }) => {
    await page
      .getByRole("region", { name: "Right panels" })
      .getByRole("tab", { name: "Theme", exact: true })
      .click();
    await page.getByRole("button", { name: "Headings Inter" }).click();
    const picker = page.getByRole("dialog", { name: "Choose a font" });
    await expect(picker.getByRole("option", { name: /Inter/ }).first()).toBeVisible();
    // P8: Fontsource is reached only when the person browses all fonts.
    expect(await requestsTried(app)).toEqual([]);

    await picker.getByRole("button", { name: "Browse all fonts" }).click();
    await picker.getByRole("button", { name: "To download" }).click();
    await picker.getByRole("option", { name: /Test Script/ }).dblclick();
    // At once, nothing asked (LF-15); the first change saves the person's own theme, unasked.
    await expect(page.getByText(/^Fonts changed on \d+ pages?$/)).toBeVisible(UNTIL_SAVED);

    await expect(page.getByRole("button", { name: "Headings Test Script" })).toBeVisible();
    await expect(canvas(page).locator("h1").first()).toHaveCSS("font-family", /Test Script/);
    await page.getByRole("tab", { name: "Undo History" }).click();
    await expect(editor(page).undoSteps.first()).toHaveText("Changed fonts");
    expect((await requestsTried(app))[0]).toBe(`${FONTSOURCE_API}/fonts`);
  });
});
