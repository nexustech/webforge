import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { trackedFiles } from "./lib/biome-plugin.js";

// Every Vitest file is type-checked (#2401): `pnpm typecheck` (`tsc -b`) follows the root
// tsconfig.json's references to tsconfig.tools.json, which takes in the Vitest files at a
// workspace's top level. One it doesn't reach (in a new top-level folder, or a `.mts`) would pass
// whatever it held, as the apps', the packages' and `bench/`'s did until #2401. One deeper than a
// top level fails here too, since no config is sure to take it in (#2427).
//
// tsc itself says which files a config takes in (`tsc --showConfig`), by its own rules: JSONC, its
// globs, `exclude` applied (#2427). It compiles nothing.

const ROOT = join(import.meta.dirname, "../..");

/** A Vitest config or setup file, at any depth. */
const ANY_VITEST_FILE = /(^|\/)vitest\.[^/]+\.[cm]?ts$/;

/**
 * A Vitest file at a workspace's top level, which tsconfig.tools.json takes in: the root's, a
 * top-level folder's (`tools/`, `bench/`), an app's or a package's (`packages/model/`). Not
 * `bench/scripts/`'s: two folders down is a top level under `apps/` and `packages/` only.
 */
const VITEST_FILE = /^(?:(?:apps|packages)\/[^/]+\/|[^/]+\/)?vitest\.[^/]+\.[cm]?ts$/;

/** What this test reads of `tsc --showConfig`'s output: the root's references, a config's files. */
const shownReferences = z.object({ references: z.array(z.object({ path: z.string() })) });
const shownFiles = z.object({ files: z.array(z.string()).min(1) });

const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin/tsc",
);

/** `config` (a path from the root) as tsc resolves it, read by `schema`. */
function showConfig<T>(config: string, schema: z.ZodType<T>): T {
  const run = spawnSync(process.execPath, [TSC, "--showConfig", "-p", config], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (run.error) throw run.error;
  if (run.status !== 0) {
    throw new Error(`tsc --showConfig -p ${config} failed: ${run.stdout}${run.stderr}`);
  }
  let printed: unknown;
  try {
    printed = JSON.parse(run.stdout);
  } catch (error) {
    throw new Error(`tsc --showConfig -p ${config} printed no JSON (has tsc changed it?)`, {
      cause: error,
    });
  }
  const shown = schema.safeParse(printed);
  if (!shown.success) {
    throw new Error(
      `tsc --showConfig -p ${config} printed a shape this test doesn't read (has tsc changed it?): ${shown.error.message}`,
    );
  }
  return shown.data;
}

/** A path as tsc prints it (`./apps/desktop/vitest.config.ts`), from the root as git has it. */
const fromRoot = (path: string) => path.replace(/^\.\//, "");

/**
 * The Vitest files deeper than a workspace's top level. tsconfig.tools.json doesn't take them in,
 * and their package's own config may not either: the desktop app's two take in no `src/vitest.*`.
 */
const deeper = (tracked: readonly string[]) =>
  tracked.filter((path) => ANY_VITEST_FILE.test(path) && !VITEST_FILE.test(path));

/** The top-level Vitest files among `tracked` that aren't among `checked`. */
const unchecked = (tracked: readonly string[], checked: readonly string[]) => {
  const inConfig = new Set(checked);
  return tracked.filter((path) => VITEST_FILE.test(path) && !inConfig.has(path));
};

describe("Vitest files are type-checked (#2401)", () => {
  const tracked = trackedFiles(ROOT);

  it("finds the Vitest files, the root's and the desktop app's among them", () => {
    const found = tracked.filter((path) => VITEST_FILE.test(path));
    expect(found).toContain("vitest.config.ts");
    expect(found).toContain("apps/desktop/vitest.electron.ts");
    expect(found).toContain("packages/model/vitest.config.ts");
  });

  it(
    "has tsconfig.tools.json among the root's references, which pnpm typecheck follows",
    () => {
      const { references } = showConfig("tsconfig.json", shownReferences);
      expect(references.map((each) => fromRoot(each.path))).toContain("tsconfig.tools.json");
    },
    scaledTestTimeout(30_000),
  );

  it(
    "has every top-level one among the files tsc takes in for tsconfig.tools.json",
    () => {
      // If this names a file: add a pattern that takes it in to tsconfig.tools.json's `include`,
      // or take it out of its `exclude`.
      const { files } = showConfig("tsconfig.tools.json", shownFiles);
      expect(unchecked(tracked, files.map(fromRoot))).toEqual([]);
    },
    scaledTestTimeout(30_000),
  );

  it("has none deeper than a workspace's top level, where it can't tell what checks one", () => {
    // If this names a file: take it in to tsconfig.tools.json's `include` or to its package's own
    // config, check that a type error planted in it fails `pnpm typecheck`, and widen VITEST_FILE
    // here to cover it, so this test checks it from then on.
    expect(deeper(tracked)).toEqual([]);
  });

  it("names a top-level one the config doesn't take in, and any deeper one", () => {
    const paths = [
      "vitest.config.ts",
      "docs/vitest.config.ts",
      "packages/new/vitest.config.ts",
      "packages/new/vitest.config.mts",
      "apps/desktop/src/vitest.setup.ts",
      "bench/scripts/vitest.a.mts",
      "docs/src/a.ts",
    ];
    expect(unchecked(paths, ["vitest.config.ts", "packages/new/vitest.config.ts"])).toEqual([
      "docs/vitest.config.ts",
      "packages/new/vitest.config.mts",
    ]);
    expect(deeper(paths)).toEqual([
      "apps/desktop/src/vitest.setup.ts",
      "bench/scripts/vitest.a.mts",
    ]);
  });
});
