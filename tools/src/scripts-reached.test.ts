import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { beforeAll, describe, expect, it } from "vitest";
import { workspacesIn } from "./check-quick.js";

// knip.jsonc lists every top-level file of tools/src as an entry, so knip checks a script's
// exports (#2686). knip never reports an entry as unused, so this test reports instead a script
// that nothing runs or imports any more but its own test.

/** The repository's root. */
const ROOT = join(import.meta.dirname, "..", "..");

/** tools/src, where the scripts are. */
const TOOLS_SRC = join(ROOT, "tools", "src");

/** The top-level files of tools/src but the tests: the scripts, and the modules beside them. */
const topLevelFiles = (): string[] =>
  readdirSync(TOOLS_SRC)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .toSorted();

/** `text` without its YAML comment lines, which can name a file without running it. */
const withoutComments = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");

/** What can run a script: each package.json script, and each workflow's and lefthook's text. */
function commands(): string[] {
  const packages = ["", "e2e", "bench", ...workspacesIn(ROOT)]
    .map((folder) => join(ROOT, folder, "package.json"))
    .filter((path) => existsSync(path));
  const scripts = packages.flatMap((path) => {
    const json: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof json !== "object" || json === null || !("scripts" in json)) return [];
    const { scripts } = json;
    if (typeof scripts !== "object" || scripts === null) return [];
    return Object.values(scripts).filter((command) => typeof command === "string");
  });
  const workflows = join(ROOT, ".github", "workflows");
  const yaml = [
    ...readdirSync(workflows)
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => join(workflows, name)),
    join(ROOT, "lefthook.yml"),
  ].map((path) => withoutComments(readFileSync(path, "utf8")));
  return [...scripts, ...yaml];
}

/** The files that only their own test reaches on purpose, and why. */
const WITHOUT_A_COMMAND: ReadonlyMap<string, string> = new Map([
  ["template-placeholder.ts", "run by hand to draw a template's placeholder photo (its header)"],
  ["stage-rollout.ts", "run by hand to promote a release to Stable (docs/releasing.md)"],
  ["public-exports.ts", "the check public-exports.test.ts runs over each package's @public tags"],
]);

/** The subpaths tools/package.json exports, as top-level file names: knip checks their exports. */
function subpathFiles(): Set<string> {
  const json: unknown = JSON.parse(readFileSync(join(ROOT, "tools", "package.json"), "utf8"));
  if (typeof json !== "object" || json === null || !("exports" in json)) return new Set();
  const { exports } = json;
  if (typeof exports !== "object" || exports === null) return new Set();
  return new Set(
    Object.values(exports)
      .filter((target) => typeof target === "string")
      .map((target) => target.replace(/^\.\/src\//, ""))
      .filter((file) => !file.includes("/")),
  );
}

/** The relative module specifiers in `code`: `from "…"`, `import "…"` and `import("…")`. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;

/**
 * The top-level files of tools/src that a module under it imports. A file's own test doesn't
 * count: a script whose command was removed would still be tested, and still be dead.
 */
function importedFiles(): Set<string> {
  const imported = new Set<string>();
  const walk = (folder: string): void => {
    for (const entry of readdirSync(join(TOOLS_SRC, folder), { withFileTypes: true })) {
      const path = posix.join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts")) {
        for (const [, specifier = ""] of readFileSync(join(TOOLS_SRC, path), "utf8").matchAll(
          SPECIFIER,
        )) {
          const target = posix.join(folder, specifier).replace(/\.js$/, ".ts");
          const ownTest = path === target.replace(/\.ts$/, ".test.ts");
          if (target !== path && !ownTest && !target.includes("/")) imported.add(target);
        }
      }
    }
  };
  walk("");
  return imported;
}

/**
 * The files of `files` that none of `commands` runs (by `tools/src/<file>`), and that aren't in
 * `imported` or `subpaths`.
 */
function unreached(
  files: readonly string[],
  commands: readonly string[],
  imported: ReadonlySet<string>,
  subpaths: ReadonlySet<string>,
): string[] {
  return files.filter(
    (file) =>
      !imported.has(file) &&
      !subpaths.has(file) &&
      !commands.some((command) => command.includes(`tools/src/${file}`)),
  );
}

describe("the scripts in tools/src (#2686)", () => {
  /**
   * The files nothing runs, imports or exports, from one walk the first two tests share: it reads
   * every package.json, workflow and module, and took 4.4 s on Windows with nothing cached (#2775).
   */
  let left: string[] = [];
  beforeAll(() => {
    left = unreached(topLevelFiles(), commands(), importedFiles(), subpathFiles());
  }, scaledTestTimeout(30_000));

  it("are each run by a package.json script, a workflow or lefthook, or imported", () => {
    expect(
      left.filter((file) => !WITHOUT_A_COMMAND.has(file)),
      "nothing runs or imports these but their own test: delete them, or run each from a package.json script or a workflow",
    ).toEqual([]);
  });

  it("lists only files that still need it in WITHOUT_A_COMMAND", () => {
    expect([...WITHOUT_A_COMMAND.keys()].filter((file) => !left.includes(file))).toEqual([]);
  });

  it("reports one that nothing runs, imports or exports", () => {
    expect(
      unreached(
        ["run.ts", "imported.ts", "subpath.ts", "named-in-a-comment.ts", "dead.ts"],
        ["node tools/src/run.ts --flag", withoutComments("# tools/src/named-in-a-comment.ts")],
        new Set(["imported.ts"]),
        new Set(["subpath.ts"]),
      ),
    ).toEqual(["named-in-a-comment.ts", "dead.ts"]);
  });

  it("doesn't take a test's or a lib file's path for the script's", () => {
    expect(
      unreached(
        ["check.ts"],
        ["vitest run tools/src/check.test.ts", "node tools/src/lib/check.ts"],
        new Set(),
        new Set(),
      ),
    ).toEqual(["check.ts"]);
  });
});
