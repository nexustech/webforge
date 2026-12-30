import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { reportOverBudget } from "./budget.js";
import { desktopDir, mainBuildScripts } from "./launch.js";
import { reactDevelopmentFiles } from "./react-build.js";

// What the main process loads before it can make a window (#892, architecture §10's cold start):
// the built entry and every chunk it imports statically, which all load and compile before main's
// first line runs. The export's tools run in the export worker, and publishing's, the MCP server's
// and Site Check's load when first used (`import()`). One static import from a package's index can
// bring them all back (5 MB, 1.1–2 s of every start-up), so this fails before that ships: what may
// load is named, package by package, and the total has a limit with room for ordinary changes.

/**
 * The most main's static graph may weigh, with about 100 KB of room over what it weighs (#2991,
 * product owner, 27 Dec 2026): 1,105,783 bytes with PR 2985. 10 KB is about 1 ms of a start-up, by
 * an estimate, and the 2% of room it had until then was used up by ordinary changes in a day. It
 * catches what the list below can't: one large addition to a package already on it, or a long creep.
 *
 * The Monday look back reads the size (`docs/weekly-look-back.md`) and sets this again, after a
 * large saving too, always about 100 KB over. A PR that meets it in between, with every package on
 * the list and code main needs as it starts, raises it itself to about 100 KB over its own size, and
 * says so in its description. It doesn't rearrange code to fit.
 *
 * Its history: 6.2 MB before #892 and 1.42 MB after; 1.46 MB once main read its own strings only
 * (#1317); 1.16 MB without JSDoc (#2207); 1.09 MB once the assistant's service and Netlify's calls
 * loaded at their first use (#2884).
 */
const BUDGET_BYTES = 1_200_000;

/** From this size a run says how near the limit is, and passes: a second chance before it's met. */
const NOTED_BYTES = BUDGET_BYTES - 50_000;

/**
 * The packages main may load as it starts, npm's and Webforge's own, each with what needs it before
 * the window. Any other fails: load it at its first use (`firstUse` in
 * `apps/desktop/src/main/first-use.ts`), or add it here with the reason.
 *
 * It's named in nearly every case, not all. The bundler drops a module's path comment when it drops
 * the module's first statement (a constant it inlined, say), and that module then counts with the
 * one before it. So a small package can load unnamed, another of the package's own may be named in
 * its place, and the sizes by package are approximate. The total is exact, and catches anything
 * large. If something real is ever missed, take the modules from the bundler in a build plugin.
 */
const ALLOWED_AT_START: Readonly<Record<string, string>> = {
  "apps/desktop": "main's own code",
  electron: "the app itself",
  "better-sqlite3": "a site's file, opened before the window",
  "electron-log": "the log file, written from main's first line",
  zod: "the schemas that check every call between the window and main",
  // Its browser build. Its Node build, which only zips Claude Desktop's extension, is another file
  // of the same package, and loads late (`AT_FIRST_USE`).
  fflate: "a site's ZIP, read and written by the storage package main opens sites with",
  "@webforge/errors": "the errors main logs by their code",
  "@webforge/i18n": "main's own strings, for its menus and dialogs",
  "@webforge/mcp-bridge": "the names the AI apps' extension reads, which main keeps up to date",
  "@webforge/model": "the site's schemas and migrations",
  // Their light entries only. Either's index brings packages that aren't here, and fails by those.
  "@webforge/pipeline": "`/light`: the hash trusted code is known by, and the preview's stylesheet",
  "@webforge/publish":
    "`/codes` and `/error`: the failures the calls' schemas name; `/ports`: the preview's server",
  "@webforge/storage": "a site's file",
  "@webforge/templates": "the templates' ids, which the calls' schemas name, and New Site",
  "@webforge/themes": "the theme's schemas and presets, and the list of fonts, the largest part",
};

/**
 * The most of the graph that may be in no package: what comes before a file's first path comment,
 * its imports mostly, and the bundler's own runtime. It was 2.2% on 27 Dec 2026. Past this, a file
 * starts with a large module that has no comment, or the bundler no longer writes them: either way a
 * new package could load unseen. A module without one later in a file isn't seen here.
 */
const MOST_UNNAMED = 0.04;

/**
 * What loads at its first use, by the path the bundle's own comments give it: each must be in main's
 * build, so one renamed or moved can't pass by not being found, and outside what loads at start-up,
 * where one static import would bring it back unseen under the budget (#2884).
 * `preview/page-capture.ts` loads late too, but the build gives it no such comment.
 */
const AT_FIRST_USE = [
  // Netlify's calls and client.
  "src/main/publish/netlify-auth.ts",
  "src/main/publish/netlify-calls.ts",
  "packages/publish/src/netlify.ts",
  "packages/publish/src/netlify-sign-in.ts",
  // What zips Claude Desktop's extension.
  "node_modules/fflate/esm/index.mjs",
  // The hidden view that draws a site's own components (PR 2883), and the preview's live reload
  // (PR 2874).
  "src/main/component-view/drawing-in-views.ts",
  // The check of one before it's added, and the values it's drawn with (#2166).
  "src/main/component-view/component-check.ts",
  "packages/site-components/src/tried-values.ts",
  // What a build has them draw, and what a publish draws and checks first (#2163).
  "src/main/component-view/site-drawings.ts",
  "src/main/publish/publish-steps.ts",
  "src/main/preview/preview-live-reload.ts",
  "src/main/media/media-import.ts",
  "src/main/diagnostics/report-problem.ts",
  // The assistant's service, OpenRouter's sign-in and what they ask of a model's server.
  "src/main/assistant/assistant-part.ts",
  "src/main/assistant/assistant-providers.ts",
  "src/main/assistant/assistant-service.ts",
  "src/main/assistant/openrouter-sign-in.ts",
  "src/main/assistant/assistant-loop.ts",
  "src/main/assistant/drafts.ts",
  "src/main/ai-apps/mcp-server.ts",
] as const;

/**
 * A key of the site components' own strings (`@webforge/i18n/components`): their fields' words,
 * there and nowhere else, which main never shows, so its start-up never loads them (#1150).
 */
const COMPONENT_STRING = /"field\.[\w.-]+"/;

/**
 * A key of the editor's own strings that main never shows: Theme Studio's. Main reads its own
 * catalogue, `@webforge/i18n/main`, so its start-up loads none of them (#1317).
 */
const EDITOR_STRING = /"theme\.studio\.[\w.-]+"/;

/** A static import's target, relative (a chunk) or bare (a package), at the start of a line. */
const STATIC_IMPORT = /^import\s(?:[^;]*?\sfrom\s*)?"([^"]+)"/gm;

/** A module of the bundle, by the path the bundler's own comment gives it. */
const MODULE_PATH = /^\/\/ (\S+\/\S+)$/gm;

/** In {@link StaticGraph.packages}, what has no path comment before it, and {@link RUNTIME}. */
const UNNAMED = "(no path)";

/** The bundler's own helpers, the one path that is no file's. */
const RUNTIME = "\\0rolldown/runtime.js";

/**
 * The package the module at `path` is in: an npm one, Webforge's own, or the app itself. Any other
 * path is its own name, so it isn't in {@link ALLOWED_AT_START} and fails.
 */
function packageAt(path: string): string {
  const [, npm] = /.*\bnode_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path) ?? [];
  if (npm !== undefined) return npm;
  const [, own] = /^(?:\.\.\/)+packages\/([^/]+)\//.exec(path) ?? [];
  if (own !== undefined) return `@webforge/${own}`;
  return path.startsWith("src/") ? "apps/desktop" : path === RUNTIME ? UNNAMED : path;
}

/** Which of {@link AT_FIRST_USE} are in `code`, each by its module's comment. */
const atFirstUseIn = (code: string) => {
  const modules = [...code.matchAll(MODULE_PATH)].map(([, path = ""]) => `/${path}`);
  return AT_FIRST_USE.filter((name) => modules.some((path) => path.endsWith(`/${name}`)));
};

type StaticGraph = {
  /** Every file loaded, by its path in `out/main`. */
  readonly files: ReadonlySet<string>;
  /**
   * The bytes of every package bundled into those files, with {@link UNNAMED}'s: together, all
   * they weigh. Approximate for each ({@link ALLOWED_AT_START}). One they import from
   * `node_modules` has 0: it loads as well, but isn't in the build.
   */
  readonly packages: ReadonlyMap<string, number>;
  /** The first of the site components' own strings in those files, if any. */
  readonly componentString: string | undefined;
  /** The first of the editor's own strings in those files, if any. */
  readonly editorString: string | undefined;
};

/** `out/main/index.js` and every file it imports statically, with the packages in them. */
function staticGraph(): StaticGraph {
  const root = join(desktopDir, "out/main");
  const files = new Set<string>();
  const packages = new Map<string, number>();
  const weigh = (name: string, text: string) =>
    packages.set(name, (packages.get(name) ?? 0) + Buffer.byteLength(text));
  let componentString: string | undefined;
  let editorString: string | undefined;
  const waiting = ["index.js"];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (files.has(file)) continue;
    const code = readFileSync(join(root, file), "utf8");
    files.add(file);
    componentString ??= COMPONENT_STRING.exec(code)?.[0];
    editorString ??= EDITOR_STRING.exec(code)?.[0];
    for (const [, target = ""] of code.matchAll(STATIC_IMPORT)) {
      if (target.startsWith(".")) waiting.push(normalize(join(dirname(file), target)));
      else if (!target.startsWith("node:")) weigh(packageOf(target), "");
    }
    let name = UNNAMED;
    let from = 0;
    for (const { 1: path = "", index } of code.matchAll(MODULE_PATH)) {
      weigh(name, code.slice(from, index));
      name = packageAt(path);
      from = index;
    }
    weigh(name, code.slice(from));
  }
  return { files, packages, componentString, editorString };
}

/** The package `specifier` names: `ssh2`, `@modelcontextprotocol/sdk`. */
function packageOf(specifier: string): string {
  const parts = specifier.split("/");
  return (specifier.startsWith("@") ? parts.slice(0, 2) : parts.slice(0, 1)).join("/");
}

test("main's start-up loads only the packages it may, within its limit (#892, #2991)", () => {
  const { files, packages, componentString, editorString } = staticGraph();
  const bytes = [...packages.values()].reduce((sum, weight) => sum + weight, 0);
  const size = `Main's static graph: ${files.size} files, ${bytes} bytes`;
  console.log(size);
  const byPackage = [...packages]
    .sort(([, a], [, b]) => b - a)
    .map(([name, weight]) => `${String(weight).padStart(9)} ${name}`)
    .join("\n");

  // First: with the path comments gone, the two checks after it name the wrong thing.
  expect
    .soft(
      (packages.get(UNNAMED) ?? 0) / bytes,
      "The share of main's start-up in no package: a file starts with a large module that has no path comment, or the bundler no longer writes them, so a package could load unseen",
    )
    .toBeLessThanOrEqual(MOST_UNNAMED);
  const loaded = [...packages.keys()].filter((name) => name !== UNNAMED);
  expect
    .soft(
      loaded.filter((name) => !Object.hasOwn(ALLOWED_AT_START, name)),
      "Main loads these as it starts, and they aren't in ALLOWED_AT_START. Load each at its first use (`firstUse`), or add it there with what needs it before the window. One named by a path is in no package this check knows. Another package may have come with them unnamed: see ALLOWED_AT_START's comment",
    )
    .toEqual([]);
  expect
    .soft(
      Object.keys(ALLOWED_AT_START).filter((name) => !packages.has(name)),
      "In ALLOWED_AT_START, but main no longer loads them as it starts: take them out",
    )
    .toEqual([]);
  expect.soft(componentString, "the site components' strings, at main's start-up").toBeUndefined();
  expect.soft(editorString, "the editor's own strings, at main's start-up").toBeUndefined();
  if (bytes >= NOTED_BYTES && bytes <= BUDGET_BYTES) {
    reportOverBudget(
      `${size}, under its limit of ${BUDGET_BYTES}, which the Monday look back sets again\n${byPackage}`,
      "Near its limit",
    );
  }
  expect(
    bytes,
    `${size}, over BUDGET_BYTES. If main needs all of it before the window, raise the limit to about 100 KB over this size and say so in the pull request; don't rearrange code to fit. By package, roughly (a module with no path comment counts with the one before it):\n${byPackage}`,
  ).toBeLessThanOrEqual(BUDGET_BYTES);
});

test("what main loads at its first use is in its build, and not in its start-up (#2884)", () => {
  const scripts = mainBuildScripts();
  const { files } = staticGraph();
  const built = new Set(scripts.flatMap(({ code }) => atFirstUseIn(code)));
  const atStart = scripts.filter(({ file }) => files.has(file));
  expect(atStart).toHaveLength(files.size);
  expect(
    AT_FIRST_USE.filter((name) => !built.has(name)),
    "not in main's build",
  ).toEqual([]);
  expect(
    atStart.flatMap(({ code }) => atFirstUseIn(code)),
    "loaded as main starts",
  ).toEqual([]);
});

test("main's build runs React's production build, with no NODE_ENV left to read as it runs (#2539)", () => {
  // Every file of it: the export worker's React, and immer's and PostCSS's checks in the chunks.
  expect.soft(reactDevelopmentFiles(mainBuildScripts())).toEqual([]);
  const worker = join(desktopDir, "out/main/export-worker.js");

  // And it loads: a define that put in code, not a string, would throw here as the app starts it.
  const loaded = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      // What the worker posts goes to stderr: its crash handler posts an error it catches.
      "process.parentPort = { on() {}, postMessage(message) { console.error(JSON.stringify(message)); } }; await import(process.argv[1]);",
      pathToFileURL(worker).href,
    ],
    { encoding: "utf8", timeout: 30_000 },
  );
  expect(loaded.error, "the worker didn't load, or kept running").toBeUndefined();
  expect(loaded.status, loaded.stderr).toBe(0);
  expect(loaded.stderr).toBe("");
});
