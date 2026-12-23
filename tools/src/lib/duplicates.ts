import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { repoPath } from "@webforge/tools/lib/files";

// Duplicated code, as `pnpm code-health` counts it (#2276), found by jscpd's JS API (MIT): blocks of
// `minLines` or more lines that the product files share. It's given the product files and nothing
// else: given a test too, it could pair a product block with the test's copy instead of the other
// product file's. jscpd is pinned at 4.3.0: version 5 runs a prebuilt native binary instead, so
// moving to it is a choice to make, not a routine bump (coordinating session, 10 Dec 2026).
// Imported as `@webforge/tools/lib/duplicates`.

// jscpd 4's ES module imports `colors/safe` without its extension, which Node's ES module loader
// refuses: its CommonJS build is loaded instead.
const { detectClonesAndStatistic } = createRequire(import.meta.url)(
  "jscpd",
) as typeof import("jscpd");

/**
 * How jscpd matches, beside the minimum lines: a block must also be `minTokens` tokens (jscpd's
 * default, 50), and `.ts` and `.tsx` files are one format, so a block copied from one to the other
 * is found (two formats keep two stores, and never compare across them). Part of the snapshot's
 * settings, so `--compare` refuses snapshots matched otherwise.
 */
export const DUPLICATE_MATCHING = { minTokens: 50, formats: "typescript:ts,tsx" } as const;

/**
 * A duplicated block, as jscpd pairs it: its lines, and where each copy is (`path:first-last`). A
 * block in three places is two pairs, each later copy with an earlier one.
 */
export interface DuplicateBlock {
  readonly lines: number;
  readonly first: string;
  readonly second: string;
}

/** `path` without Windows' long-path prefix (`\\?\`), in case a path comes back with it. */
export const withoutLongPrefix = (path: string) => path.replace(/^\\\\\?\\/, "");

/**
 * The blocks of `minLines` or more lines that the `files` (paths from `root`) share, largest first,
 * then by place, so two runs on one commit list them the same. Throws unless jscpd read every file
 * long enough to hold a block: one it skipped would make its copies count as none.
 */
export async function duplicatesIn(
  root: string,
  files: readonly string[],
  minLines: number,
): Promise<DuplicateBlock[]> {
  if (files.length === 0) return [];
  const { clones, statistic } = await detectClonesAndStatistic({
    // Forward slashes: jscpd finds files with fast-glob, which reads `\` as an escape.
    path: files.map((path) => resolve(root, path).replaceAll("\\", "/")),
    minLines,
    minTokens: DUPLICATE_MATCHING.minTokens,
    format: ["typescript"],
    formatsExts: { typescript: ["ts", "tsx"] },
    // jscpd's defaults skip a file over 1,000 lines or 100 kB: the likeliest to hold copies.
    maxLines: Number.MAX_SAFE_INTEGER,
    maxSize: "100mb",
    absolute: true,
    silent: true,
    reporters: [],
    gitignore: false,
  });
  // jscpd skips a file of fewer than `minLines` lines, counted as it counts them, by design.
  const long = files.filter(
    (path) => readFileSync(resolve(root, path), "utf8").split("\n").length >= minLines,
  ).length;
  if (statistic.total.sources !== long) {
    throw new Error(
      `jscpd read ${statistic.total.sources} of the ${long} product files of ${minLines} lines or more, so duplicates would be undercounted. Is a path in a folder whose name has glob characters?`,
    );
  }
  const place = (side: (typeof clones)[number]["duplicationA"]) =>
    `${repoPath(root, withoutLongPrefix(side.sourceId))}:${side.start.line}-${side.end.line}`;
  return clones
    .map(({ duplicationA, duplicationB }) => ({
      lines: duplicationA.end.line - duplicationA.start.line + 1,
      first: place(duplicationA),
      second: place(duplicationB),
    }))
    .toSorted((a, b) => b.lines - a.lines || a.first.localeCompare(b.first));
}
