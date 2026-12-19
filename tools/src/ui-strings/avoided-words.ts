// With `--catalogue`, `pnpm ui-strings` also fails on a message that uses a word the glossary
// avoids, unless `// words: <reason>` above it says why (#1736).

import { readFileSync } from "node:fs";
import { AVOIDED_WORDS } from "@webforge/i18n/avoided-words";
import { repoPath } from "@webforge/tools/lib/files";
import {
  catalogueFilesButMain,
  messagesIn,
  reasonAbove,
} from "@webforge/tools/ui-strings/catalogue";
import type { UiStringViolation } from "@webforge/tools/ui-strings/syntax";

/** A comment that lets the message under it through, with its reason. */
const WORDS_ESCAPE = /^\s*\/\/\s*words:\s*(\S.*)$/;

/**
 * A message that uses an avoided word, or (with `escaped`) one let through by its comment; or (with
 * `use` empty) a comment that lets through a message with no avoided word left in it.
 */
export type AvoidedWordViolation = UiStringViolation & {
  /** The glossary's words for those it avoids, "Image; File"; empty for an unneeded escape. */
  readonly use: string;
  readonly escaped?: string;
};

/**
 * Finds the messages in one file of the string catalogue that use a word the glossary avoids
 * ({@link AVOIDED_WORDS}). A message with `// words: <reason>` in the comments just above its key
 * comes back with `escaped` set. A message with that comment and no avoided word comes back too,
 * with `use` empty, so an escape doesn't outlive its word. `file` is used for reporting only.
 */
export function findAvoidedWords(source: string, file: string): AvoidedWordViolation[] {
  const lines = source.split("\n");
  const messages = messagesIn(source);
  /** Whether any text of the message at `line` (its plural forms, a list's lines) has one. */
  const hasAvoided = (line: number) =>
    messages.some(
      (message) =>
        message.line === line && AVOIDED_WORDS.some(({ match }) => match.test(message.text)),
    );
  return messages.flatMap(({ key, text, line }, index) => {
    const reason = reasonAbove(lines, line, WORDS_ESCAPE);
    const avoided = AVOIDED_WORDS.filter(({ match }) => match.test(text));
    if (avoided.length === 0) {
      // An escape over a message that no longer needs it, reported once for its key.
      const first = messages.findIndex((message) => message.line === line) === index;
      return reason === undefined || !first || hasAvoided(line)
        ? []
        : [{ file, line, where: key, text, use: "", escaped: reason }];
    }
    return [
      {
        file,
        line,
        where: key,
        text,
        use: avoided.map(({ use }) => use).join("; "),
        ...(reason === undefined ? {} : { escaped: reason }),
      },
    ];
  });
}

/**
 * Checks every file of the string catalogue under `folder` with {@link findAvoidedWords}, but
 * `main.ts`, which `pnpm main-strings` copies from the others. Paths are relative to `root`.
 */
export function checkCatalogueWords(folder: string, root: string): AvoidedWordViolation[] {
  return catalogueFilesButMain(folder).flatMap((path) =>
    findAvoidedWords(readFileSync(path, "utf8"), repoPath(root, path)),
  );
}

/** Whether `violation` fails the check: an avoided word with no reason, or an unneeded escape. */
export function failsWords(violation: AvoidedWordViolation): boolean {
  return violation.escaped === undefined || violation.use === "";
}

/** The report of messages that use an avoided word, and of escapes with nothing to let through. */
export function formatAvoidedWords(violations: readonly AvoidedWordViolation[]): string {
  return [
    `${violations.length} message(s) use a word the glossary avoids, or keep an escape they no longer need (UI rules §8.3; research/product/01-terminology.md):`,
    ...violations.map(({ file, line, where, text, use }) =>
      use === ""
        ? `  ${file}:${line}  ${where}: "${text}" (no avoided word: remove its // words: comment)`
        : `  ${file}:${line}  ${where}: "${text}" (say ${use})`,
    ),
    "Use the glossary's word, or, where the message isn't naming the app's thing, say why in a",
    "comment just above it: // words: <reason>",
  ].join("\n");
}
