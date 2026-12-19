// With `--catalogue`, `pnpm ui-strings` also fails on a message that puts a name in running text
// without T7's quotes, unless `// names: <reason>` above it says why (#1941).

import { readFileSync } from "node:fs";
import { repoPath } from "@webforge/tools/lib/files";
import {
  catalogueFilesButMain,
  messagesIn,
  reasonAbove,
  VISITOR_TEXT,
} from "@webforge/tools/ui-strings/catalogue";
import type { UiStringViolation } from "@webforge/tools/ui-strings/syntax";

/**
 * The placeholders that hold a name a person chose, or a page's, site's or file's own (T7, #1941):
 * “{name}” in running text. `{subject}` is a page's title or an image's file name, `{destination}`
 * a Publish destination's name and `{image}` an image's file name. Not on it: `{item}`, which is
 * either a kind word ("Heading") or a name already in quotes (`quotedName`, D2), so its quotes come
 * with it; `{app}`, the AI app doing something, which T7 leaves bare, as it does `{model}`,
 * `{maker}` and `{provider}`, the products and companies doing it; `{kind}`, `{group}`, `{preset}`,
 * `{style}` and `{setting}`, the app's own words; `{from}` and `{to}`, a field's values before and
 * after, or addresses; `{business}`, in a page's own text for visitors; and `{folder}`, `{host}`,
 * `{url}` and the like, which are addresses, not names.
 */
export const NAME_PLACEHOLDERS: readonly string[] = [
  "name",
  "newName",
  "oldName",
  "page",
  "site",
  "title",
  "blog",
  "file",
  "section",
  "subject",
  "destination",
  "image",
];

/**
 * The app's own names that a message quotes in running text (T7, #1797): a setting or a field whose
 * name reads as words of the sentence around it ("Turn on “Let AI apps connect” first."). Fixed,
 * not guessed: a name off this list is review's. A message that is the name alone is its label.
 * Each is a label in the catalogue (`aiApps.enabled`, `publish.fileTransfer.passphrase`), which
 * the test holds them to, so a renamed setting fails there rather than going unchecked.
 */
export const QUOTED_NAMES: readonly string[] = ["Let AI apps connect", "Key passphrase"];

/** A name's placeholder, such as {name} or {page}. */
const NAME_PLACEHOLDER = new RegExp(`\\{(?:${NAME_PLACEHOLDERS.join("|")})\\}`, "g");

/** A word just before a placeholder: a letter or digit, then spaces at most. */
const WORD_BEFORE = /[\p{L}\p{N}]\s*$/u;

/** A word just after a placeholder: spaces at most, then a letter or digit, or "'s". */
const WORD_AFTER = /^(?:\s*[\p{L}\p{N}]|['’][\p{L}])/u;

/**
 * Whether `text` puts a name's placeholder in running text without T7's quotes: a word just
 * before it or just after it ("Remove {name}…", "{name} is connected"), and not directly inside
 * “ and ”; or one of {@link QUOTED_NAMES} anywhere outside “ and ”, unless it is the whole text.
 * A placeholder with only punctuation, brackets or other placeholders beside it ("{name}",
 * "{name}, {kind}", "{name} ({url})", "Help: {title}") is a label, not running text.
 */
export function hasUnquotedName(text: string): boolean {
  // A listed name left once its quoted uses are taken out is an unquoted one.
  const unquoted = (name: string) => text.replaceAll(`“${name}”`, "“”").includes(name);
  if (QUOTED_NAMES.some((name) => text !== name && unquoted(name))) return true;
  return [...text.matchAll(NAME_PLACEHOLDER)].some(({ 0: placeholder, index }) => {
    const before = text.slice(0, index);
    const after = text.slice(index + placeholder.length);
    if (before.endsWith("“") && after.startsWith("”")) return false;
    return WORD_BEFORE.test(before) || WORD_AFTER.test(after);
  });
}

/** A comment that lets a name in running text under it go without quotes, with its reason. */
const NAMES_ESCAPE = /^\s*\/\/\s*names:\s*(\S.*)$/;

/**
 * A message with a name in running text and no quotes around it, or (with `escaped`) one let
 * through by its comment; or (with `unneeded`) a comment over a message with no such name.
 */
export type UnquotedNameViolation = UiStringViolation & {
  readonly escaped?: string;
  readonly unneeded?: true;
};

/**
 * Finds the messages in one file of the app's string catalogue that put a name in running text
 * without curly double quotation marks (T7, #1941): {@link hasUnquotedName}. A message with
 * `// names: <reason>` in the comments just above its key comes back with `escaped` set, and one
 * with that comment and no such name comes back with `unneeded`, so an escape doesn't outlive its
 * reason. Visitors' text is left alone. Each message is reported once. `file` is for reporting.
 */
export function findUnquotedNames(source: string, file: string): UnquotedNameViolation[] {
  const lines = source.split("\n");
  const messages = messagesIn(source).filter(({ key }) => !key.startsWith(VISITOR_TEXT));
  const lineNumbers = [...new Set(messages.map(({ line }) => line))];
  return lineNumbers.flatMap((line) => {
    const texts = messages.filter((message) => message.line === line);
    const first = texts[0];
    if (first === undefined) return [];
    const reason = reasonAbove(lines, line, NAMES_ESCAPE);
    const unquoted = texts.find(({ text }) => hasUnquotedName(text));
    if (unquoted === undefined) {
      return reason === undefined
        ? []
        : [{ file, line, where: first.key, text: first.text, escaped: reason, unneeded: true }];
    }
    return [
      {
        file,
        line,
        where: unquoted.key,
        text: unquoted.text,
        ...(reason === undefined ? {} : { escaped: reason }),
      },
    ];
  });
}

/** Checks every file of the string catalogue under `folder` with {@link findUnquotedNames}. */
export function checkCatalogueNames(folder: string, root: string): UnquotedNameViolation[] {
  return catalogueFilesButMain(folder).flatMap((path) =>
    findUnquotedNames(readFileSync(path, "utf8"), repoPath(root, path)),
  );
}

/** Whether `violation` fails the check: a name with no quotes or reason, or an unneeded escape. */
export function failsNames(violation: UnquotedNameViolation): boolean {
  return violation.escaped === undefined || violation.unneeded === true;
}

/** The report of names in running text without quotes, and of escapes with nothing to let by. */
export function formatUnquotedNames(violations: readonly UnquotedNameViolation[]): string {
  return [
    `${violations.length} message(s) put a name in running text without quotation marks, or keep an escape they no longer need (T7, research/product/01-terminology.md):`,
    ...violations.map(({ file, line, where, text, unneeded }) =>
      unneeded === true
        ? `  ${file}:${line}  ${where}: "${text}" (no unquoted name: remove its // names: comment)`
        : `  ${file}:${line}  ${where}: "${text}"`,
    ),
    "Write “{name}”, and pass the name itself: never one t() has quoted already. Where the name",
    "isn't the thing the message is about (the AI app doing it, T7), or isn't running text, say",
    "why in a comment just above it: // names: <reason>",
  ].join("\n");
}
