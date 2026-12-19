// The repository's source files, which `pnpm ui-strings` reads for names quoted before `t()` and
// for the keys of the catalogue they read.

import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The repository's .ts, .tsx and .json files, as paths from `root`: those git tracks and those it
 * doesn't yet but would (not ignored), so a new feature's strings are read before `git add`, as a
 * scaffold's are before its files are committed (#2379). Only files, on disk: one deleted but not
 * yet staged is still tracked, and reading it would stop the check; and a submodule's folder (a
 * gitlink in the index) is listed by `--cached` under its own name, "nested.ts" matching `*.ts`.
 * An untracked checkout of its own, which `--others` would list as a folder ending in "/", the
 * patterns never match; the "/" test is a defence, should a pattern ever be a folder's. A path a
 * merge conflict holds in several stages is listed once (`--deduplicate`), not once a stage.
 */
export function sourceFiles(root: string): string[] {
  const listed = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--deduplicate",
      "--",
      "*.ts",
      "*.tsx",
      "*.json",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  return listed
    .split("\0")
    .filter(
      (file) =>
        file !== "" &&
        !file.endsWith("/") &&
        statSync(resolve(root, file), { throwIfNoEntry: false })?.isFile() === true,
    );
}
