import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { repoPath } from "@webforge/tools/lib/files";
import { runJscpd } from "jscpd";

// Duplicated code, as `pnpm code-health` counts it (#2276), found by jscpd (MIT): blocks of
// `minLines` or more lines that two product files share. jscpd 5 is a native binary that
// `runJscpd` runs; its JSON report is read here. It's given the product files and nothing else, in
// a config file (a command line would be too long on Windows): given a test too, it could pair a
// product block with the test's copy instead of the other product file's.
// Imported as `@webforge/tools/lib/duplicates`.

/** A duplicated block: its lines, and where each copy is (`path:first-last`). */
export interface DuplicateBlock {
  readonly lines: number;
  readonly first: string;
  readonly second: string;
}

/** `path` without Windows' long-path prefix (`\\?\`), which jscpd's absolute paths carry there. */
export const withoutLongPrefix = (path: string) => path.replace(/^\\\\\?\\/, "");

/** jscpd's JSON report, as far as it's read here. */
interface JscpdReport {
  readonly duplicates: readonly {
    readonly lines: number;
    readonly firstFile: { readonly name: string; readonly start: number; readonly end: number };
    readonly secondFile: { readonly name: string; readonly start: number; readonly end: number };
  }[];
}

/**
 * The blocks of `minLines` or more lines that the `files` (paths from `root`) share, largest first,
 * then by place, so two runs on one commit list them the same.
 */
export function duplicatesIn(
  root: string,
  files: readonly string[],
  minLines: number,
): DuplicateBlock[] {
  const output = mkdtempSync(join(tmpdir(), "code-health-jscpd-"));
  try {
    const config = join(output, "jscpd.json");
    writeFileSync(config, JSON.stringify({ path: files.map((path) => resolve(root, path)) }));
    const run = runJscpd(
      [
        "--config",
        config,
        "--min-lines",
        String(minLines),
        "--absolute",
        "--reporters",
        "json",
        "--output",
        output,
        "--silent",
        "--no-tips",
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error(`jscpd failed (exit ${run.status}): ${run.stderr}`);
    const report = JSON.parse(
      readFileSync(join(output, "jscpd-report.json"), "utf8"),
    ) as JscpdReport;
    const place = (file: JscpdReport["duplicates"][number]["firstFile"]) =>
      `${repoPath(root, withoutLongPrefix(file.name))}:${file.start}-${file.end}`;
    return report.duplicates
      .map((duplicate) => ({
        lines: duplicate.lines,
        first: place(duplicate.firstFile),
        second: place(duplicate.secondFile),
      }))
      .toSorted((a, b) => b.lines - a.lines || a.first.localeCompare(b.first));
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}
