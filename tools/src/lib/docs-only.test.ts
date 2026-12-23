import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DOCS_FILE, isDocsOnly, TESTED_DOCS } from "@webforge/tools/lib/docs-only";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** A rule as the workflows' `grep -E` writes it, in single quotes. */
function quoted(rule: RegExp): string {
  return `'${rule.source.replaceAll("\\/", "/")}'`;
}

describe("isDocsOnly", () => {
  it("takes the docs, the spec, the research and Markdown", () => {
    expect(isDocsOnly(["docs/help/a.md", "spec/04.md", "research/x/y.png", "README.md"])).toBe(
      true,
    );
  });

  it("refuses code beside them", () => {
    expect(isDocsOnly(["docs/a.md", "tools/src/x.ts"])).toBe(false);
  });

  it("refuses a docs page a unit test reads", () => {
    expect(isDocsOnly(["docs/components.md"])).toBe(false);
    expect(isDocsOnly(["docs/help/a.md", "docs/components.md"])).toBe(false);
  });
});

describe("the workflows' docs-only rules", () => {
  it.each([".github/workflows/ci.yml", ".github/workflows/merge-queue.yml"])(
    "%s writes both rules as this module does",
    (workflow) => {
      const text = readFileSync(join(ROOT, workflow), "utf8");
      expect(text).toContain(quoted(DOCS_FILE));
      expect(text).toContain(quoted(TESTED_DOCS));
    },
  );

  it("names every docs page a tracked test imports as raw text", () => {
    // Every docs page a tracked test imports as raw text, as `git grep` finds them.
    const found = execFileSync(
      "git",
      ["grep", "-hoE", "(\\.\\./)+docs/[^\"'`?]+\\?raw", "--", "*.test.ts", "*.test.tsx"],
      { cwd: ROOT, encoding: "utf8" },
    );
    const pages = found
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/^(\.\.\/)+/, "").replace(/\?raw$/, ""));
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) expect(page).toMatch(TESTED_DOCS);
  });
});
