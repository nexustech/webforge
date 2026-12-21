// With `--catalogue`, `pnpm ui-strings` also fails on a count that isn't a plural (#1754): a
// message with `{count}` whose key isn't one of a plural's forms (`base.one`, `base.other`, as
// `plural()` picks them), and a plural's form with no `.other` or no `.one` beside it, unless
// `// count: <reason>` above it says why. A count picked by hand, "One" or "Many", can't be put
// into a language with more forms than English's two.

import { readFileSync } from "node:fs";
import { PLACEHOLDER } from "@webforge/i18n/lookup";
import { repoPath } from "@webforge/tools/lib/files";
import {
  catalogueFilesButMain,
  messagesIn,
  reasonAbove,
} from "@webforge/tools/ui-strings/catalogue";
import type { UiStringViolation } from "@webforge/tools/ui-strings/syntax";

/** A comment that lets the message under it through, with its reason. */
const COUNT_ESCAPE = /^\s*\/\/\s*count:\s*(\S.*)$/;

/** A key that is one of a plural's forms, its base the first group and its form the second. */
const PLURAL_FORM = /^(.+)\.(zero|one|two|few|many|other)$/;

/** What is wrong with a message: a count outside a plural, a form with no other, or no fault. */
type CountFault = "count" | "form" | "none";

/**
 * A count that isn't a plural, or a plural's form without the forms `plural()` needs; or, with
 * `fault` `none`, a `// count:` comment over a message that no longer needs it.
 */
export type CountViolation = UiStringViolation & {
  readonly fault: CountFault;
  readonly escaped?: string;
};

/** The names of the `{placeholders}` in `text`. */
function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? "");
}

/**
 * What is wrong with the message `key`, whose texts are `texts`, among the catalogue's `keys`: a
 * `{count}` outside a plural's form; a form (but `.other`, which a key names for its own sake too:
 * `link.held.other`) whose plural has no `.other` or no `.one`; or nothing.
 */
function faultOf(key: string, texts: readonly string[], keys: ReadonlySet<string>): CountFault {
  const form = PLURAL_FORM.exec(key);
  const base = form?.[1];
  const complete = base !== undefined && keys.has(`${base}.one`) && keys.has(`${base}.other`);
  if (texts.some((text) => placeholdersOf(text).includes("count")) && !complete) return "count";
  if (form !== null && form[2] !== "other" && !complete) return "form";
  return "none";
}

/**
 * Finds the counts in one file of the string catalogue that aren't plurals, given `keys`, every key
 * of the catalogue (a plural's forms may be in different files). A message with `// count:
 * <reason>` in the comments just above its key comes back with `escaped` set; one with that comment
 * and no fault comes back too, with `fault` `none`, so an escape doesn't outlive its fault. `file`
 * is used for reporting only.
 */
export function findCounts(
  source: string,
  file: string,
  keys: ReadonlySet<string>,
): CountViolation[] {
  const lines = source.split("\n");
  const messages = messagesIn(source);
  return messages.flatMap(({ key, text, line }, index) => {
    // A message's texts (both sides of a `?:`) are one message, reported once, at its first.
    if (messages.findIndex((message) => message.line === line) !== index) return [];
    const texts = messages.filter((message) => message.line === line).map((each) => each.text);
    const fault = faultOf(key, texts, keys);
    const reason = reasonAbove(lines, line, COUNT_ESCAPE);
    if (fault === "none" && reason === undefined) return [];
    return [
      { file, line, where: key, text, fault, ...(reason === undefined ? {} : { escaped: reason }) },
    ];
  });
}

/**
 * Checks every file of the string catalogue under `folder` with {@link findCounts}, but `main.ts`,
 * which `pnpm main-strings` copies from the others. Paths are relative to `root`.
 */
export function checkCatalogueCounts(folder: string, root: string): CountViolation[] {
  const sources = catalogueFilesButMain(folder).map((path) => ({
    path,
    source: readFileSync(path, "utf8"),
  }));
  const keys = new Set(sources.flatMap(({ source }) => messagesIn(source).map(({ key }) => key)));
  return sources.flatMap(({ path, source }) => findCounts(source, repoPath(root, path), keys));
}

/** Whether `violation` fails the check: a fault with no reason, or an unneeded escape. */
export function failsCounts(violation: CountViolation): boolean {
  return violation.escaped === undefined || violation.fault === "none";
}

/** What each fault is, as the report says it. */
const FAULTS: Readonly<Record<CountFault, string>> = {
  count: "a count outside a plural: make it base.one and base.other, read with plural()",
  form: "a plural's form with no .one or .other beside it: add the one missing",
  none: "no count to let through: remove its // count: comment",
};

/** The report of counts that aren't plurals, and of escapes with nothing to let through. */
export function formatCounts(violations: readonly CountViolation[]): string {
  return [
    `${violations.length} message(s) count something outside a plural, or keep an escape they no longer need (UI rules §9.5; docs/extending.md, Counts):`,
    ...violations.map(
      ({ file, line, where, text, fault }) =>
        `  ${file}:${line}  ${where}: "${text}" (${FAULTS[fault]})`,
    ),
    "A count goes through plural(base, n), with base.one and base.other, so a language with more",
    "forms can add them. A {count} that isn't a count of things is named for what it is ({total},",
    "{number}); one that must stay says why in a comment just above it: // count: <reason>",
  ].join("\n");
}
