import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scaledTestTimeout, tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import {
  comparison,
  incomparable,
  lineCount,
  main,
  measure,
  packageOf,
  readSnapshot,
  report,
  SETTINGS,
  type Snapshot,
  snapshotSchema,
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

  it(
    "measures a checkout: lines, packages, large files, duplicates of 10 lines or more, guards",
    async () => {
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
    },
    scaledTestTimeout(120_000),
  );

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

  it("says a guard that now covers no file does, not that it's gone", () => {
    const earlier = snapshot({ guards: { "tools/biome/a.grit": 2, "tools/biome/b.grit": 1 } });
    const now = snapshot({ guards: {}, guardsCoveringNothing: ["tools/biome/a.grit"] });

    const text = comparison(earlier, now);
    expect(text).toContain("tools/biome/a.grit: covers no file");
    expect(text).toContain("tools/biome/b.grit: gone");
  });

  it("refuses to compare snapshots of another format, rule or thresholds", () => {
    expect(incomparable(snapshot({ version: 0 }), snapshot())).toMatch(/format 0/);
    const otherRule = snapshot({
      settings: { ...SETTINGS, productRule: 0 },
    });
    expect(incomparable(otherRule, snapshot())).toMatch(/measured differently \(productRule\)/);
    const otherLimit = snapshot({
      settings: { ...SETTINGS, largeLines: 500 },
    });
    expect(incomparable(otherLimit, snapshot())).toMatch(/largeLines/);
    const otherMatching = snapshot({ settings: { ...SETTINGS, duplicateFormats: "typescript" } });
    expect(incomparable(otherMatching, snapshot())).toMatch(/duplicateFormats/);
  });

  it(
    "writes the snapshot with --json, and --compare refuses one measured otherwise",
    async () => {
      const root = tempDirForFile("code-health-main-");
      writeFileSync(join(root, "biome.json"), "{}\n");
      mkdirSync(join(root, "tools", "src"), { recursive: true });
      writeFileSync(join(root, "tools", "src", "run.ts"), "export const run = 1;\n");
      track(root);
      const json = join(root, "now.json");

      expect(await main(["--json", json], root)).toContain("Product code: 1 lines in 1 files.");
      const written = readSnapshot(json);
      expect(written.version).toBe(1);
      expect(written.settings).toEqual(SETTINGS);

      expect(await main(["--compare", json], root)).toContain("Product lines: 1 (no change)");
      const other = join(root, "other.json");
      writeFileSync(
        other,
        JSON.stringify({ ...written, settings: { ...SETTINGS, productRule: 0 } }),
      );
      await expect(main(["--compare", other], root)).rejects.toThrow(/measured differently/);
    },
    scaledTestTimeout(120_000),
  );

  it(
    "finds copies in a file over 1,000 lines, between .ts and .tsx, and counts a third copy as a pair",
    async () => {
      const root = tempDirForFile("code-health-jscpd-");
      mkdirSync(join(root, "packages", "a", "src"), { recursive: true });
      const path = (name: string) => join(root, "packages", "a", "src", name);
      const own = (prefix: string, lines: number) =>
        Array.from(
          { length: lines },
          (_, n) => `export const ${prefix}${n} = "${prefix} ${n}";\n`,
        ).join("");
      // A long file (jscpd's default stops at 1,000 lines) whose end is another file's block.
      writeFileSync(path("long.ts"), own("long", 1200) + fileWith("long", 12));
      writeFileSync(path("short.ts"), fileWith("short", 12));
      // The same block in a .tsx file: one format, so it's paired with the .ts copies too.
      writeFileSync(path("view.tsx"), fileWith("view", 12));
      writeFileSync(join(root, "biome.json"), "{}\n");
      track(root);

      const measured = await measure(root);

      const places = measured.duplicates.largest.flatMap(({ first, second }) => [first, second]);
      expect(places.some((place) => place.startsWith("packages/a/src/long.ts:"))).toBe(true);
      expect(places.some((place) => place.startsWith("packages/a/src/view.tsx:"))).toBe(true);
      // Three places: two pairs, each later copy with an earlier one.
      expect(measured.duplicates.blocks).toBe(2);
    },
    scaledTestTimeout(120_000),
  );

  it(
    "fails rather than undercount when jscpd can't read the files, as under a folder named with glob characters",
    async () => {
      const root = join(tempDirForFile("code-health-glob-"), "x (Work)");
      mkdirSync(join(root, "tools", "src"), { recursive: true });
      writeFileSync(join(root, "tools", "src", "run.ts"), fileWith("run", 12));
      writeFileSync(join(root, "biome.json"), "{}\n");
      track(root);

      await expect(measure(root)).rejects.toThrow(
        /jscpd read 0 of the 1 product files of 10 lines or more/,
      );
    },
    scaledTestTimeout(120_000),
  );

  it("reads an earlier snapshot through its schema, naming what's wrong with a bad one", () => {
    const folder = tempDirForFile("code-health-read-");
    const file = (name: string, text: string) => {
      writeFileSync(join(folder, name), text);
      return join(folder, name);
    };
    const good = JSON.stringify(snapshot());

    expect(readSnapshot(file("good.json", good))).toEqual(snapshot());
    expect(() => readSnapshot(file("cut.json", good.slice(0, 40)))).toThrow(
      /cut\.json isn't a snapshot/,
    );
    const { duplicateMinTokens: _, ...settings } = SETTINGS;
    expect(() =>
      readSnapshot(file("old.json", JSON.stringify({ ...snapshot(), settings }))),
    ).toThrow(/settings\.duplicateMinTokens/);
    expect(() =>
      readSnapshot(file("edited.json", JSON.stringify({ ...snapshot(), productLines: "many" }))),
    ).toThrow(/productLines/);
  });

  it("refuses a snapshot measured by a setting it doesn't know, naming it (#2299)", () => {
    const folder = tempDirForFile("code-health-strict-");
    const newer = join(folder, "newer.json");
    writeFileSync(
      newer,
      JSON.stringify({ ...snapshot(), settings: { ...SETTINGS, mediumLines: 200 } }),
    );

    expect(() => readSnapshot(newer)).toThrow(/mediumLines/);
  });

  // While SETTINGS is read through the strict schema on loading, a mismatch fails the import
  // first; this guards that reading's removal.
  it("knows every setting it measures by, and no other (#2299)", () => {
    expect(snapshotSchema.shape.settings.keyof().options.toSorted()).toEqual(
      Object.keys(SETTINGS).toSorted(),
    );
  });

  it(
    "refuses arguments it doesn't know, an option with no value, and one file for both options",
    async () => {
      const root = tempDirForFile("code-health-args-");
      writeFileSync(join(root, "biome.json"), "{}\n");
      mkdirSync(join(root, "tools", "src"), { recursive: true });
      writeFileSync(join(root, "tools", "src", "run.ts"), "export const run = 1;\n");
      track(root);
      const earlier = join(root, "earlier.json");

      await expect(main(["--jsn", earlier], root)).rejects.toThrow(/--jsn/);
      await expect(main(["--json"], root)).rejects.toThrow(/--json/);
      await expect(main(["--json", "--compare", earlier], root)).rejects.toThrow(/--json/);
      await expect(main(["here.json"], root)).rejects.toThrow(/here\.json/);

      // --json=<file> is read as --json <file>.
      await main([`--json=${earlier}`], root);
      const before = readFileSync(earlier, "utf8");
      await expect(main(["--json", earlier, "--compare", earlier], root)).rejects.toThrow(
        /same file/,
      );
      expect(readFileSync(earlier, "utf8")).toBe(before);
    },
    scaledTestTimeout(120_000),
  );
});
