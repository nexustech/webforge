import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { trackedFiles } from "./lib/biome-plugin.js";

// Every Vitest file is type-checked (#2401): `pnpm typecheck` (`tsc -b`) follows the root
// tsconfig.json's references to tsconfig.tools.json, which takes in the Vitest files no package's
// or app's own config does. One it doesn't reach (in a new top-level folder, or a `.mts`) would
// pass whatever it held, as the apps', the packages' and `bench/`'s did until #2401.
//
// tsc itself says which files a config takes in (`tsc --showConfig`), by its own rules: JSONC, its
// globs, `exclude` applied (#2427). It compiles nothing.

const ROOT = join(import.meta.dirname, "../..");

/**
 * A Vitest config or setup file at a workspace's top level, where no package's config reaches:
 * the root's, `tools/`'s or `bench/`'s, an app's or a package's (`packages/model/vitest.config.ts`).
 * A deeper one, such as `packages/x/src/vitest.setup.ts`, is in its package's own config.
 */
const VITEST_FILE = /^(?:[^/]+\/){0,2}vitest\.[^/]+\.[cm]?ts$/;

/** What this test reads of `tsc --showConfig`'s output. */
const shownConfig = z.object({
  files: z.array(z.string()).optional(),
  references: z.array(z.object({ path: z.string() })).optional(),
});

const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin/tsc",
);

/** `config` (a path from the root) as tsc resolves it, its paths from the root without `./`. */
function showConfig(config: string): { files: string[]; references: string[] } {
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
  const shown = shownConfig.safeParse(printed);
  if (!shown.success) {
    throw new Error(
      `tsc --showConfig -p ${config} printed a shape this test doesn't read (has tsc changed it?): ${shown.error.message}`,
    );
  }
  const fromRoot = (path: string) => path.replace(/^\.\//, "");
  return {
    files: (shown.data.files ?? []).map(fromRoot),
    references: (shown.data.references ?? []).map((each) => fromRoot(each.path)),
  };
}

/** The Vitest files among `tracked` that aren't among `checked`. */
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
      expect(showConfig("tsconfig.json").references).toContain("tsconfig.tools.json");
    },
    scaledTestTimeout(30_000),
  );

  it(
    "has every one among the files tsc takes in for tsconfig.tools.json",
    () => {
      // If this names a file: add a pattern that takes it in to tsconfig.tools.json's `include`,
      // or take it out of its `exclude`.
      expect(unchecked(tracked, showConfig("tsconfig.tools.json").files)).toEqual([]);
    },
    scaledTestTimeout(30_000),
  );

  it("names one the config doesn't take in, at a workspace's top level only", () => {
    expect(
      unchecked(
        [
          "vitest.config.ts",
          "docs/vitest.config.ts",
          "packages/new/vitest.config.ts",
          "packages/new/vitest.config.mts",
          "packages/new/src/vitest.setup.ts",
          "docs/src/a.ts",
        ],
        ["vitest.config.ts", "packages/new/vitest.config.ts"],
      ),
    ).toEqual(["docs/vitest.config.ts", "packages/new/vitest.config.mts"]);
  });
});
