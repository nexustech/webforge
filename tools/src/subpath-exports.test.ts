import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// Imported, not read, so a change to it reaches this test through its imports (`pnpm check:quick`).
import config from "../../.dependency-cruiser.mjs";
import { workspacesIn } from "./check-quick.js";

/** The repository's root. */
const ROOT = join(import.meta.dirname, "..", "..");

/** A subpath a workspace package declares in its `exports`, and the file it names. */
type SubpathExport = {
  readonly name: string;
  readonly subpath: string;
  /** From the repository's root, with forward slashes; undefined when it isn't a plain path. */
  readonly file: string | undefined;
};

/** Every subpath export of the workspaces' packages, but their root entries. */
function subpathExports(): SubpathExport[] {
  return workspacesIn(ROOT).flatMap((workspace): SubpathExport[] => {
    const path = join(ROOT, workspace, "package.json");
    if (!existsSync(path)) return [];
    const json: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof json !== "object" || json === null || !("exports" in json)) return [];
    const name = "name" in json && typeof json.name === "string" ? json.name : workspace;
    const { exports } = json;
    if (typeof exports !== "object" || exports === null) return [];
    return Object.entries(exports)
      .filter(([subpath]) => subpath !== "." && subpath !== "./package.json")
      .map(([subpath, target]) => ({
        name,
        subpath,
        file:
          typeof target === "string" ? `${workspace}/${target.replace(/^\.\//, "")}` : undefined,
      }));
  });
}

/** A rule's patterns: one or many, as dependency-cruiser takes them. */
const patterns = (value: string | readonly string[] | undefined): readonly string[] =>
  value === undefined ? [] : typeof value === "string" ? [value] : value;

/**
 * `no-deep-package-imports`: the files it guards (`to.path`), and its exceptions (`to.pathNot`),
 * the files another package may import directly. An exception with a back-reference to the rule's
 * `from` (`^packages/$2/`, the importer's own package) is dependency-cruiser's syntax, not a
 * RegExp's, and says nothing about another package: left out.
 */
function deepImports(): { readonly guarded: RegExp[]; readonly allowed: RegExp[] } {
  const rule = config.forbidden.find(({ name }) => name === "no-deep-package-imports");
  return {
    guarded: patterns(rule?.to?.path).map((each) => new RegExp(each)),
    allowed: patterns(rule?.to?.pathNot)
      .filter((each) => !/\$\d/.test(each))
      .map((each) => new RegExp(each)),
  };
}

describe("subpath exports (#2149)", () => {
  it("lists each one's file among no-deep-package-imports' exceptions", () => {
    const { guarded, allowed } = deepImports();
    expect(guarded.length).toBeGreaterThan(0);
    expect(allowed.length).toBeGreaterThan(2);
    const exports = subpathExports();
    // Not a check that finds nothing: the packages declare subpaths (editor-ui's select-chrome).
    expect(exports.some((each) => each.subpath === "./select-chrome")).toBe(true);

    const missing = exports.flatMap(({ name, subpath, file }) => {
      if (file === undefined) {
        return [`${name} exports "${subpath}" as conditions, which this test doesn't read yet.`];
      }
      // A stylesheet isn't cruised, and the rule guards packages only, not tools.
      if (!/\.tsx?$/.test(file) || !guarded.some((pattern) => pattern.test(file))) return [];
      if (file.includes("*")) {
        return [`${name} exports the pattern "${subpath}", which this test doesn't read yet.`];
      }
      if (allowed.some((pattern) => pattern.test(file))) return [];
      const pattern = `^${file.replaceAll(".", "\\.")}$`;
      return [
        `${name} exports "${subpath}" (${file}): add "${pattern}" to no-deep-package-imports' pathNot in .dependency-cruiser.mjs, with a "Declared subpath export" comment.`,
      ];
    });
    expect(missing).toEqual([]);
  });
});
