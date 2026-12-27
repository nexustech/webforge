import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { desktopDir, mainBuildScripts } from "./launch.js";
import { reactDevelopmentFiles } from "./react-build.js";

// What the main process loads before it can make a window (#892, architecture §10's cold start):
// the built entry and every chunk it imports statically, which all load and compile before main's
// first line runs. The export's tools run in the export worker, and publishing's, the MCP server's
// and Site Check's load when first used (`import()`). One static import from a package's index can
// bring them all back (5 MB, 1.1–2 s of every start-up), so this fails before that ships.

/**
 * The most main's static graph may weigh: 1.42 MB when this was written, after #892 (6.2 MB
 * before). Raise it for something main needs at start-up, never for something it could load later.
 * 1.51 MB with the assistant's IPC contract (6.9a), whose schemas check every call to the handlers
 * main registers as it starts. 1.57 MB once the site components' words left main's catalogue
 * (#1150), with 2% to spare. 1.60 MB with a button's missing link (#1256): Site Check's words for
 * it, in the English strings main holds from the start for `t()`, and the model's `hasLink`, in
 * the model's chunk main loads at start; again with 2% to spare. 1.65 MB with Help › Diagnostics…
 * (5.41): its IPC calls, which main registers as it starts, and its window's words, in the English
 * strings main holds for `t()`; what it does is loaded when first used, with 1% to spare. 1.46 MB
 * once main reads its own strings only (#1317), not the editor's whole catalogue, with 2% to spare.
 * 1.49 MB with the logo for dark backgrounds (HH-2): its setting and site format 22's migration,
 * in the model's chunk main reads site files with, and its export warning in the IPC contract;
 * again with 2% to spare. 1.53 MB with file format 3 (#1484, #1494): its schema and migration in
 * storage, which main opens site files with, a version's own name and whether it's kept in the
 * site's ZIP, and `versions:update` in the IPC contract; with 2% to spare. Since #2207 main's
 * build leaves out JSDoc (licence comments and annotations stay), which took the graph from
 * 1,554,282 bytes to 1,155,885. 1.18 MB from then (8 Dec 2026, owner: tightened after #2207
 * dropped JSDoc): 1,156,398 bytes on `main` once #1991's walker merged (#2201), with 2% to spare.
 * 1.168 MB once Netlify's calls and the zip of Claude Desktop's extension load at their first use
 * (#2884): 1,141,635 bytes, and about 3,170 for PRs 2898 and 2900, again with 2% to spare.
 * 1.108 MB once the assistant's service does too (#2884): 1,086,012 bytes, with 2% to spare.
 */
const BUDGET_BYTES = 1_107_700;

/** Packages only the export worker, a publish, the MCP server or Site Check needs. */
const NOT_AT_START = [
  "react",
  "react-dom",
  "terser",
  "tailwindcss",
  "clean-css",
  "lucide-static",
  "js-beautify",
  "postcss",
  "html-minifier-terser",
  "sanitize-html",
  "@jsquash/jpeg",
  "@jsquash/png",
  "@jsquash/webp",
  "basic-ftp",
  "ssh2",
  "@modelcontextprotocol/sdk",
  "@microsoft/copilot-sdk",
] as const;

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

/** The package a module of the bundle came from, by its `// …/node_modules/<package>/…` comment. */
const BUNDLED_MODULE = /^\/\/ .*node_modules\/((?:@[^/\s]+\/)?[^/\s]+)\//gm;

/** Which of {@link AT_FIRST_USE} are in `code`, each by its module's comment. */
const atFirstUseIn = (code: string) => {
  const modules = [...code.matchAll(/^\/\/ (\S+\.\w+)$/gm)].map(([, path = ""]) => `/${path}`);
  return AT_FIRST_USE.filter((name) => modules.some((path) => path.endsWith(`/${name}`)));
};

type StaticGraph = {
  /** The bytes of every file loaded, by its path in `out/main`. */
  readonly files: ReadonlyMap<string, number>;
  /** Every package bundled into those files, or imported from `node_modules` by them. */
  readonly packages: ReadonlySet<string>;
  /** The first of the site components' own strings in those files, if any. */
  readonly componentString: string | undefined;
  /** The first of the editor's own strings in those files, if any. */
  readonly editorString: string | undefined;
};

/** `out/main/index.js` and every file it imports statically, with the packages in them. */
function staticGraph(): StaticGraph {
  const root = join(desktopDir, "out/main");
  const files = new Map<string, number>();
  const packages = new Set<string>();
  let componentString: string | undefined;
  let editorString: string | undefined;
  const waiting = ["index.js"];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (files.has(file)) continue;
    const code = readFileSync(join(root, file), "utf8");
    files.set(file, Buffer.byteLength(code));
    componentString ??= COMPONENT_STRING.exec(code)?.[0];
    editorString ??= EDITOR_STRING.exec(code)?.[0];
    for (const [, target = ""] of code.matchAll(STATIC_IMPORT)) {
      if (target.startsWith(".")) waiting.push(normalize(join(dirname(file), target)));
      else if (!target.startsWith("node:")) packages.add(packageOf(target));
    }
    for (const [, name = ""] of code.matchAll(BUNDLED_MODULE)) packages.add(name);
  }
  return { files, packages, componentString, editorString };
}

/** The package `specifier` names: `ssh2`, `@modelcontextprotocol/sdk`. */
function packageOf(specifier: string): string {
  const parts = specifier.split("/");
  return (specifier.startsWith("@") ? parts.slice(0, 2) : parts.slice(0, 1)).join("/");
}

test("main's start-up loads none of the export's tools, within its budget (#892)", () => {
  const { files, packages, componentString, editorString } = staticGraph();
  const bytes = [...files.values()].reduce((sum, size) => sum + size, 0);
  console.log(`Main's static graph: ${files.size} files, ${bytes} bytes`);

  expect(NOT_AT_START.filter((name) => packages.has(name))).toEqual([]);
  expect(componentString, "the site components' strings, at main's start-up").toBeUndefined();
  expect(editorString, "the editor's own strings, at main's start-up").toBeUndefined();
  expect(bytes).toBeLessThanOrEqual(BUDGET_BYTES);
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
