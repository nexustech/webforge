// With `--catalogue`, `pnpm ui-strings` also fails on a file of the app's or a package's source
// (not the catalogue's) that quotes a name before passing it to `t()`, through
// `history.namedItem` or `“${…}`, as the message quotes its own placeholders and would show it
// twice; `NAME_QUOTERS` lists the few that quote for a placeholder the catalogue's check doesn't
// cover, with why, and an entry whose file no longer does fails too (#1941, #2151).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sourceFiles } from "@webforge/tools/ui-strings/source-files";

/**
 * The files that may quote a name before passing it to `t()` (#1941), with why. A message quotes
 * its own name's placeholders, so a caller passes the name itself; these quote one for a
 * placeholder the catalogue's check doesn't cover. Through `history.namedItem`, or by hand in a
 * template literal (`“${title}”`).
 */
export const NAME_QUOTERS: Readonly<Record<string, string>> = {
  "packages/site-components/src/component-label.ts":
    "quotedName: {item}, a kind word or a name in quotes (D2)",
  "apps/desktop/src/renderer/clipboard/element-clipboard.ts":
    "the {item} of cantPaste and of a cut copy",
  "apps/desktop/src/renderer/component-import/ComponentImportDialog.tsx":
    "{fields}, a list of names each in quotes",
  "apps/desktop/src/renderer/media/MediaPanel.tsx": "{names}, a list of names each in quotes",
  "apps/desktop/src/renderer/media/import-media.ts": "{names}, a list of names each in quotes",
  "packages/commands/src/plan-command.ts": "{pages}, a list of names each in quotes",
};

/**
 * Whether the name-quoting check reads `path`: the app's and every package's source but the
 * catalogue's own (`packages/i18n`), tests and stories left out.
 */
export function isNameQuotingChecked(path: string): boolean {
  return (
    /^(apps\/desktop\/src|packages\/(?!i18n\/)[^/]+\/src)\//.test(path) &&
    /\.tsx?$/.test(path) &&
    !/\.(test|stories)\.tsx?$/.test(path)
  );
}

/** The first line of `text` that quotes a name before `t()`, counted from 1, if one does. */
function nameQuotingLine(text: string): number | undefined {
  const at = text
    .split("\n")
    .findIndex((line) => line.includes('"history.namedItem"') || line.includes("“${"));
  return at === -1 ? undefined : at + 1;
}

/** A file that quotes a name before `t()` without a reason, or a reason whose file no longer does. */
export type NameQuoterViolation =
  | { readonly kind: "unlisted"; readonly file: string; readonly line: number }
  | { readonly kind: "stale"; readonly file: string };

/**
 * The files of `files` that quote a name before `t()` without an entry in `allowed`, and the
 * entries whose file no longer does (#1941, #2151). Pure: `checkNameQuoters` reads the files.
 */
export function findNameQuoters(
  files: readonly { readonly path: string; readonly text: string }[],
  allowed: Readonly<Record<string, string>> = NAME_QUOTERS,
): NameQuoterViolation[] {
  const quoting = new Map<string, number>();
  for (const { path, text } of files) {
    if (!isNameQuotingChecked(path)) continue;
    const line = nameQuotingLine(text);
    if (line !== undefined) quoting.set(path, line);
  }
  return [
    ...[...quoting]
      .filter(([file]) => allowed[file] === undefined)
      .map(([file, line]) => ({ kind: "unlisted" as const, file, line })),
    ...Object.keys(allowed)
      .filter((file) => !quoting.has(file))
      .map((file) => ({ kind: "stale" as const, file })),
  ].toSorted((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** {@link findNameQuoters} over the repository's source files under `root`: {@link sourceFiles}. */
export function checkNameQuoters(root: string): NameQuoterViolation[] {
  return findNameQuoters(
    sourceFiles(root)
      .filter(isNameQuotingChecked)
      .map((path) => ({ path, text: readFileSync(resolve(root, path), "utf8") })),
  );
}

/** The report of files that quote a name before `t()`, and of entries to delete. */
export function formatNameQuoters(violations: readonly NameQuoterViolation[]): string {
  return [
    `${violations.length} file(s) quote a name before t(), or are listed as doing so and no longer do (#1941):`,
    ...violations.map((violation) =>
      violation.kind === "unlisted"
        ? `  ${violation.file}:${violation.line}  quotes a name before t() ("history.namedItem", or “\${…}” in a template)`
        : `  NAME_QUOTERS in tools/src/ui-strings/name-quoters.ts: "${violation.file}" no longer quotes a name before t(): delete its entry`,
    ),
    "A message quotes its own name's placeholders, so pass the name itself, or it shows quoted",
    "twice. Only for a placeholder the catalogue's check doesn't cover, add the file to",
    "NAME_QUOTERS with why.",
  ].join("\n");
}
