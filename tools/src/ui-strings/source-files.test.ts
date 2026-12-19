import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sourceFiles } from "./source-files.js";
import { checkUnusedKeys } from "./unused-keys.js";

describe("the files whose reads count (#2379)", () => {
  const repos: string[] = [];
  afterEach(() => {
    for (const repo of repos.splice(0)) rmSync(repo, { recursive: true, force: true });
  });

  /** A git repository holding `files`, each tracked unless `untracked` names it. */
  function repo(files: Readonly<Record<string, string>>, untracked: readonly string[] = []) {
    const root = mkdtempSync(join(tmpdir(), "ui-strings-"));
    repos.push(root);
    const git = (args: readonly string[], cwd = root) =>
      execFileSync("git", args, { cwd, stdio: "ignore" });
    git(["init", "-q"]);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
      if (!untracked.includes(path)) git(["add", path]);
    }
    return { root, git };
  }

  const CATALOGUE = "packages/i18n/src/en";

  it("counts a read in a file git doesn't track yet, as a new feature's is", () => {
    const { root } = repo(
      {
        [`${CATALOGUE}/fresh.ts`]: 'export const fresh = {\n  "fresh.title": "Fresh",\n};\n',
        "apps/x/fresh-panel.ts": 'export const title = t("fresh.title");\n',
      },
      ["apps/x/fresh-panel.ts"],
    );
    const unread = checkUnusedKeys(join(root, CATALOGUE), root).map(({ key }) => key);
    expect(unread).not.toContain("fresh.title");
  });

  it("lists tracked and untracked files, but not ignored, deleted or a submodule's folder", () => {
    const { root, git } = repo(
      {
        ".gitignore": "ignored.ts\n",
        "tracked.ts": "",
        "untracked.ts": "",
        "ignored.ts": "",
        "deleted.ts": "",
        "nested.ts/inner.ts": "",
      },
      ["untracked.ts", "ignored.ts", "nested.ts/inner.ts"],
    );
    rmSync(join(root, "deleted.ts"));
    // The folder nested.ts, which the "nested.ts/inner.ts" file above makes, entered in the index
    // as a submodule (a gitlink), which needs no commit of its own: `--cached` lists it as
    // "nested.ts", which the pattern matches, and it's no file to read.
    git(["update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},nested.ts`]);
    expect(sourceFiles(root).toSorted()).toEqual(["tracked.ts", "untracked.ts"]);
  });
});
