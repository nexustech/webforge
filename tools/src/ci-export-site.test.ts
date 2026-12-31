import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isTestOrStory, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";
import { pathsRule } from "./lib/ci-jobs.test-helper.js";

// ci.yml's `export_site`: the files whose change has a pull request open the exported sites in
// Firefox and WebKit too. It left out `packages/themes`, whose styles are in every site (#3030).

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const rule = pathsRule(read(".github/workflows/ci.yml"), "export_site");

/** The workspace packages `folder`'s source imports, tests and stories aside, by their folder. */
function importsOf(folder: string): string[] {
  const files = sourcesMatching(join(ROOT, "packages", folder, "src"), 'from "@webforge/', [
    "*.ts",
    "*.tsx",
  ]).filter(({ path }) => !isTestOrStory(path) && !/\.(?:test-helper|example)\.tsx?$/.test(path));
  const found = files.flatMap(({ text }) => [...text.matchAll(/from "@webforge\/([\w-]+)/g)]);
  return [...new Set(found.map(([, name = ""]) => name))].filter((name) =>
    existsSync(join(ROOT, "packages", name)),
  );
}

/** Every package the exported sites are built from: the pipeline's and the templates', followed. */
function builtFrom(): string[] {
  const seen = new Set<string>();
  const next = ["pipeline", "templates"];
  for (let name = next.pop(); name !== undefined; name = next.pop()) {
    if (seen.has(name)) continue;
    seen.add(name);
    // Its parts are named one by one, below.
    if (name !== "i18n") next.push(...importsOf(name));
  }
  return [...seen].toSorted();
}

/** The files of `i18n` that `from` reads, followed, with the ones `except` left out. */
function i18nFiles(from: string, except: ReadonlySet<string>): string[] {
  const seen = new Set<string>();
  const next = [from];
  for (let file = next.pop(); file !== undefined; file = next.pop()) {
    if (seen.has(file) || except.has(file)) continue;
    seen.add(file);
    const folder = file.slice(0, file.lastIndexOf("/") + 1);
    for (const [, path = ""] of read(file).matchAll(/from "(\.[^"]+)\.js"/g)) {
      next.push(new URL(`${path}.ts`, `file:///${folder}`).pathname.slice(1));
    }
  }
  return [...seen].toSorted();
}

/**
 * What of `i18n` doesn't count, and why. Nearly every pull request to the editor changes one of its
 * strings (131 of a month's 678, 70 of which would have opened every browser for that alone), and
 * each would wait for Firefox and WebKit.
 */
const LEFT_OUT: Readonly<Record<string, string>> = {
  "packages/i18n/src/en.ts":
    "the editor's own words. A site takes the social networks' names from it: text, not layout",
  "packages/i18n/src/reasons.ts": "why a control is greyed out, in the editor",
};

describe("ci.yml's export_site", () => {
  it("counts every package the exported sites are built from", () => {
    const packages = builtFrom();
    // They were found, whatever the imports look like: a reader that finds none proves nothing.
    expect(packages).toEqual(
      expect.arrayContaining(["i18n", "model", "pipeline", "site-components", "storage", "themes"]),
    );
    const missed = packages.filter(
      (name) => name !== "i18n" && !rule.test(`packages/${name}/src/index.ts`),
    );
    expect(missed).toEqual([]);
  });

  it("counts the site's own words, and not the editor's", () => {
    const files = i18nFiles("packages/i18n/src/site-text.ts", new Set(Object.keys(LEFT_OUT)));
    expect(files).toEqual(
      expect.arrayContaining([
        "packages/i18n/src/de/site-text.ts",
        "packages/i18n/src/en/components/forms.ts",
        "packages/i18n/src/site-text-key.ts",
      ]),
    );
    expect(files.filter((file) => !rule.test(file))).toEqual([]);
    for (const file of Object.keys(LEFT_OUT)) {
      expect(existsSync(join(ROOT, file)), file).toBe(true);
      expect(rule.test(file), file).toBe(false);
    }
  });

  it.each([
    "e2e/export/links.spec.ts",
    "packages/themes/src/presets/ember.ts",
    "packages/i18n/src/pt-br/site-text.ts",
  ])("counts %s", (path) => {
    expect(rule.test(path)).toBe(true);
  });

  it.each(["packages/editor-ui/src/index.ts", "packages/i18n/src/main.ts", "e2e/app/add.spec.ts"])(
    "doesn't count %s",
    (path) => {
      expect(rule.test(path)).toBe(false);
    },
  );
});
