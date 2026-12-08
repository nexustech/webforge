import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// Imported, not read, so a change to it reaches this test through its imports (`pnpm check:quick`).
import config from "../../.dependency-cruiser.mjs";

/** The repository's root. */
const ROOT = join(import.meta.dirname, "..", "..");

/** A subpath a workspace package declares in its `exports`, and the file it names. */
type SubpathExport = {
  readonly name: string;
  readonly subpath: string;
  /** From the repository's root, with forward slashes; undefined when it isn't a plain path. */
  readonly file: string | undefined;
};

/** Every subpath export of the workspace's packages and apps, but their root entries. */
function subpathExports(): SubpathExport[] {
  return ["packages", "apps"].flatMap((folder) =>
    readdirSync(join(ROOT, folder)).flatMap((dir): SubpathExport[] => {
      const path = join(ROOT, folder, dir, "package.json");
      if (!existsSync(path)) return [];
      const json: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (typeof json !== "object" || json === null || !("exports" in json)) return [];
      const name = "name" in json && typeof json.name === "string" ? json.name : dir;
      const { exports } = json;
      if (typeof exports !== "object" || exports === null) return [];
      return Object.entries(exports)
        .filter(([subpath]) => subpath !== "." && subpath !== "./package.json")
        .map(([subpath, target]) => ({
          name,
          subpath,
          file:
            typeof target === "string"
              ? `${folder}/${dir}/${target.replace(/^\.\//, "")}`
              : undefined,
        }));
    }),
  );
}

/**
 * `no-deep-package-imports`' exceptions: the files another package may import directly. One with a
 * back-reference to the rule's `from` (`^packages/$2/`, the importer's own package) is
 * dependency-cruiser's syntax, not a RegExp's, and says nothing about another package: left out.
 */
function allowed(): RegExp[] {
  const rule = config.forbidden.find(({ name }) => name === "no-deep-package-imports");
  const pathNot = rule?.to?.pathNot ?? [];
  return (typeof pathNot === "string" ? [pathNot] : pathNot)
    .filter((each) => !/\$\d/.test(each))
    .map((each) => new RegExp(each));
}

describe("subpath exports (#2149)", () => {
  it("lists each one's file among no-deep-package-imports' exceptions", () => {
    const exceptions = allowed();
    expect(exceptions.length).toBeGreaterThan(2);
    const exports = subpathExports();
    // Not a check that finds nothing: the packages declare subpaths (editor-ui's select-chrome).
    expect(exports.some((each) => each.subpath === "./select-chrome")).toBe(true);

    const missing = exports.flatMap(({ name, subpath, file }) => {
      if (file === undefined) {
        return [`${name} exports "${subpath}" as conditions, which this test doesn't read yet.`];
      }
      if (file.includes("*")) {
        return [`${name} exports the pattern "${subpath}", which this test doesn't read yet.`];
      }
      // A stylesheet isn't cruised.
      if (!/\.tsx?$/.test(file)) return [];
      if (exceptions.some((pattern) => pattern.test(file))) return [];
      const pattern = `^${file.replaceAll(".", "\\.")}$`;
      return [
        `${name} exports "${subpath}" (${file}): add "${pattern}" to no-deep-package-imports' pathNot in .dependency-cruiser.mjs, with a "Declared subpath export" comment.`,
      ];
    });
    expect(missing).toEqual([]);
  });
});
