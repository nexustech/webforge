import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { namesInCode, publicExports, sectionText } from "./public-exports.js";

const repo = resolve(import.meta.dirname, "../..");

/** Every package source file, leaving out tests and stories, by its path from the repo root. */
function packageSources(): string[] {
  return readdirSync(join(repo, "packages")).flatMap((name) => {
    const root = join("packages", name, "src");
    if (!existsSync(join(repo, root))) return [];
    return readdirSync(join(repo, root), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !/\.(test|stories)\.tsx?$|\.d\.ts$/.test(file))
      .map((file) => join(root, file).replaceAll("\\", "/"));
  });
}

describe("publicExports", () => {
  it("reads each tag's export and the doc and section it cites", () => {
    const source = [
      "export {",
      '  /** @public: docs/extending.md, "Work under way" */',
      "  useShownAfterDelay,",
      '  /** @public: docs/ui-rules.md, "Nothing typed is lost" */',
      "  type FieldAvailability,",
      "  /** @public */",
      "  Bare,",
      "} from './x.js';",
    ].join("\n");
    expect(publicExports(source)).toEqual([
      {
        name: "useShownAfterDelay",
        line: 2,
        taughtIn: { doc: "docs/extending.md", section: "Work under way" },
      },
      {
        name: "FieldAvailability",
        line: 4,
        taughtIn: { doc: "docs/ui-rules.md", section: "Nothing typed is lost" },
      },
      { name: "Bare", line: 6, taughtIn: undefined },
    ]);
  });

  it("finds nothing in a source without tags", () => {
    expect(publicExports("export { a, b } from './x.js';")).toEqual([]);
  });
});

describe("sectionText", () => {
  const doc = [
    "# Title",
    "## 1. First",
    "Uses `alpha`.",
    "### Inner",
    "Uses `beta(x)`.",
    "## 2. Second",
    "Uses `gamma`.",
  ].join("\n");

  it("runs from the heading to the next one of its level, numbers left out", () => {
    expect(sectionText(doc, "First")).toBe("Uses `alpha`.\n### Inner\nUses `beta(x)`.");
    expect(sectionText(doc, "Inner")).toBe("Uses `beta(x)`.");
    expect(sectionText(doc, "Second")).toBe("Uses `gamma`.");
  });

  it("is undefined for a heading the doc doesn't have", () => {
    expect(sectionText(doc, "Third")).toBeUndefined();
  });
});

describe("namesInCode", () => {
  it("takes a name in code, called or with type arguments, and not inside another", () => {
    expect(namesInCode("use `Field` here", "Field")).toBe(true);
    expect(namesInCode("use `useAskBeforeDiscarding()` here", "useAskBeforeDiscarding")).toBe(true);
    expect(namesInCode("`Responsive<T>`", "Responsive")).toBe(true);
    expect(namesInCode("`FieldAvailability`", "Field")).toBe(false);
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

  it.each(tags)("$file:$line $name is taught by the doc it cites", ({ name, taughtIn }) => {
    expect(name, "the tag's next line exports one name").not.toBe("");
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
