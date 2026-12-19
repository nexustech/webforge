// With `--catalogue`, `pnpm ui-strings` also fails on a message that puts a name in any quotation
// marks but curly double ones (#1445).

import { checkFolders as checkEach } from "@webforge/tools/lib/files";
import { isCatalogueFile, messagesIn, VISITOR_TEXT } from "@webforge/tools/ui-strings/catalogue";
import type { UiStringViolation } from "@webforge/tools/ui-strings/syntax";

/**
 * A name in straight or curly single quotation marks: a placeholder, such as `{name}`, in `'…'`,
 * `"…"` or `‘…’`. Names take curly double ones, “{name}” (#1445).
 *
 * It catches a mark directly beside a placeholder only. A quoted phrase around one
 * (`'{name} copy'`) or a literal name in straight quotes (`'Home'`) isn't caught: those are left
 * to review, as no pattern can tell a quoted name from an apostrophe.
 */
const NOT_CURLY_DOUBLE = /(['"‘’])\{[A-Za-z]+\}(['"‘’])/;

/**
 * Finds the messages in one file of the app's string catalogue that put a name in any quotation
 * marks but curly double ones (#1445): “{name}”, as the glossary has it. Visitors' text is left
 * alone. `file` is used for reporting only.
 */
export function findQuotedNames(source: string, file: string): UiStringViolation[] {
  return messagesIn(source)
    .filter(({ key, text }) => !key.startsWith(VISITOR_TEXT) && NOT_CURLY_DOUBLE.test(text))
    .map(({ key, text, line }) => ({ file, line, where: key, text }));
}

/** Checks every file of the string catalogue under `folder` with {@link findQuotedNames}. */
export function checkCatalogueQuotes(folder: string, root: string): UiStringViolation[] {
  return checkEach([folder], root, isCatalogueFile, findQuotedNames);
}

export function formatQuotedNameViolations(violations: readonly UiStringViolation[]): string {
  const lines = violations.map(
    (violation) =>
      `  ${violation.file}:${violation.line}  ${violation.where}: ${JSON.stringify(violation.text)}`,
  );
  return [
    `Found ${violations.length} message(s) with a name in straight or single quotation marks. Write “{name}”, as research/product/01-terminology.md has it:`,
    ...lines,
  ].join("\n");
}
