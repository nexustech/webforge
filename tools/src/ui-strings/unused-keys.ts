// With `--catalogue`, `pnpm ui-strings` also fails on a key of the catalogue that nothing reads
// (#1976): read whole, through a literal ending in a dot that starts it, through a template whose
// fixed text starts it, or as a plural through its base, in any .ts, .tsx or .json git tracks or
// would add (an untracked one not ignored, #2379) outside the catalogues. An entry of a list about
// keys (`REFUSAL_KEYS`) isn't a read; `UNUSED_KEY_EXCEPTIONS` keeps a key on purpose, with why.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PLURAL_CATEGORIES } from "@webforge/i18n/lookup";
import { repoPath } from "@webforge/tools/lib/files";
import { catalogueFilesButMain, messagesIn } from "@webforge/tools/ui-strings/catalogue";
import { sourceFiles } from "@webforge/tools/ui-strings/source-files";

/** A key of the catalogue that nothing reads, kept on purpose, and why (#1976). */
export type UnusedKeyException = { readonly key: string; readonly why: string };

/**
 * Keys nothing in the repository reads that stay, each with its reason (#1976): a key read by a
 * name the unused-key pass can't follow, or one added for planned work not wired yet (name its
 * issue). An entry whose key is read, or gone, fails as stale.
 */
export const UNUSED_KEY_EXCEPTIONS: readonly UnusedKeyException[] = [
  {
    key: "tour.region",
    why: "the tour's cards as named regions, from #79's first part (PR 787); #79 is still open",
  },
];

/**
 * Lists that name keys without reading them (#1976): their entries aren't reads. The refusals'
 * lists (`reasons.ts`), and this check's own exceptions.
 */
const KEY_LISTS_NOT_READS: ReadonlySet<string> = new Set([
  "REFUSAL_KEYS",
  "REFUSALS_WITHOUT_ACTION",
  "UNUSED_KEY_EXCEPTIONS",
]);

/**
 * What the repository reads of the catalogue: each literal string whole, and a pattern for each
 * template literal with a dot in its fixed parts (`` `section.${kind}.label` ``).
 */
export type KeyReads = { readonly whole: Set<string>; readonly patterns: RegExp[] };

/** No reads yet. */
export function noKeyReads(): KeyReads {
  return { whole: new Set(), patterns: [] };
}

const escapeForPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A comment, a string or a template literal, taken in order, so a quote in a comment or `//` in a
 * string reads right. A lexer, not a parser: swc over every tracked file took 17 s, this well under
 * one, and a key is a plain string or a template's fixed text either way. It doesn't know regex
 * literals: a `//` in one reads as a comment, so a key later on that line goes unseen and is
 * reported unread. Put the key on a line of its own.
 */
const TOKENS =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

/** A template's `${…}`, with braces one level deep inside it. */
const SUBSTITUTION = /\$\{((?:[^{}]|\{[^{}]*\})*)\}/g;

/** Fixed text that could be part of a key: a letter or digit beside a dot. */
const KEY_LIKE = /[\p{L}\d]\.|\.[\p{L}]/u;

/** The declaration of a list that names keys without reading them, to its closing `]`. */
const KEY_LIST = new RegExp(
  `\\b(?:const|let|var)\\s+(?:${[...KEY_LISTS_NOT_READS].join("|")})\\b[^=]*=\\s*\\[[\\s\\S]*?\\n\\]`,
  "g",
);

/** Adds what `source`, a .ts or .tsx file, reads to `reads`; entries of key lists are left out. */
export function addSourceReads(source: string, reads: KeyReads): void {
  for (const [token] of source.replace(KEY_LIST, "").matchAll(TOKENS)) {
    if (token.startsWith("/")) continue;
    const body = token.slice(1, -1);
    if (!token.startsWith("`")) {
      reads.whole.add(body.replace(/\\(.)/g, "$1"));
      continue;
    }
    const fixed = body.split(SUBSTITUTION).filter((_, at) => at % 2 === 0);
    for (const [, inner] of body.matchAll(SUBSTITUTION)) {
      if (inner !== undefined) addSourceReads(inner, reads);
    }
    if (fixed.length === 1) reads.whole.add(fixed[0] ?? "");
    // Only a template that starts with a key's fixed text: `${id}.title` names no key of its own.
    else if (KEY_LIKE.test(fixed[0] ?? "")) {
      reads.patterns.push(new RegExp(`^${fixed.map(escapeForPattern).join(".+")}$`));
    }
  }
}

/**
 * Adds the strings in `json`, a data file, to `reads`: its values and its keys. Read by pattern,
 * not parsed, as some (`tsconfig.json`) hold comments.
 */
export function addJsonReads(json: string, reads: KeyReads): void {
  for (const [, text] of json.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
    if (text !== undefined) reads.whole.add(text.replace(/\\(.)/g, "$1"));
  }
}

/** A plural's endings: `t(key, { count })` reads `key.one`, `key.other` and the rest. */
const PLURAL = new RegExp(`\\.(${PLURAL_CATEGORIES.join("|")})$`);

/**
 * Whether `reads` reads `key`: whole, by a literal ending in a dot that starts it (`"publish.failed."
 * + reason`), or by a template. A literal without the dot isn't a start: `"site.settings"` is a
 * command's id, not the prefix of `site.settings.*`.
 */
function isRead(key: string, reads: KeyReads): boolean {
  if (reads.whole.has(key)) return true;
  const parts = key.split(".");
  for (let end = parts.length - 1; end >= 1; end--) {
    if (reads.whole.has(`${parts.slice(0, end).join(".")}.`)) return true;
  }
  if (reads.patterns.some((pattern) => pattern.test(key))) return true;
  const base = key.replace(PLURAL, "");
  return base !== key && isRead(base, reads);
}

/**
 * The keys among `keys` nothing reads but `exceptions` keeps, and the exceptions that are stale:
 * their key is read, or isn't in `keys` any more.
 */
export function unusedKeys(
  keys: readonly string[],
  reads: KeyReads,
  exceptions: readonly UnusedKeyException[] = UNUSED_KEY_EXCEPTIONS,
): { readonly unused: readonly string[]; readonly stale: readonly string[] } {
  const kept = new Set(exceptions.map((exception) => exception.key));
  const known = new Set(keys);
  return {
    unused: keys.filter((key) => !kept.has(key) && !isRead(key, reads)),
    stale: exceptions
      .map((exception) => exception.key)
      .filter((key) => !known.has(key) || isRead(key, reads)),
  };
}

/** A key of the catalogue nothing reads, where it's defined; or a stale exception (line 0). */
export type UnusedKeyViolation = {
  readonly file: string;
  readonly line: number;
  readonly key: string;
};

/**
 * The keys of the catalogue in `folder` that nothing in the repository at `root` reads (#1976):
 * every .ts, .tsx and .json ({@link sourceFiles}) outside the catalogues, tests and stories
 * included, with `UNUSED_KEY_EXCEPTIONS` let through; and any exception gone stale.
 */
export function checkUnusedKeys(folder: string, root: string): UnusedKeyViolation[] {
  const defined = catalogueFilesButMain(folder).flatMap((path) =>
    messagesIn(readFileSync(path, "utf8")).map(({ key, line }) => ({
      key,
      line,
      file: repoPath(root, path),
    })),
  );
  const catalogues = repoPath(root, resolve(folder, ".."));
  const reads = noKeyReads();
  for (const file of sourceFiles(root)) {
    if (/(^|\/)node_modules\//.test(file)) continue;
    if (new RegExp(`^${escapeForPattern(catalogues)}/[a-z]{2}/`).test(file)) continue;
    const text = readFileSync(resolve(root, file), "utf8");
    if (file.endsWith(".json")) addJsonReads(text, reads);
    else addSourceReads(text, reads);
  }
  const { unused, stale } = unusedKeys(
    defined.map(({ key }) => key),
    reads,
  );
  const missing = new Set(unused);
  return [
    ...defined.filter(({ key }) => missing.has(key)),
    ...stale.map((key) => ({ file: "UNUSED_KEY_EXCEPTIONS", line: 0, key })),
  ];
}

/** The report of keys nothing reads, and of stale exceptions. */
export function formatUnusedKeys(violations: readonly UnusedKeyViolation[]): string {
  return [
    `${violations.length} key(s) of the string catalogue that nothing reads (#1976):`,
    ...violations.map(({ file, line, key }) =>
      line === 0
        ? `  ${file}: ${key} is read now, or gone: remove its exception`
        : `  ${file}:${line}  ${key}`,
    ),
    "Delete a key nothing reads. One read by a name this can't follow, or added for planned work,",
    "goes in UNUSED_KEY_EXCEPTIONS (tools/src/ui-strings/unused-keys.ts) with why.",
  ].join("\n");
}
