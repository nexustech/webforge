import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { namesInCode, publicExports, sectionText } from "./public-exports.js";

const repo = resolve(import.meta.dirname, "../..");

// The gate is on for the tools package too (#2646). Its own module names the tags in its comments.
const ROOTS = [
  ...readdirSync(join(repo, "packages")).map((name) => join("packages", name, "src")),
  join("tools", "src"),
];
const NOT_SCANNED = new Set(["tools/src/public-exports.ts"]);

/** Every package's source file, leaving out tests and stories, by its path from the repo root. */
function packageSources(): string[] {
  return ROOTS.flatMap((root) => {
    if (!existsSync(join(repo, root))) return [];
    return readdirSync(join(repo, root), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !/\.(test|stories)\.tsx?$|\.d\.ts$/.test(file))
      .map((file) => join(root, file).replaceAll("\\", "/"))
      .filter((file) => !NOT_SCANNED.has(file));
  });
}

describe("publicExports", () => {
  it("reads each tag knip honours, wherever it is in a comment, and the export after it", () => {
    const source = [
      "export {",
      '  /** @public: docs/extending.md, "Work under way" */',
      "  useShownAfterDelay,",
      '  /** @public: docs/ui-rules.md, "Nothing typed is lost" */',
      "  type FieldAvailability,",
      "  /** @public */",
      "  Bare,",
      "} from './x.js';",
      "/**",
      " * Kept for later.",
      ' * @public: docs/extending.md, "Work under way"',
      " */",
      "export function multiLine(): void {}",
      "// @public",
      "export const lineComment = 1;",
      "/* @public */",
      "export type BlockComment = string;",
      '/** Kept. @public: docs/x.md, "A" */',
      "export class Later {}",
      "/** @beta */",
      "export const beta = 1;",
      "/** @alias */",
      "export const alias = 1;",
    ].join("\r\n");
    const cited = (doc: string, section: string) => ({ doc, section });
    expect(publicExports(source)).toEqual([
      {
        name: "useShownAfterDelay",
        line: 2,
        tag: "public",
        taughtIn: cited("docs/extending.md", "Work under way"),
      },
      {
        name: "FieldAvailability",
        line: 4,
        tag: "public",
        taughtIn: cited("docs/ui-rules.md", "Nothing typed is lost"),
      },
      { name: "Bare", line: 6, tag: "public", taughtIn: undefined },
      {
        name: "multiLine",
        line: 9,
        tag: "public",
        taughtIn: cited("docs/extending.md", "Work under way"),
      },
      { name: "lineComment", line: 14, tag: "public", taughtIn: undefined },
      { name: "BlockComment", line: 16, tag: "public", taughtIn: undefined },
      { name: "Later", line: 18, tag: "public", taughtIn: cited("docs/x.md", "A") },
      { name: "beta", line: 20, tag: "beta", taughtIn: undefined },
      { name: "alias", line: 22, tag: "alias", taughtIn: undefined },
    ]);
  });

  it("finds nothing without a tag, or with a word that only starts like one", () => {
    expect(publicExports("export { a, b } from './x.js';")).toEqual([]);
    expect(publicExports("/** @publicly shown */\nexport const a = 1;")).toEqual([]);
  });
});

describe("sectionText", () => {
  const doc = [
    "# Title",
    "## 1. First",
    "Uses `alpha`.",
    "```sh",
    "# not a heading",
    "```",
    "### 1.1 Inner ###",
    "Uses `beta(x)`.",
    "## 2. Second",
    "Uses `gamma`.",
  ].join("\n");

  it("runs from the heading to the next one of its level, numbers and fences left out", () => {
    expect(sectionText(doc, "First")).toBe(
      "Uses `alpha`.\n```sh\n# not a heading\n```\n### 1.1 Inner ###\nUses `beta(x)`.",
    );
    expect(sectionText(doc, "Inner")).toBe("Uses `beta(x)`.");
    expect(sectionText(doc, "Second")).toBe("Uses `gamma`.");
  });

  it("is undefined for a heading the doc doesn't have, or one only in a code block", () => {
    expect(sectionText(doc, "Third")).toBeUndefined();
    expect(sectionText(doc, "not a heading")).toBeUndefined();
  });
});

describe("namesInCode", () => {
  it("takes a name in a code span or block, as a word", () => {
    expect(namesInCode("use `Field` here", "Field")).toBe(true);
    expect(namesInCode("use `useAskBeforeDiscarding()` here", "useAskBeforeDiscarding")).toBe(true);
    expect(namesInCode("`<Field>` and `Field.Root`", "Field")).toBe(true);
    expect(namesInCode("```ts\nimport { a, Field } from 'x';\n```", "Field")).toBe(true);
  });

  it("leaves a longer name, and the name in words", () => {
    expect(namesInCode("`FieldAvailability`", "Field")).toBe(false);
    expect(namesInCode("`isField`", "Field")).toBe(false);
    expect(namesInCode("Field, in words", "Field")).toBe(false);
  });
});

describe("an entry's @public exports (#1994)", () => {
  const tags = packageSources().flatMap((file) =>
    publicExports(readFileSync(join(repo, file), "utf8")).map((tag) => ({ file, ...tag })),
  );

  it("finds the tags", () => {
    expect(tags.length).toBeGreaterThan(0);
  });

  it.each(tags)("$file:$line $name is taught by the doc it cites", ({ name, tag, taughtIn }) => {
    expect(name, "the tag's next line exports one name").not.toBe("");
    expect(
      tag,
      "keep an export with @public and the doc that teaches it, not @beta or @alias",
    ).toBe("public");
    expect(
      taughtIn,
      `cite the doc that teaches it: /** @public: docs/….md, "Section" */`,
    ).toBeDefined();
    if (taughtIn === undefined) return;
    const path = join(repo, taughtIn.doc);
    expect(existsSync(path), `${taughtIn.doc} exists`).toBe(true);
    const section = sectionText(readFileSync(path, "utf8"), taughtIn.section);
    expect(section, `${taughtIn.doc} has a section "${taughtIn.section}"`).toBeDefined();
    expect(
      namesInCode(section ?? "", name),
      `${taughtIn.doc}, "${taughtIn.section}", no longer names \`${name}\`: take the tag off, so knip takes it out of the entry`,
    ).toBe(true);
  });
});
