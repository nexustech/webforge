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
const { detectClones } = createRequire(import.meta.url)("jscpd") as typeof import("jscpd");

/** A duplicated block: its lines, and where each copy is (`path:first-last`). */
export interface DuplicateBlock {
  readonly lines: number;
  readonly first: string;
  readonly second: string;
}

/** `path` without Windows' long-path prefix (`\\?\`), in case a path comes back with it. */
export const withoutLongPrefix = (path: string) => path.replace(/^\\\\\?\\/, "");

/**
 * The blocks of `minLines` or more lines that the `files` (paths from `root`) share, largest first,
 * then by place, so two runs on one commit list them the same.
 */
export async function duplicatesIn(
  root: string,
  files: readonly string[],
  minLines: number,
): Promise<DuplicateBlock[]> {
  if (files.length === 0) return [];
  const clones = await detectClones({
    // Forward slashes: jscpd finds files with fast-glob, which reads `\` as an escape.
    path: files.map((path) => resolve(root, path).replaceAll("\\", "/")),
    minLines,
    format: ["typescript", "tsx"],
    absolute: true,
    silent: true,
    reporters: [],
    gitignore: false,
  });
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
