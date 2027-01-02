import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { crashReportFiles, mainLogPath } from "../app-output.js";
import { noteNearLimit, OPEN_WAIT } from "./budget.js";
import {
  growthLines,
  kindAt,
  modulesOf,
  packageAt,
  weighBy,
  weightLines,
} from "./bundle-packages.js";
import {
  APP_START_TIMEOUT_MS,
  desktopDir,
  launchDesktopApp,
  removeWhenFree,
  type WebforgeApp,
} from "./launch.js";
import { answerInMain } from "./main-answers.js";
import { CANVAS_FRAME } from "./selectors.js";

// The start-up screen (#887): drawn in the person's theme while the editor loads, replaced by the
// editor, and by a way to try again if starting fails, never left up. The start screen draws
// without the editor's code (#896), then loads it while idle, for a site opened from it (#945).

/** The site's home page's heading: the Blank template's (2.15c). */
const STARTER_HEADING = "Welcome";

/**
 * The most the start screen's first load may come to (#896, #2008, #3004): the scripts its built page
 * loads at once, its entry and what that preloads, in bytes. 2,520,672 on 31 Dec 2026, so about
 * 230,000 of room: some ten days at the pace of late December, 22,000 a day. The checks beside it,
 * by name, catch something large: the help pages, `marked` and the component catalogue.
 *
 * The Monday look back reads the size (`docs/weekly-look-back.md`) and sets this again. A pull request
 * that meets it in between, with code the start screen needs, raises it in its own diff, saying why,
 * and doesn't rearrange code to fit. Something large it needs only now and then loads when it's
 * used, as Diagnostics' dialog does (`React.lazy`, `shell/diagnostics-command.tsx`).
 *
 * Its history: 3,009,124 on 11 Dec 2026; 3,160,877 on 27 Dec; 3,316,680 on 31 Dec, and 3,320,729 with
 * the words for failures that said nothing (#3138); then a quarter less, without the code's notes
 * and the help pages (#3004).
 */
const START_FIRST_LOAD_MOST = 2_750_000;

/** From this size a run says how near the limit is, and passes: a second chance before it's met. */
const START_FIRST_LOAD_NOTED = START_FIRST_LOAD_MOST - 70_000;

/**
 * The first load by kind of code when the limit was last set, for a failure to say which grew
 * (#3004). Set again with it, from what the test prints.
 */
const START_FIRST_LOAD_WAS: Readonly<Record<string, number>> = {
  "our own code": 928_840,
  "react-dom": 537_376,
  "other dependencies": 514_611,
  "English strings": 350_348,
  zod: 189_497,
};

/** What the editor's window has an index of in its place (#3004): the help pages, and their reader. */
const HELP_PAGES = /(?:^|\/)(?:docs|packages)\/help\//;

/** What reads Markdown: the editor draws the assistant's replies with it, the start screen nothing. */
const MARKDOWN_READER = /\bnode_modules\/marked\//;

/** The code editor's library: it loads when a code editor is first drawn (#1223), never as a window opens. */
const CODE_EDITOR = /\bnode_modules\/@codemirror\//;

/**
 * `files` of the renderer's build and every script they name, at once or later, by path under
 * `built`: all the window that starts with them can load.
 */
function scriptsFrom(built: string, files: readonly string[]): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const names = new Set(readdirSync(join(built, "assets")).filter((name) => name.endsWith(".js")));
  const waiting = [...files];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (found.has(file)) continue;
    const code = readFileSync(join(built, file), "utf8");
    found.set(file, code);
    for (const [name] of code.matchAll(/[\w.-]+\.js\b/g)) {
      if (names.has(name)) waiting.push(`assets/${name}`);
    }
  }
  return found;
}

/** `files` of the renderer's build and every script they load at once with them, not by `import()`. */
function loadedWith(built: string, files: readonly string[]): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const waiting = [...files];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (found.has(file)) continue;
    const code = readFileSync(join(built, file), "utf8");
    found.set(file, code);
    for (const [, name] of code.matchAll(/^import\b[^("';]*["']\.\/([\w.-]+\.js)["']/gm)) {
      waiting.push(`assets/${name}`);
    }
  }
  return found;
}

/** The scripts a built `page` loads at once: its entry, and what that preloads. */
const firstScripts = (page: string) =>
  [
    ...page.matchAll(
      /<(?:script[^>]*\bsrc|link[^>]*\brel="modulepreload"[^>]*\bhref)="\.\/([^"]+\.js)"/g,
    ),
  ].flatMap(([, file]) => (file === undefined ? [] : [file]));

/** The modules in `scripts`' code whose paths match `pattern`. */
const modulesLike = (pattern: RegExp, scripts: Iterable<string>) =>
  [...scripts]
    .flatMap(modulesOf)
    .map(({ path }) => path)
    .filter((path) => pattern.test(path));

/** A `/** … *\/` note of the code's, unless it's a licence, which the build keeps (#3004). */
const notesIn = (code: string) =>
  [...code.matchAll(/^\s*\/\*\*(?!\/)[\s\S]*?\*\//gm)]
    .map(([note]) => note)
    .filter((note) => !/@license|@preserve/.test(note));

/**
 * A word that marks the component catalogue's data and the editor's code that reads it (#2008):
 * each component's other names, which the Add panel searches by (67 of them in
 * `catalogue-data.json`). Besides the data, the code that names it must stay out of the first load
 * (site-components' frame, appearance and schema, editor-ui's Edit panel and the editor's
 * `edit-panel-fields`), with one exception: the field's schema, `fieldDataSchema` in model's
 * `field-data`, declares it as an option a field may have. A site's own components keep fields
 * (C1, #2159), so the site's schema, which the start screen loads, holds that declaration, and only
 * it is let through, as the build writes it: the key unquoted and a string, optional. The word
 * anywhere else, quoted as in JSON or not, is the catalogue or code that reads it. The messages the
 * start screen does load never name it. The catalogue's data is 274 KB of source the start screen
 * has no use for: Diagnostics' names took it into the first load until its dialog loaded when
 * first opened.
 */
const CATALOGUE_MARKER = /alsoCalled(?!: (?:[\w$]+\.)?string\(\)\.optional\(\))/;

let dir: string;
let app: WebforgeApp | undefined;

test.beforeEach(() => {
  // A folder of its own, not the fixture's: this spec tests the launch itself, so it launches the
  // app itself, as one of biome.json's exceptions (tools/biome/app-specs-use-fixture.grit).
  dir = mkdtempSync(join(tmpdir(), "webforge-startup-"));
});

test.afterEach(async () => {
  const testInfo = test.info();
  // A start that failed when it shouldn't have: the app's local crash reports, which give the
  // error's name and frames, never its message, and main's log, which names a refused or failed
  // call by its channel, show what failed (a read, or the editor's code).
  if (testInfo.status !== testInfo.expectedStatus) {
    for (const report of crashReportFiles(join(dir, "user-data"))) {
      console.log(`Crash report ${basename(report)}:\n${readFileSync(report, "utf8")}`);
    }
    const mainLog = mainLogPath(join(dir, "user-data"));
    if (mainLog !== undefined && existsSync(mainLog)) {
      console.log(`Main's log:\n${readFileSync(mainLog, "utf8")}`);
    }
  }
  await app?.close();
  app = undefined;
  void removeWhenFree(dir);
});

/** Launches the app for someone in the light theme, which the start-up screen must be drawn in. */
async function launchInLightTheme(): Promise<WebforgeApp> {
  return launchDesktopApp({ userDataDir: join(dir, "user-data"), theme: "light" });
}

/** The start-up screen's indeterminate bar, named by its label. */
const startupScreen = (page: Page) =>
  page.getByRole("progressbar", { name: "Starting Webforge…", exact: true });

/** The site's home page on the canvas: the editor has started. */
const homePage = (page: Page) =>
  page.frameLocator(CANVAS_FRAME).locator("h1", { hasText: STARTER_HEADING });

/**
 * Puts a stand-in in front of the app's own files (`webforge-app://`): it serves them from the
 * build as main does, notes each script asked for (`appScripts`), and fails the editor's code
 * while `failEditorCode` says so, as a missing or damaged file would, or holds it back while
 * `holdEditorCode` says so.
 */
async function standInForAppFiles(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ app, session }) => {
    const { readFile } = process.getBuiltinModule("node:fs/promises");
    const { join } = process.getBuiltinModule("node:path");
    const types: Record<string, string> = {
      js: "text/javascript",
      css: "text/css",
      html: "text/html",
      svg: "image/svg+xml",
      png: "image/png",
      woff2: "font/woff2",
    };
    const state = {
      scripts: [] as string[],
      failEditor: false,
      holdEditor: false,
      held: [] as (() => void)[],
    };
    Object.assign(globalThis, { e2eAppFiles: state });
    const scheme = session.defaultSession.protocol;
    scheme.unhandle("webforge-app");
    scheme.handle("webforge-app", async (request) => {
      const name = new URL(request.url).pathname.slice(1);
      const ending = name.split(".").at(-1) ?? "";
      if (ending === "js") state.scripts.push(name.split("/").at(-1) ?? name);
      const editorCode = /^assets\/editor-start-[\w-]+\.js$/.test(name);
      if (state.failEditor && editorCode) return new Response(null, { status: 404 });
      if (state.holdEditor && editorCode) {
        await new Promise<void>((release) => state.held.push(release));
      }
      try {
        const data = await readFile(join(app.getAppPath(), "out/renderer", name));
        return new Response(new Uint8Array(data), {
          headers: { "content-type": types[ending] ?? "application/octet-stream" },
        });
      } catch {
        return new Response(null, { status: 404 });
      }
    });
  });
}

/**
 * Loads `page` again with nothing from before: a reload takes the scripts it has already loaded
 * from memory, so the stand-in would never see them asked for. Its cache stays off afterwards.
 */
async function reloadAfresh(page: Page): Promise<void> {
  const devTools = await page.context().newCDPSession(page);
  await devTools.send("Network.enable");
  await devTools.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.reload();
}

type AppFiles = {
  scripts: string[];
  failEditor: boolean;
  holdEditor: boolean;
  held: (() => void)[];
};

/** The scripts the window has asked for since the stand-in went in, by file name. */
const appScripts = (electronApp: ElectronApplication) =>
  electronApp.evaluate(
    () => (globalThis as unknown as { e2eAppFiles: AppFiles }).e2eAppFiles.scripts,
  );

/**
 * Holds back the editor's code from now on, answering nothing for it until let go (`false`), when
 * what was held is answered.
 */
const holdEditorCode = (electronApp: ElectronApplication, hold: boolean) =>
  electronApp.evaluate((_electron, hold) => {
    const files = (globalThis as unknown as { e2eAppFiles: AppFiles }).e2eAppFiles;
    files.holdEditor = hold;
    if (!hold) for (const release of files.held.splice(0)) release();
  }, hold);

/**
 * When the start screen first drew, and when it started loading the editor's code, on the page's
 * own clock (the renderer keeps no timing of the app's own files): `preloaded` is missing until it
 * has started.
 */
const preloadTiming = (page: Page) =>
  page.evaluate(() => {
    const [drawn] = performance.getEntriesByName("webforge:first-render");
    const [preloaded] = performance.getEntriesByName("webforge:editor-preload");
    return { drawn: drawn?.startTime, preloaded: preloaded?.startTime };
  });

/** Makes every load of the editor's code fail from now on, or lets it load again (`false`). */
const failEditorCode = (electronApp: ElectronApplication, fail: boolean) =>
  electronApp.evaluate((_electron, fail) => {
    (globalThis as unknown as { e2eAppFiles: AppFiles }).e2eAppFiles.failEditor = fail;
  }, fail);

test("starts in the person's theme, with the start-up screen's words from i18n", async () => {
  app = await launchInLightTheme();
  const page = await app.firstWindow();

  // The theme in its address, the words filled in at build time, the classic script served.
  expect(new URL(page.url()).searchParams.get("theme")).toBe("light");
  const served = await page.evaluate(async () => (await fetch(window.location.href)).text());
  expect(served).toContain("Starting Webforge…");
  expect(served).not.toMatch(/%WEBFORGE_[A-Z_]+%/);
  const script = await page.evaluate(async () => (await fetch("/startup-theme.js")).status);
  expect(script).toBe(200);

  await expect(homePage(page)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
  await expect(startupScreen(page)).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("shows the start-up screen while starting, then Try again if starting fails", async () => {
  app = await launchInLightTheme();
  const page = await app.firstWindow();
  await expect(homePage(page)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });

  // A start that hasn't finished: the start-up screen, in the light theme, title bar and all.
  // Held in main, never dropped: Electron rejects a call whose answer main has collected (#907).
  const stateRead = await answerInMain(app, "project:get-ui-state", { held: true });
  await page.reload();
  await expect(startupScreen(page)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  // The light theme's --titlebar (#d4d8de), as the editor's own title bar has it.
  await expect(page.locator(".startup__title-bar")).toHaveCSS(
    "background-color",
    "rgb(212, 216, 222)",
  );

  // A start that fails: what went wrong and Try again, never the start-up screen left up.
  // Not the editor's state, which the window starts without (#3162).
  const siteAsked = await answerInMain(app, "project:get-current", { fails: true });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText(
    "Something went wrong starting Webforge. Restart Webforge, and if it happens again, report it from Help › Report a Problem.",
    { timeout: APP_START_TIMEOUT_MS },
  );
  await expect(startupScreen(page)).toHaveCount(0);

  // Once the read works again, Try again starts the editor.
  await stateRead();
  await siteAsked();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(homePage(page)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
});

test("the start screen draws without the editor's code, then loads it while idle (#896, #945)", async () => {
  app = await launchDesktopApp({ userDataDir: join(dir, "user-data"), site: false });
  const page = await app.firstWindow();
  const getStarted = page.getByRole("heading", { name: "Get started" });
  await expect(getStarted).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
  // Loaded again with the stand-in noting what it asks for, and holding back the editor's code:
  // the start screen draws all the same.
  await standInForAppFiles(app);
  await holdEditorCode(app, true);
  await reloadAfresh(page);
  await expect(getStarted).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
  expect((await appScripts(app)).some((name) => name.startsWith("index-"))).toBe(true);
  // Its first load (#2008): the scripts the built page loads at once, its entry and what that
  // preloads, read from the page itself, so the editor's code, which it loads only while idle
  // (#945), is never among them. Within its budget, and without the component catalogue's data.
  const built = join(desktopDir, "out/renderer");
  const html = readFileSync(join(built, "index.html"), "utf8");
  const firstLoad = firstScripts(html);
  const builds = firstLoad.map((file) => readFileSync(join(built, file), "utf8"));
  const bytes = builds.reduce((sum, build) => sum + Buffer.byteLength(build), 0);
  const modules = builds.flatMap(modulesOf);
  const size = `The start screen's first load: ${firstLoad.length} files, ${bytes} bytes`;
  const kinds = weighBy(modules, kindAt);
  console.log(`${size}\n${weightLines(kinds)}`);
  const byPackage = weightLines(weighBy(modules, packageAt));
  const growth = growthLines(kinds, START_FIRST_LOAD_WAS);
  noteNearLimit({
    size,
    bytes,
    from: START_FIRST_LOAD_NOTED,
    limit: START_FIRST_LOAD_MOST,
    detail: growth,
  });
  // Soft, so a first load over its budget says too whether something named below is why.
  expect
    .soft(
      bytes,
      `${size}, over START_FIRST_LOAD_MOST. If the start screen needs all of it, raise the limit and say so in the pull request. Since it was last set:\n${growth}\nBy package, roughly:\n${byPackage}`,
    )
    .toBeLessThanOrEqual(START_FIRST_LOAD_MOST);
  // The Help window has both, so the two checks after this can find them: with the bundler's path
  // comments gone, or the pages moved, they'd pass by finding nothing (anti-pattern 40).
  const helpScripts = scriptsFrom(
    built,
    firstScripts(readFileSync(join(built, "help.html"), "utf8")),
  );
  for (const pattern of [HELP_PAGES, MARKDOWN_READER]) {
    expect
      .soft(
        modulesLike(pattern, helpScripts.values()).length,
        `Nothing in the Help window's build matches ${pattern}, so the checks after this find nothing`,
      )
      .toBeGreaterThan(0);
  }
  // The editor's code too: its first element selected would wait while every page was read.
  const editors = scriptsFrom(built, firstLoad);
  expect(editors.size).toBeGreaterThan(firstLoad.length);
  expect
    .soft(
      modulesLike(HELP_PAGES, editors.values()),
      "Help pages, or what reads them, in the editor's window: use `bundledHelpIndex`",
    )
    .toEqual([]);
  expect
    .soft(
      modulesLike(MARKDOWN_READER, builds),
      "What reads Markdown, in the start screen's first load, which shows none",
    )
    .toEqual([]);
  // All that loads as a site opens, before any code editor is drawn.
  const editorStart = [...editors.keys()].filter((file) => file.includes("/editor-start-"));
  expect(editorStart).toHaveLength(1);
  const atOnce = loadedWith(built, [...firstLoad, ...editorStart]);
  expect(atOnce.size).toBeGreaterThan(firstLoad.length + editorStart.length);
  expect
    .soft(
      modulesLike(CODE_EDITOR, editors.values()).length,
      `Nothing the window can load matches ${CODE_EDITOR}, so the check after this finds nothing`,
    )
    .toBeGreaterThan(0);
  expect
    .soft(
      modulesLike(CODE_EDITOR, atOnce.values()),
      "CodeMirror loads as the window or a site opens: import the editor from `code-editor/index.js`",
    )
    .toEqual([]);
  const preloads = join(desktopDir, "out/preload");
  const preload = readdirSync(preloads)
    .filter((name) => name.endsWith(".cjs"))
    .map((name) => readFileSync(join(preloads, name), "utf8"));
  expect(preload.length).toBeGreaterThan(0);
  expect
    .soft(
      [...builds, ...preload].flatMap(notesIn).slice(0, 3),
      "The code's notes are in the window's build or its preload: see COMMENTS in electron.vite.config.ts",
    )
    .toEqual([]);
  expect.soft(builds.join("\n"), "The licences' comments stay").toContain("@license");
  expect(firstLoad.filter((_file, index) => CATALOGUE_MARKER.test(builds[index] ?? ""))).toEqual(
    [],
  );
  // And the page asked for each of them as it drew: what the page lists is what it loads.
  const asked = await appScripts(app);
  expect(firstLoad.filter((file) => !asked.includes(file.split("/").at(-1) ?? file))).toEqual([]);
  // Then loads it, so a site opened from it finds it compiled: started only once it had drawn.
  const atStart = app;
  await expect
    .poll(
      async () => (await appScripts(atStart)).some((name) => name.startsWith("editor-start-")),
      { timeout: OPEN_WAIT },
    )
    .toBe(true);
  const { drawn, preloaded } = await preloadTiming(page);
  if (drawn === undefined || preloaded === undefined) {
    throw new Error("The start screen's first render or the editor's preload isn't marked");
  }
  expect(preloaded).toBeGreaterThanOrEqual(drawn);
  await holdEditorCode(app, false);
  await app.close();

  app = await launchInLightTheme();
  const editor = await app.firstWindow();
  await expect(homePage(editor)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
  await standInForAppFiles(app);
  await reloadAfresh(editor);
  await expect(homePage(editor)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
  expect((await appScripts(app)).some((name) => name.startsWith("editor-start-"))).toBe(true);
});

test("Try again, never the start-up screen, when the editor's code doesn't load (#896)", async () => {
  app = await launchInLightTheme();
  const page = await app.firstWindow();
  await expect(homePage(page)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });

  await standInForAppFiles(app);
  await failEditorCode(app, true);
  await reloadAfresh(page);
  await expect(page.getByRole("alert")).toContainText(
    "Something went wrong starting Webforge. Restart Webforge, and if it happens again, report it from Help › Report a Problem.",
    { timeout: APP_START_TIMEOUT_MS },
  );
  await expect(startupScreen(page)).toHaveCount(0);
  expect((await appScripts(app)).some((name) => name.startsWith("editor-start-"))).toBe(true);

  // Once it loads again, Try again starts the editor.
  await failEditorCode(app, false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(homePage(page)).toBeVisible({ timeout: APP_START_TIMEOUT_MS });
});

test("a first load over its limit says which kind of code grew (#3004)", () => {
  const code = [
    "import x;",
    "// \\0rolldown/runtime.js",
    "run();",
    "// ../../node_modules/.pnpm/zod@4/node_modules/zod/v4/core.js",
    "zod",
    "// ../../node_modules/.pnpm/cmdk@1/node_modules/cmdk/index.mjs",
    "é",
    "// ../../packages/i18n/src/en/site.ts",
    "words",
    "// src/renderer/App.tsx",
    "app",
  ].join("\n");
  const modules = modulesOf(code);
  expect(modules.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(Buffer.byteLength(code));
  expect([...weighBy(modules, packageAt).keys()]).toEqual([
    "(no path)",
    "zod",
    "cmdk",
    "@webforge/i18n",
    "apps/desktop",
  ]);
  expect([...weighBy(modules, kindAt).keys()]).toEqual([
    "our own code",
    "zod",
    "other dependencies",
    "English strings",
  ]);
  const now = new Map([
    ["zod", 90],
    ["English strings", 1500],
    ["new", 5],
  ]);
  expect(growthLines(now, { zod: 100, "English strings": 1000, gone: 7 }).split("\n")).toEqual([
    "     +500 English strings: 1500, from 1000",
    "       +5 new: 5, from 0",
    "       -7 gone: 0, from 7",
    "      -10 zod: 90, from 100",
  ]);
});
