import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { extractFile, listPackage } from "@electron/asar";
import { FuseState, FuseV1Options, getCurrentFuseWire } from "@electron/fuses";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { FORMAT_VERSION, ProjectStore } from "@webforge/storage";
import { BLANK_TEMPLATE_ID, TEMPLATE_IDS } from "@webforge/templates";
import { startSftpServer } from "@webforge/test-utils/sftp";
import { FONT_BUDGET_BYTES, FONT_CATALOGUE } from "@webforge/themes";
import { placeCaret } from "../app/caret.js";
import { desktopVersion } from "../app/launch.js";
import { drawOwn, ownComponent, trustSources } from "../app/own-components.js";
import { reactDevelopmentFiles } from "../app/react-build.js";
import { IDLE_MS, saveStatus } from "../app/save-status.js";
import { CANVAS_FRAME } from "../app/selectors.js";
import { writeSite } from "../app/test.js";
import { mainLogPath } from "../app-output.js";
import { appWindow, prepareCloseAsAPerson, startOverCdp } from "../cdp-app.js";

// Checks the packaged app (`pnpm e2e:packaged`): electron-builder output with asar, Fuses and the
// unpacked better-sqlite3 binary. Fuses switch off --inspect, so Playwright's Electron launcher
// can't attach; the test starts the executable itself and connects over the Chrome DevTools
// Protocol, which reaches the renderer only. `pnpm e2e:packaged` builds it with `--mode e2e`, so
// the native file dialogs answer from the file WEBFORGE_E2E_DIALOGS names (ADR 0005).

const releaseDir = join(import.meta.dirname, "../../apps/desktop/release", desktopVersion);
/** electron-builder's build resources: the app's icons (#454). */
const iconsDir = join(import.meta.dirname, "../../apps/desktop/build");

/** The one call of `window.webforge.media` a test makes. */
type MediaImport = {
  import(
    sessionId: string,
    operationId: string,
    files: readonly { fileName: string; data: Uint8Array }[],
  ): Promise<unknown>;
};

/** The packaged executable that `electron-builder --dir` writes for this platform. */
function packagedExecutable(): string | undefined {
  switch (process.platform) {
    case "win32":
      return join(releaseDir, "win-unpacked", "Webforge.exe");
    case "darwin":
      return join(
        releaseDir,
        `mac-${process.arch}`,
        "Webforge.app",
        "Contents",
        "MacOS",
        "Webforge",
      );
    default:
      // Linux is not a release target.
      return undefined;
  }
}

/** The packaged app's resources folder, beside app.asar. */
function resourcesDir(): string | undefined {
  switch (process.platform) {
    case "win32":
      return join(releaseDir, "win-unpacked", "resources");
    case "darwin":
      return join(releaseDir, `mac-${process.arch}`, "Webforge.app", "Contents", "Resources");
    default:
      return undefined;
  }
}

/** The renderer's `window.webforge.project`, as far as these tests call it. */
type ProjectApi = {
  getCurrent(): Promise<unknown>;
  create(request: { name: string; theme: string }): Promise<{ status: string }>;
};

/** The renderer's `window.webforge.publish`, as far as these tests call it (4.3). */
type PublishApi = {
  readHostKey(
    host: string,
    port: number,
  ): Promise<{ status: "read"; hostKey: string } | { status: "failed"; code: string }>;
  testConnection(destination: unknown, signIn: unknown, trust: unknown): Promise<unknown>;
};

const currentProject = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { webforge: { project: ProjectApi } }).webforge.project.getCurrent(),
  );

/** The open site as `project.getCurrent` reports it; each opening has its own session id (R6). */
const summary = (name: string) => ({
  sessionId: expect.stringMatching(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  ),
  name,
  fileName: `${name}.wforge`,
  formatVersion: FORMAT_VERSION,
  syncService: null,
});

const executable = packagedExecutable();
let siteDir: string;
let userData: string;
let dialogAnswers: string;
let child: ChildProcess | undefined;
let browser: Browser | undefined;
let page: Page;

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  siteDir = mkdtempSync(join(tmpdir(), "webforge-packaged-"));
  // Never the tester's own preferences, Recent list or single-instance lock.
  userData = join(siteDir, "user-data");
  dialogAnswers = join(siteDir, "dialogs.json");
  writeFileSync(dialogAnswers, "{}");
});

test.afterAll(async () => {
  await browser?.close();
  if (child !== undefined && child.exitCode === null) {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
  // On Windows the app's helper processes can hold the folder for a moment after it exits.
  await rm(siteDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/**
 * Every fuse of Electron's wire, by its place on it (electronjs.org/docs/latest/tutorial/fuses),
 * and whether the packaged app has it on: as architecture §3 and `electron-builder.yml` require,
 * or Electron's default where the app leaves it. A fuse a newer Electron adds fails the test
 * until it's decided here.
 */
const FUSES: readonly (readonly [index: number, name: keyof typeof FuseV1Options, on: boolean])[] =
  [
    [0, "RunAsNode", false],
    [1, "EnableCookieEncryption", true],
    [2, "EnableNodeOptionsEnvironmentVariable", false],
    [3, "EnableNodeCliInspectArguments", false],
    [4, "EnableEmbeddedAsarIntegrityValidation", true],
    [5, "OnlyLoadAppFromAsar", true],
    // Electron's default, which the app leaves.
    [6, "LoadBrowserProcessSpecificV8Snapshot", false],
    // No page loads from file:// (#652, S5).
    [7, "GrantFileProtocolExtraPrivileges", false],
    // Electron's default, which the app leaves: WebAssembly's bounds checked by V8's trap handlers.
    [8, "WasmTrapHandlers", true],
  ];

test("is fused as architecture §3 requires, read from the packaged executable (S15, #655)", async () => {
  test.skip(executable === undefined, "Linux is not a release target");
  if (executable === undefined) return;
  const wire: Readonly<Record<string, unknown>> = await getCurrentFuseWire(executable);
  // Each by name, so a failure says which fuse is wrong.
  expect(Object.fromEntries(FUSES.map(([index, name]) => [name, wire[index]]))).toEqual(
    Object.fromEntries(
      FUSES.map(([, name, on]) => [name, on ? FuseState.ENABLE : FuseState.DISABLE]),
    ),
  );
  // No fuse beyond those: the wire's fuses are numbered.
  expect(Object.keys(wire).filter((key) => /^\d+$/.test(key))).toHaveLength(FUSES.length);
  // Each named as @electron/fuses names it, at the same place.
  for (const [index, name] of FUSES) {
    expect(FuseV1Options[name], name).toBe(index);
  }
});

/** The images in `apps/desktop/build/icon.ico`, each a PNG (`pnpm app-icons`). */
function icoImages(): Buffer[] {
  const ico = readFileSync(join(iconsDir, "icon.ico"));
  return Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
    const at = 6 + 16 * index;
    const offset = ico.readUInt32LE(at + 12);
    return ico.subarray(offset, offset + ico.readUInt32LE(at + 8));
  });
}

test("carries Webforge's icon: in the executable on Windows, in the bundle on macOS (#454)", () => {
  const dir = resourcesDir();
  test.skip(executable === undefined || dir === undefined, "Linux is not a release target");
  if (executable === undefined || dir === undefined) return;
  if (process.platform === "darwin") {
    // The bundle's icon, in place of Electron's own: the Dock, Finder and the DMG show it.
    const ours = readFileSync(join(iconsDir, "icon.icns"));
    const icns = readdirSync(dir).filter((file) => file.endsWith(".icns"));
    expect(icns.map((file) => readFileSync(join(dir, file)).equals(ours))).toContain(true);
  } else {
    // electron-builder writes the .ico's images into the executable's resources as they are, so
    // each one is in it: the taskbar, the window, Explorer and the installer show them.
    const exe = readFileSync(executable);
    for (const png of icoImages()) expect(exe.includes(png)).toBe(true);
  }
});

test("ships main's build on React's production build, from app.asar (#2539)", () => {
  const dir = resourcesDir();
  test.skip(dir === undefined, "Linux is not a release target");
  if (dir === undefined) return;
  const archive = join(dir, "app.asar");
  // Every file of main's build: the export worker's React, and immer's and PostCSS's chunks.
  const main = listPackage(archive, { isPack: false })
    .map((file) => file.replace(/^[\\/]/, ""))
    .filter((file) => /^out[\\/]main[\\/].+\.js$/.test(file));
  expect(main).toContain(join("out", "main", "export-worker.js"));
  // The component compiler's: the process's own, and the thread's, which it loads by name.
  expect(main).toContain(join("out", "main", "component-compiler.js"));
  expect(main.filter((file) => /component-compiler-thread-[^\\/]+\.js$/.test(file))).toHaveLength(
    1,
  );
  // The type check's too, with the texts TypeScript knows in it: it reads nothing from the disk (#2167).
  expect(main).toContain(join("out", "main", "type-check.js"));
  const types = main.filter((file) => /type-check-thread-[^\\/]+\.js$/.test(file));
  expect(types).toHaveLength(1);
  const texts = extractFile(archive, types[0] ?? "").toString("utf8");
  for (const path of ["/lib/lib.es5.d.ts", "/react/index.d.ts", "/component/contract.d.ts"]) {
    expect(texts).toContain(path);
  }
  // With the page of the hidden view that draws a site's own components, which holds React's own.
  const scripts = [...main, join("out", "preload", "component-view.cjs")].map((file) => ({
    file,
    code: extractFile(archive, file).toString("utf8"),
  }));
  expect(reactDevelopmentFiles(scripts)).toEqual([]);
});

test("ships nothing of Copilot's runtime or its SDK yet (6.37c)", () => {
  const dir = resourcesDir();
  test.skip(dir === undefined, "Linux is not a release target");
  if (dir === undefined) return;
  // 6.37e ships them, with Copilot offered. Until then neither is in the installer.
  const inside = listPackage(join(dir, "app.asar"), { isPack: false });
  const beside = readdirSync(dir, { recursive: true, encoding: "utf8" });
  expect(
    [...inside, ...beside].filter((file) => /copilot-(sdk|runtime\b)|koffi/.test(file)),
  ).toEqual([]);
});

test("ships every catalogue font beside app.asar, byte for byte, within the font budget (2.2)", () => {
  const dir = resourcesDir();
  test.skip(dir === undefined, "Linux is not a release target");
  if (dir === undefined) return;
  let total = 0;
  for (const file of FONT_CATALOGUE.flatMap((font) => font.files)) {
    const data = readFileSync(join(dir, "fonts", file.file));
    expect(createHash("sha256").update(data).digest("hex"), file.file).toBe(file.sha256);
    total += data.byteLength;
  }
  expect(total).toBeLessThanOrEqual(FONT_BUDGET_BYTES);
});

test("ships the third-party notices beside app.asar, and Chromium's licences where it reads them (5.3)", () => {
  const dir = resourcesDir();
  test.skip(dir === undefined, "Linux is not a release target");
  if (dir === undefined) return;
  const { packages } = JSON.parse(readFileSync(join(dir, "notices", "notices.json"), "utf8")) as {
    packages: { name: string; licence: string }[];
  };
  const names = new Set(packages.map(({ name }) => name));
  for (const name of [
    "react",
    "typescript",
    "@types/react",
    "csstype",
    "better-sqlite3",
    "ssh2",
    "electron",
    ...FONT_CATALOGUE.map((font) => font.package),
  ]) {
    expect(names.has(name), name).toBe(true);
  }
  expect(readFileSync(join(dir, "notices", "THIRD_PARTY_NOTICES.txt"), "utf8")).toContain(
    "better-sqlite3",
  );
  // Where the main process looks (licences.ts): beside the program on Windows, where
  // electron-builder leaves it, and in a Mac app's Resources, where its afterExtract hook copies it.
  const chromium =
    process.platform === "darwin"
      ? join(dir, "LICENSES.chromium.html")
      : join(dir, "..", "LICENSES.chromium.html");
  expect(existsSync(chromium)).toBe(true);
});

test("the packaged app opens a .wforge passed on the command line", async () => {
  test.skip(executable === undefined, "Packaged builds exist for Windows and macOS only");
  if (executable === undefined) {
    return;
  }
  expect(existsSync(executable), `Missing ${executable}: run pnpm e2e:packaged`).toBe(true);
  const path = join(siteDir, "Packaged check.wforge");
  writeSite(path, { name: "Packaged check", build: () => undefined });

  const app = await startOverCdp(executable, userData, [path], {
    WEBFORGE_E2E_DIALOGS: dialogAnswers,
  });
  ({ child, browser } = app);
  page = await appWindow(app);
  // Fully loaded, so a later load event is a reload.
  await page.waitForLoadState("load");

  // The main process opened the file at start-up (P1), so better-sqlite3 loaded from
  // app.asar.unpacked inside the packaged, fused app.
  expect(await currentProject(page)).toEqual(summary("Packaged check"));
});

test("a .wforge double-clicked while the app runs opens in the running window (1.8)", async () => {
  test.skip(executable === undefined || child === undefined, "Needs the running packaged app");
  if (executable === undefined) {
    return;
  }
  const path = join(siteDir, "Handed over.wforge");
  writeSite(path, { name: "Handed over", build: () => undefined });

  // As Explorer or Finder starts it: just the file. It hands the file over and quits.
  const reloaded = page.waitForEvent("load");
  const second = spawn(executable, [path, `--user-data-dir=${userData}`], { stdio: "ignore" });
  const [code] = (await once(second, "exit")) as [number | null];
  await reloaded;

  expect(code).toBe(0);
  expect(browser?.contexts().flatMap((context) => context.pages())).toHaveLength(1);
  // The reloaded renderer may still be starting.
  await expect(async () => {
    expect(await currentProject(page)).toEqual(summary("Handed over"));
  }).toPass();
});

test("answers the native file dialogs from the test's file in e2e builds (ADR 0005)", async () => {
  test.skip(child === undefined, "Needs the running packaged app");
  const path = join(siteDir, "From the dialog.wforge");
  writeFileSync(dialogAnswers, JSON.stringify({ save: path }));

  const result = await page.evaluate(() =>
    (window as unknown as { webforge: { project: ProjectApi } }).webforge.project.create({
      name: "From the dialog",
      theme: "light",
    }),
  );

  expect(result).toEqual({ status: "opened", project: summary("From the dialog") });
  expect(existsSync(path)).toBe(true);
  // The window starts over with the site, as the editor's New Site does once it's open: later tests
  // work on it, never on the one before, whose saves main now refuses.
  await page.reload();
});

test("ships the templates beside app.asar, and New Site lists them (2.14a)", async () => {
  test.skip(child === undefined, "Needs the running packaged app");
  const dir = resourcesDir();
  if (dir !== undefined) {
    expect(existsSync(join(dir, "templates", "cafe", "template.json"))).toBe(true);
    // New Site makes the Blank template when no template is chosen (2.15c).
    expect(existsSync(join(dir, "templates", "blank", "template.json"))).toBe(true);
  }

  const listed = await page.evaluate(() =>
    (
      window as unknown as { webforge: { templates: { list(): Promise<{ id: string }[]> } } }
    ).webforge.templates.list(),
  );

  // Every template but Blank, which New Site offers on its own (2.15c).
  expect(listed.map((template) => template.id)).toEqual(
    TEMPLATE_IDS.filter((id) => id !== BLANK_TEMPLATE_ID),
  );
});

test("ships the bridge beside app.asar, which Node.js starts as Claude Desktop does (4.9, ADR 0021)", async () => {
  const dir = resourcesDir();
  test.skip(dir === undefined, "Linux is not a release target");
  if (dir === undefined) return;
  const bridge = join(dir, "bridge", "webforge-bridge.mjs");
  expect(existsSync(bridge)).toBe(true);

  // Without its extension's settings, it exits 1 and says nothing: Node.js loaded it whole (a file
  // that didn't load would say why on stderr).
  // Nor the test runner's colour settings, which Node.js warns about when both are set.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith("WEBFORGE_") && name !== "FORCE_COLOR" && name !== "NO_COLOR",
    ),
  );
  const run = spawn(process.execPath, [bridge], { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  run.stdout?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  run.stderr?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  const [code] = (await once(run, "exit")) as [number | null];
  expect({ code, output }).toEqual({ code: 1, output: "" });
});

test("opens the Help window from app.asar, with its pages and its own preload (5.4b)", async () => {
  test.skip(child === undefined || browser === undefined, "Needs the running packaged app");
  const context = browser?.contexts()[0];
  if (context === undefined) return;
  const opened = context.waitForEvent("page");
  await page.evaluate(() =>
    (
      window as unknown as { webforge: { help: { open(target: object): Promise<boolean> } } }
    ).webforge.help.open({ page: "export" }),
  );
  const help = await opened;
  // From the app's own scheme, as the editor is (#652, S33).
  expect(help.url()).toMatch(/^webforge-app:\/\/editor\/help\.html\?page=export/);
  await expect(help.getByRole("heading", { level: 1, name: "Export" })).toBeVisible();
  // Its own small API, not the editor's.
  expect(
    await help.evaluate(() => [
      typeof (window as { webforge?: unknown }).webforge,
      typeof (window as { webforgeHelp?: unknown }).webforgeHelp,
    ]),
  ).toEqual(["undefined", "object"]);
  await help.close();
});

test("loads the editor from webforge-app://, from which no file of the computer's is read (#652, S5)", async () => {
  test.skip(child === undefined || browser === undefined, "Needs the running packaged app");
  const dir = resourcesDir();
  test.skip(dir === undefined, "Linux is not a release target");
  if (dir === undefined) return;
  // With the person's theme, for the start-up screen (#887): the computer's for a new install,
  // which follows it (#1169), as the editor shows it.
  const shown = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(["dark", "light"]).toContain(shown);
  expect(page.url()).toBe(`webforge-app://editor/index.html?theme=${shown}`);
  // A file that is there: the notices beside app.asar.
  const file = pathToFileURL(join(dir, "notices", "notices.json")).href;
  const read = await page.evaluate(async (url) => {
    try {
      return `read: ${(await fetch(url)).status}`;
    } catch {
      return "refused";
    }
  }, file);
  expect(read).toBe("refused");
});

test("signs in over SFTP with ssh2's JavaScript, no native module to rebuild (4.3, ADR 0006)", async () => {
  test.skip(child === undefined, "Needs the running packaged app");
  const server = await startSftpServer({ user: "baker", password: "test-only-password" });
  try {
    // The host's key first, as the destination form trusts it, then Test connection with it.
    const result = await page.evaluate(async (port) => {
      const { publish } = (window as unknown as { webforge: { publish: PublishApi } }).webforge;
      const read = await publish.readHostKey("127.0.0.1", port);
      if (read.status !== "read") return read;
      return publish.testConnection(
        {
          protocol: "sftp",
          host: "127.0.0.1",
          port,
          user: "baker",
          folder: "/site",
          signIn: "password",
        },
        { password: "test-only-password" },
        // Trusted on this computer, never in the site's file (S2).
        { hostKey: read.hostKey },
      );
    }, server.port);

    expect(result).toEqual({ ok: true });
  } finally {
    await server.stop();
  }
  // No native module of ssh2's ships: no crypto binding, built or not, and no cpu-features.
  const dir = resourcesDir();
  if (dir !== undefined) {
    const unpacked = join(dir, "app.asar.unpacked", "node_modules");
    const ssh2Files = existsSync(join(unpacked, "ssh2"))
      ? readdirSync(join(unpacked, "ssh2"), { recursive: true, encoding: "utf8" })
      : [];
    expect(ssh2Files.filter((file) => /\.node$|binding\.gyp$/.test(file))).toEqual([]);
    expect(existsSync(join(unpacked, "cpu-features"))).toBe(false);
  }
});

test("draws a site's own component from app.asar, and logs nothing it says (6.23)", async () => {
  test.skip(child === undefined, "Needs the running packaged app");
  const marker = "packaged-component-says";
  const render = "return <h2 id={useId()}>{title}<RichText value={blurb} /></h2>;";
  const card = ownComponent(render);
  // Not more: this test's DevTools copies each line, which takes main far longer than the draw.
  const loud = ownComponent(
    render,
    `for (let line = 0; line < 2_000; line += 1) console.log("${marker}", line);`,
  );
  // What a component can tell of its view's settings (S15): main is closed to this test.
  const probe = ownComponent(
    // Nothing in it that HTML escapes.
    "return btoa(JSON.stringify(found));",
    `const own = globalThis as any;
    const found: Record<string, string> = {};
    document.addEventListener("securitypolicyviolation", ({ originalPolicy }) => {
      found.policy = originalPolicy;
    });
    const attempt = (name: string, work: () => unknown) => {
      try {
        found[name] = String(work());
      } catch (error) {
        found[name] = "threw " + (error as Error).name;
      }
    };
    for (const name of ["webforge", "req" + "uire", "process"]) attempt(name, () => typeof own[name]);
    attempt("storage", () => own.localStorage);
    attempt("eval", () => own["ev" + "al"]("1"));`,
  );
  await trustSources(page, [card, loud, probe]);
  // Compiled in its process and drawn in its view, each as it's packaged.
  expect(await drawOwn(page, card, { title: "Rye" })).toEqual({
    status: "drawn",
    html: expect.stringMatching(
      /^<h2 id="[^"]+">Rye<div data-wf-field="blurb" class="[^"]*contents[^"]*"><\/div><\/h2>$/,
    ),
  });
  expect(await drawOwn(page, loud)).toMatchObject({ status: "drawn" });
  // The page hears of its policy a moment after it refused something.
  let found: Record<string, string> = {};
  let asked = 0;
  await expect
    .poll(async () => {
      asked += 1;
      const { html = "" } = await drawOwn(page, probe, { title: String(asked) });
      found = JSON.parse(Buffer.from(html, "base64").toString("utf8") || "{}");
      return Object.keys(found);
    })
    .toContain("policy");
  const { policy = "", ...reached } = found;
  expect(reached).toEqual({
    webforge: "undefined",
    require: "undefined",
    process: "undefined",
    storage: "threw SecurityError",
    eval: "threw EvalError",
  });
  for (const rule of [
    "default-src 'none'",
    "script-src 'self'",
    "connect-src 'self'",
    "img-src data:",
    "worker-src 'none'",
    "frame-src 'none'",
    "sandbox allow-scripts",
  ]) {
    expect(policy.split("; ")).toContain(rule);
  }
  const log = mainLogPath(userData);
  // Main may have had nothing to log at all: then there's no file.
  if (log !== undefined && existsSync(log)) {
    expect(readFileSync(log, "utf8")).not.toContain(marker);
  }
  // The view is still open for the test below, which quits with it.
});

test("makes a WebP added to Media a JPEG, with the page it ships for that (#2861)", async () => {
  test.skip(child === undefined, "Needs the running packaged app");

  const added = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(60, 40);
    canvas.getContext("2d")?.fillRect(0, 0, 60, 40);
    const webp = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
    const { project, media } = (
      window as unknown as {
        webforge: { media: MediaImport } & {
          project: { getCurrent(): Promise<{ sessionId: string } | null> };
        };
      }
    ).webforge;
    return media.import((await project.getCurrent())?.sessionId ?? "", crypto.randomUUID(), [
      { fileName: "Bread.webp", data: new Uint8Array(await webp.arrayBuffer()) },
    ]);
  });

  expect(added).toMatchObject({
    status: "imported",
    items: [{ fileName: "Bread.jpg", mimeType: "image/jpeg", width: 60, height: 40 }],
    changed: [{ fileName: "Bread.webp", type: "image/jpeg" }],
  });
});

// Last: it quits the app.
test("leaves no copied images in the user's data once it has quit (R13d)", async () => {
  test.skip(child === undefined, "Needs the running packaged app");
  const running = child;
  if (running === undefined) return;
  // As a copy keeps an image's bytes for pasting into another site (1.25).
  const kept = join(userData, "clipboard");
  mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, "a".repeat(64)), "bytes");

  // The site the edit goes in: the one the dialog test made, and the window started over with.
  expect(await currentProject(page)).toEqual(summary("From the dialog"));
  const heading = page
    .frameLocator(CANVAS_FRAME)
    .locator(".site-heading [contenteditable]")
    .first();
  const exited = once(running, "exit");
  // The edit is in the file only if the close's own save wrote it, never autosave's, 2 s after
  // the last key (IDLE_MS): the close is made ready first, and asked for by IDLE_MS - 500 ms after
  // the last key. A runner too slow for that spoils a try, which leaves the app open, and up to
  // three are made (anti-pattern 19: no bound on the test's pass).
  const tries: string[] = [];
  let typed: string | undefined;
  for (let attempt = 1; attempt <= 3 && typed === undefined; attempt++) {
    await expect(saveStatus(page)).toHaveText("Saved", { timeout: 30_000 });
    const closing = await prepareCloseAsAPerson(running);
    try {
      const text = ` today ${attempt}`;
      await heading.hover();
      await heading.click();
      await placeCaret(heading, "end");
      await page.keyboard.type(text);
      const typedAt = Date.now();
      await expect(heading).toHaveText(new RegExp(`${text}$`));
      // The edit has reached the site, and isn't saved yet.
      await expect(saveStatus(page)).toHaveAttribute("data-status", "unsaved");

      // Closed as the person closes it, so Webforge saves the edit (#2433) and quits through
      // will-quit, not a kill.
      const askedAt = Date.now();
      const how = await closing.close(typedAt + IDLE_MS - 500);
      tries.push(`try ${attempt}: asked ${askedAt - typedAt} ms after the last key, ${how}`);
      if (how === "posted") typed = text;
    } finally {
      closing.dispose();
    }
  }
  if (typed === undefined) {
    throw new Error(`no try closed before autosave's own save: ${tries.join("; ")}`);
  }
  const [code] = (await exited) as [number | null];

  expect(code).toBe(0);
  const site = ProjectStore.open(join(siteDir, "From the dialog.wforge"), { readOnly: true });
  try {
    expect(
      JSON.stringify(site.readSite()),
      `the site, as its close saved it (${tries.join("; ")})`,
    ).toContain(typed);
  } finally {
    site.close();
  }
  expect(existsSync(kept)).toBe(false);
});
