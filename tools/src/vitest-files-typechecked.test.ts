import { readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { trackedFiles } from "./lib/biome-plugin.js";

// Every Vitest file is type-checked (#2401): `pnpm typecheck` (`tsc -b`) checks what the root's
// tsconfig.tools.json includes, and no package's or app's own config takes in its Vitest files.
// One its globs don't reach (in a new top-level folder, or a `.mts`) would pass whatever it held,
// as the apps', the packages' and `bench/`'s did until #2401.

const ROOT = join(import.meta.dirname, "../..");

/** A Vitest config or setup file: `vitest.config.ts`, `vitest.waits.ts`, `vitest.config.mts`. */
const VITEST_FILE = /(^|\/)vitest\.[^/]+\.[cm]?ts$/;

/** The patterns tsconfig.tools.json includes. */
const INCLUDES = z
  .object({ include: z.array(z.string()) })
  .parse(JSON.parse(readFileSync(join(ROOT, "tsconfig.tools.json"), "utf8"))).include;

/** The Vitest files among `files` that none of `patterns` takes in. */
const unchecked = (files: readonly string[], patterns: readonly string[]) =>
  files
    .filter((path) => VITEST_FILE.test(path))
    .filter((path) => !patterns.some((pattern) => matchesGlob(path, pattern)));

describe("Vitest files are type-checked (#2401)", () => {
  const tracked = trackedFiles(ROOT);

  it("finds the Vitest files, the root's and the desktop app's among them", () => {
    const found = tracked.filter((path) => VITEST_FILE.test(path));
    expect(found).toContain("vitest.config.ts");
    expect(found).toContain("apps/desktop/vitest.electron.ts");
    expect(found).toContain("packages/model/vitest.config.ts");
  });

  it("has every one in tsconfig.tools.json, which pnpm typecheck checks", () => {
    // If this names a file: add a pattern that takes it in to tsconfig.tools.json's `include`.
    expect(unchecked(tracked, INCLUDES)).toEqual([]);
  });

  it("names one its patterns don't reach", () => {
    expect(
      unchecked(
        [
          "docs/vitest.config.ts",
          "packages/new/vitest.config.ts",
          "packages/new/vitest.config.mts",
          "docs/src/a.ts",
        ],
        INCLUDES,
      ),
    ).toEqual(["docs/vitest.config.ts", "packages/new/vitest.config.mts"]);
  });
});
