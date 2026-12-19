// With `--catalogue <folder>`, `pnpm ui-strings` also fails on a message of the string catalogue
// that spells out the app's name (`app.name`) rather than taking `{appName}` (#450).

import { readFileSync } from "node:fs";
import { checkFolders as checkEach, listFiles } from "@webforge/tools/lib/files";
import { isCatalogueFile, messagesIn } from "@webforge/tools/ui-strings/catalogue";
import type { UiStringViolation } from "@webforge/tools/ui-strings/syntax";

/** The key of the one message that holds the app's name, which every other takes as `{appName}`. */
const APP_NAME_KEY = "app.name";

/**
 * Finds the messages in one file of the string catalogue that spell out the app's name, `name`,
 * rather than take `{appName}` (#450), so a rename stays a change to `app.name` alone. `file` is used
 * for reporting only.
 */
export function findAppNames(source: string, file: string, name: string): UiStringViolation[] {
  return messagesIn(source)
    .filter(({ key, text }) => key !== APP_NAME_KEY && text.includes(name))
    .map(({ key, text, line }) => ({ file, line, where: key, text }));
}

/**
 * Checks every file of the string catalogue under `folder` with {@link findAppNames}, the name read
 * from its `app.name`. Paths in the result are relative to `root`.
 */
export function checkCatalogue(folder: string, root: string): UiStringViolation[] {
  const name = listFiles(folder, isCatalogueFile)
    .flatMap((path) => messagesIn(readFileSync(path, "utf8")))
    .find((message) => message.key === APP_NAME_KEY)?.text;
  if (name === undefined) {
    throw new Error(`No "${APP_NAME_KEY}" message in ${folder}`);
  }
  return checkEach([folder], root, isCatalogueFile, (text, path) => findAppNames(text, path, name));
}

/** One line per message that spells out the app's name, for the terminal. */
export function formatAppNameViolations(violations: readonly UiStringViolation[]): string {
  const lines = violations.map(
    (violation) =>
      `  ${violation.file}:${violation.line}  ${violation.where}: ${JSON.stringify(violation.text)}`,
  );
  return [
    `Found ${violations.length} message(s) that spell out the app's name. Write {appName} instead, which t() fills in from app.name:`,
    ...lines,
  ].join("\n");
}
