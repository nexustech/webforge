import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { guardReports, guardsIn, pluginDiagnostics } from "./biome-plugin.js";

const repo = fileURLToPath(new URL("../../..", import.meta.url));

/** A checkout with a guard (`guard.grit`, reporting a `handle:` function) and its files. */
function checkout(files: Readonly<Record<string, string>>): string {
  const root = tempDirForFile("biome-plugin-");
  writeFileSync(join(root, ".gitignore"), "scratch/\n");
  writeFileSync(
    join(root, "guard.grit"),
    'language js\n\n`handle: $value` as $pair where {\n  register_diagnostic(span=$value, severity="error", message="fake")\n}\n',
  );
  writeFileSync(join(root, "biome.json"), "{}\n");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  mkdirSync(join(root, "scratch"));
  return root;
}

const FAKE = "export const ipc = { handle: () => undefined };\n";

describe("the refactoring guards, as biome.json runs them (#2276)", () => {
  it("lists each override's plugins with its paths, in their order", () => {
    const guards = guardsIn(repo);
    expect(guards.map(({ plugin }) => plugin)).toEqual(
      expect.arrayContaining(["tools/biome/no-hand-built-ipc.grit"]),
    );
    const ipc = guards.find(({ plugin }) => plugin === "tools/biome/no-hand-built-ipc.grit");
    expect(ipc?.includes).toContain("!apps/desktop/src/main/fake-ipc.test-helper.ts");
  });

  it("counts what a guard reports in its paths, a dot-folder's included, as Biome decides them", () => {
    const root = checkout({
      "src/a.ts": FAKE,
      // In a dot-folder: Biome lints it, so the guard's count must see it.
      "src/.storybook/preview.ts": FAKE,
      "src/b.ts": `// biome-ignore lint/plugin/guard: a stand-in it can't replace\n${FAKE}`,
      // Outside the guard's paths.
      "lib/c.ts": FAKE,
      "src/left-out.ts": FAKE,
    });

    const reports = guardReports(
      root,
      { plugin: "guard.grit", includes: ["src/**/*.ts", "!src/left-out.ts"] },
      join(root, "scratch"),
    );

    expect(reports.map(({ path }) => path).toSorted()).toEqual([
      "src/.storybook/preview.ts",
      "src/a.ts",
    ]);
  }, 60_000);

  it("throws on a run that read nothing or a target that isn't there, never reading it as 0", () => {
    const root = checkout({ "src/a.ts": FAKE });
    expect(() => pluginDiagnostics(["no-such-folder"], root)).toThrow(/Biome/);
    const empty = checkout({});
    expect(() => pluginDiagnostics(["."], join(empty, "scratch"))).toThrow(/read no file|Biome/);
  }, 60_000);
});
