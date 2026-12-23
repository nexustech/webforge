import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import {
  diagnosticsIn,
  guardCoversAFile,
  guardReports,
  guardsIn,
  onlyRootBiomeConfig,
  pluginDiagnostics,
} from "./biome-plugin.js";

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

  it("counts the same through a symlink to the checkout, as macOS's temp folder is (#2308)", () => {
    const root = checkout({ "src/a.ts": FAKE, "lib/c.ts": FAKE });
    // macOS reaches its temp folder through /var -> /private/var, so Biome walks real paths under
    // a root given through a link, and panicked when its VCS root wasn't the real one. Only a
    // symlink shows it: Linux and macOS failed here without the fix. On Windows this is a junction
    // (no admin rights needed), which passes either way, so Windows doesn't check it.
    const link = join(tempDirForFile("biome-plugin-link-"), "checkout");
    symlinkSync(root, link, "junction");

    const reports = guardReports(
      link,
      { plugin: "guard.grit", includes: ["src/**/*.ts"] },
      join(link, "scratch"),
    );

    expect(reports.map(({ path }) => path)).toEqual(["src/a.ts"]);
  }, 60_000);

  it("refuses a scratch folder outside the checkout, rather than letting Biome panic (#2308)", () => {
    const root = checkout({ "src/a.ts": FAKE });
    const outside = tempDirForFile("biome-plugin-outside-");

    expect(() =>
      guardReports(root, { plugin: "guard.grit", includes: ["src/**/*.ts"] }, outside),
    ).toThrow(/must be inside the checkout once links are resolved/);
  });

  it("takes a scratch folder inside the checkout whose name starts with two dots (#2308)", () => {
    const root = checkout({ "src/a.ts": FAKE });
    // Ignored, as the real scratch folder is (under node_modules): Biome refuses a second config.
    writeFileSync(join(root, ".gitignore"), "scratch/\n..cache/\n");
    mkdirSync(join(root, "..cache"));

    const reports = guardReports(
      root,
      { plugin: "guard.grit", includes: ["src/**/*.ts"] },
      join(root, "..cache"),
    );

    expect(reports.map(({ path }) => path)).toEqual(["src/a.ts"]);
  }, 60_000);

  it("throws on a run that read nothing or a target that isn't there, never reading it as 0", () => {
    const root = checkout({ "src/a.ts": FAKE });
    expect(() => pluginDiagnostics(["no-such-folder"], root)).toThrow(/internalError/);
    const empty = checkout({});
    expect(() => pluginDiagnostics(["."], join(empty, "scratch"))).toThrow(/read no file/);
  }, 60_000);

  it("throws on a plugin's runtime error, or a report with no file, rather than counting it", () => {
    const report = (diagnostic: object) => ({
      summary: { changed: 0, unchanged: 1 },
      diagnostics: [{ category: "plugin", ...diagnostic }],
    });
    const at = (line: number, path?: string) => ({
      location: { ...(path === undefined ? {} : { path }), start: { line } },
    });
    // Biome's path on Windows, with `\`, read with `/`.
    expect(diagnosticsIn(report({ message: "fake", ...at(3, "src\\a.ts") }), "here")).toEqual([
      { path: "src/a.ts", line: 3 },
    ]);
    expect(() => diagnosticsIn(report({ message: "fake", ...at(0, "src/a.ts") }), "here")).toThrow(
      /failed as it ran/,
    );
    expect(() =>
      diagnosticsIn(report({ message: "pattern errored: no such node", ...at(3, "a.ts") }), "here"),
    ).toThrow(/failed as it ran/);
    expect(() => diagnosticsIn(report({ message: "fake", ...at(3) }), "here")).toThrow(/no file/);
  });

  it("refuses a nested biome.json, whose plugins would add to every guard's count", () => {
    expect(() => onlyRootBiomeConfig(["biome.json", "src/a.ts"])).not.toThrow();
    expect(() => onlyRootBiomeConfig(["biome.json", "packages/x/biome.json"])).toThrow(
      /packages\/x\/biome\.json/,
    );
  });

  it("tells a guard that covers no tracked file, whose 0 would mean nothing", () => {
    const guard = { plugin: "x.grit", includes: ["src/**/*.test.ts", "!src/keep.test.ts"] };
    expect(guardCoversAFile(guard, ["src/a/b.test.ts"])).toBe(true);
    expect(guardCoversAFile(guard, ["src/keep.test.ts", "src/a.ts"])).toBe(false);
  });
});
