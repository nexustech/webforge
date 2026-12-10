import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import {
  comparison,
  incomparable,
  lineCount,
  main,
  measure,
  packageOf,
  report,
  SETTINGS,
  type Snapshot,
} from "./code-health.js";
import { withoutLongPrefix } from "./lib/duplicates.js";

/** `root` as a git checkout of its files: the guards are read from what git tracks. */
const track = (root: string) => {
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
  ]) {
    expect(spawnSync("git", args, { cwd: root }).status).toBe(0);
  }
};

/** A snapshot with `changes` over an empty one. */
const snapshot = (changes: Partial<Snapshot> = {}): Snapshot => ({
  version: 1,
  settings: SETTINGS,
  productLines: 1000,
  productFiles: 10,
  linesByPackage: { "packages/model": 600, tools: 400 },
  largeFiles: [{ path: "packages/model/src/site.ts", lines: 450 }],
  duplicates: { blocks: 2, lines: 24, largest: [] },
  guards: { "tools/biome/no-hand-built-ipc.grit": 3 },
  guardsCoveringNothing: [],
  ...changes,
});

/** A shared block of `lines` lines, different in each file outside it. */
const fileWith = (name: string, lines: number) =>
  [
    `export function ${name}(offset: number) {`,
    ...Array.from(
      { length: lines },
      (_, n) => `  const value${n} = compute(${n}, "name${n}") + offset * ${n};`,
    ),
    `  return "${name}";`,
    "}",
    "",
  ].join("\n");

describe("pnpm code-health (#2276)", () => {
  it("counts lines as an editor does, and names a file's package", () => {
    expect(lineCount("")).toBe(0);
    expect(lineCount("a\nb\n")).toBe(2);
    expect(lineCount("a\nb")).toBe(2);
    expect(packageOf("packages/model/src/site.ts")).toBe("packages/model");
    expect(packageOf("apps/desktop/src/main/app.ts")).toBe("apps/desktop");
    expect(packageOf("tools/src/run.ts")).toBe("tools");
  });

  it("reads a Windows long path, which a path can come back with", () => {
    expect(withoutLongPrefix("\\\\?\\C:\\repo\\a.ts")).toBe("C:\\repo\\a.ts");
    expect(withoutLongPrefix("/repo/a.ts")).toBe("/repo/a.ts");
  });

  it("measures a checkout: lines, packages, large files, duplicates of 10 lines or more, guards", async () => {
    const root = tempDirForFile("code-health-");
    const write = (path: string, text: string) => {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    writeFileSync(join(root, "biome.json"), "{}\n");
    write("packages/a/src/one.ts", fileWith("one", 12));
    write("packages/b/src/two.ts", fileWith("two", 12));
    // Seven lines shared, with the lines around them: under the threshold, so not a duplicate.
    write("tools/src/three.ts", fileWith("three", 7).replaceAll("value", "other"));
    write("tools/src/four.ts", fileWith("four", 7).replaceAll("value", "other"));
    // Shared with a test only: a test isn't product code.
    write("packages/a/src/one.test.ts", fileWith("test", 12));
    // Each line its own, so it isn't a duplicate of itself.
    write(
      "packages/a/src/large.ts",
      Array.from({ length: 401 }, (_, n) => `export const x${n} = "${n}";\n`).join(""),
    );

    track(root);
    const measured = await measure(root, "abc1234");

    expect(measured.commit).toBe("abc1234");
    expect(measured.productFiles).toBe(5);
    expect(Object.keys(measured.linesByPackage)).toEqual(["packages/a", "packages/b", "tools"]);
    expect(measured.largeFiles).toEqual([{ path: "packages/a/src/large.ts", lines: 401 }]);
    expect(measured.duplicates.blocks).toBe(1);
    expect(measured.duplicates.largest[0]?.first).toMatch(/^packages\/a\/src\/one\.ts:/);
    expect(measured.duplicates.largest[0]?.second).toMatch(/^packages\/b\/src\/two\.ts:/);
    expect(measured.guards).toEqual({});
    expect(report(measured)).toContain("Files over 400 lines: 1; over 1,000: 0.");
  }, 120_000);

  it("compares two snapshots measured the same way: up, down, unchanged, new and gone", () => {
    const earlier = snapshot({ commit: "f21be1ac1" });
    const now = snapshot({
      productLines: 1040,
      linesByPackage: { "packages/model": 600, "packages/history": 440 },
      largeFiles: [{ path: "packages/history/src/manager.ts", lines: 410 }],
      duplicates: { blocks: 1, lines: 12, largest: [] },
      guards: { "tools/biome/no-hand-built-ipc.grit": 0, "tools/biome/new.grit": 2 },
    });

    expect(incomparable(earlier, now)).toBeUndefined();
    const text = comparison(earlier, now);
    expect(text).toContain("Against f21be1ac1:");
    expect(text).toContain("Product lines: 1,040 (+40)");
    expect(text).toContain("Duplicated blocks: 1 (-1), lines 12 (-12)");
    expect(text).toContain("packages/model: 600 (no change)");
    expect(text).toContain("packages/history: 440 (new)");
    expect(text).toContain("tools: gone");
    expect(text).toContain("now over: packages/history/src/manager.ts");
    expect(text).toContain("no longer over: packages/model/src/site.ts");
    expect(text).toContain("tools/biome/no-hand-built-ipc.grit: 0 (-3)");
  });

  it("refuses to compare snapshots of another format, rule or thresholds", () => {
    expect(incomparable(snapshot({ version: 0 }), snapshot())).toMatch(/format 0/);
    const otherRule = snapshot({
      settings: { ...SETTINGS, productRule: 0 } as unknown as typeof SETTINGS,
    });
    expect(incomparable(otherRule, snapshot())).toMatch(/measured differently \(productRule\)/);
    const otherLimit = snapshot({
      settings: { ...SETTINGS, largeLines: 500 } as unknown as typeof SETTINGS,
    });
    expect(incomparable(otherLimit, snapshot())).toMatch(/largeLines/);
  });

  it("writes the snapshot with --json, and --compare refuses one measured otherwise", async () => {
    const root = tempDirForFile("code-health-main-");
    writeFileSync(join(root, "biome.json"), "{}\n");
    mkdirSync(join(root, "tools", "src"), { recursive: true });
    writeFileSync(join(root, "tools", "src", "run.ts"), "export const run = 1;\n");
    track(root);
    const json = join(root, "now.json");

    expect(await main(["--json", json], root)).toContain("Product code: 1 lines in 1 files.");
    const written = JSON.parse(readFileSync(json, "utf8")) as Snapshot;
    expect(written.version).toBe(1);
    expect(written.settings).toEqual(SETTINGS);

    expect(await main(["--compare", json], root)).toContain("Product lines: 1 (no change)");
    const other = join(root, "other.json");
    writeFileSync(other, JSON.stringify({ ...written, settings: { ...SETTINGS, productRule: 0 } }));
    await expect(main(["--compare", other], root)).rejects.toThrow(/measured differently/);
  }, 120_000);
});
