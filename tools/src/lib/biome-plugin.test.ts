import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { guardCovers, guardReports, guardsIn } from "./biome-plugin.js";

const repo = fileURLToPath(new URL("../../..", import.meta.url));

describe("the refactoring guards, as biome.json runs them (#2276)", () => {
  it("lists each override's plugins with its paths", () => {
    const guards = guardsIn(repo);
    expect(guards.map(({ plugin }) => plugin)).toEqual(
      expect.arrayContaining(["tools/biome/no-hand-built-ipc.grit"]),
    );
    const ipc = guards.find(({ plugin }) => plugin === "tools/biome/no-hand-built-ipc.grit");
    expect(ipc?.includes).toContain("!apps/desktop/src/main/fake-ipc.test-helper.ts");
  });

  it("covers a path a glob takes, unless one starting ! leaves it out", () => {
    const guard = { plugin: "x.grit", includes: ["src/**/*.test.ts", "!src/keep.test.ts"] };
    expect(guardCovers(guard, "src/a/b.test.ts")).toBe(true);
    expect(guardCovers(guard, "src/keep.test.ts")).toBe(false);
    expect(guardCovers(guard, "src/a/b.ts")).toBe(false);
  });

  it("counts what a guard reports in its paths, not what a biome-ignore allows or what's outside them", () => {
    const root = tempDirForFile("biome-plugin-");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, ".gitignore"), "scratch/\n");
    writeFileSync(
      join(root, "guard.grit"),
      'language js\n\n`handle: $value` as $pair where {\n  register_diagnostic(span=$value, severity="error", message="fake")\n}\n',
    );
    const fake = "export const ipc = { handle: () => undefined };\n";
    writeFileSync(join(root, "src", "a.test.ts"), fake);
    writeFileSync(
      join(root, "src", "b.test.ts"),
      `// biome-ignore lint/plugin/guard: a stand-in it can't replace\n${fake}`,
    );
    // Outside the guard's paths: Biome reports it, the count leaves it out.
    writeFileSync(join(root, "src", "c.ts"), fake);
    const scratch = join(root, "scratch");
    mkdirSync(scratch);

    const reports = guardReports(
      root,
      { plugin: "guard.grit", includes: ["src/**/*.test.ts"] },
      scratch,
    );

    expect(reports.map(({ path }) => path)).toEqual(["src/a.test.ts"]);
  }, 60_000);
});
