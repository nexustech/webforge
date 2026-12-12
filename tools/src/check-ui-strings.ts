// UI-string guard: user-facing text in editor components must come from t() (CLAUDE.md, standards §4).
//
// Usage (see the root "ui-strings" script):
//   node tools/src/check-ui-strings.ts [--catalogue <folder>] <folder>...
//
// Fails on JSX text and on literal text in user-facing attributes and props (aria-label, title,
// placeholder, emptyText…), including inside `?:`, `&&`, `??` and template literals, in the .tsx
// files under the given folders. Tests and stories are skipped. With `--catalogue <folder>`, it
// also fails on a message of the string catalogue that spells out the app's name (`app.name`)
// rather than taking `{appName}` (#450). With `--no-title <folder>` (repeatable), it also fails on
// a `title` attribute on an element in that folder's .ts and .tsx files, in JSX or set with
// `setAttribute` (#1011): the browser's tooltip is slow, unstyled and never shown on focus, so the
// editor uses its own (frames keep theirs, which names them). `--no-title-property <folder>` also
// fails on `x.title = …` (not `document.title`), for code that writes the canvas frame's elements
// itself; elsewhere `.title` is mostly a page's. TypeScript 7 has no JavaScript compiler API, so
// the files are parsed with swc, as dependency-cruiser does (ADR 0001). `--class-rules <folder>`
// (repeatable) also checks the class names its .ts and .tsx files give elements against
// `CLASS_RULES` (#1734): one focus style, and no focus hidden with nothing in its place. In the
// .tsx files under the folders it checks, it also fails on an empty state written by hand (#1741):
// an element of muted text (`text-muted-foreground`) that holds only a message whose key says
// what's missing (`….empty`, `….none`, `….noMatch`, `….noPosts`…), where the shared `EmptyState`
// should be. `// empty state: <reason>` just above lets one through, listed on every run.
// With `--catalogue`, it also fails on a key of the catalogue that nothing reads (#1976): read
// whole, through a literal ending in a dot that starts it, through a template whose fixed text
// starts it, or as a plural through its base, in any .ts, .tsx or .json git tracks or would add
// (an untracked one not ignored, #2379) outside the catalogues. An entry of a list about keys
// (`REFUSAL_KEYS`) isn't a read; `UNUSED_KEY_EXCEPTIONS` keeps a key on purpose, with why. Also
// with `--catalogue`, it fails on a file of the app's or a package's source (not the catalogue's)
// that quotes a name before passing it to `t()`, through `history.namedItem` or `“${…}`, as the
// message quotes its own placeholders and would show it twice; `NAME_QUOTERS` lists the few that
// quote for a placeholder the catalogue's check doesn't cover, with why, and an entry whose file no
// longer does fails too (#1941, #2151).
//
// This file has no relative imports so Node can run it directly with type stripping.

import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseSync } from "@swc/core";
import { AVOIDED_WORDS } from "@webforge/i18n/avoided-words";
import { checkFolders as checkEach, listFiles, repoPath } from "@webforge/tools/lib/files";

/**
 * Last words of attribute or prop names whose value is shown to (or read out for) people: `title`,
 * `aria-label`, `placeholder`, `alt`, and our own components' props such as `emptyText`,
 * `tooltip` or `ariaLabel`. `textAlign` ends in "align", so it is not one of them.
 */
export const USER_FACING_WORDS: ReadonlySet<string> = new Set([
  "alt",
  "caption",
  "description",
  "heading",
  "hint",
  "label",
  "message",
  "placeholder",
  "roledescription",
  "text",
  "title",
  "tooltip",
  "valuetext",
]);

/** Whether a JSX attribute or prop named `name` holds user-facing text. */
export function isUserFacingAttribute(name: string): boolean {
  if (name.startsWith("data-")) {
    return false;
  }
  const last = name.split(/[-_]|(?=[A-Z])/).at(-1) ?? name;
  return USER_FACING_WORDS.has(last.toLowerCase());
}

/** A hard-coded user-facing string. */
export type UiStringViolation = {
  readonly file: string;
  readonly line: number;
  /** `text` for JSX text, otherwise the attribute's name. */
  readonly where: string;
  readonly text: string;
};

type Span = { readonly start: number; readonly end: number };
type AstNode = { readonly type: string; readonly span?: Span; readonly [key: string]: unknown };

/** Text a person would read: anything with a letter in it. Punctuation and symbols alone are fine. */
const READABLE = /\p{L}/u;

function isNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && typeof (value as AstNode).type === "string";
}

/**
 * The literal text an expression can put on screen: string literals, the fixed parts of template
 * literals, and both branches of `?:`, `&&`, `||` and `??`. Calls such as `t("key")` give none.
 */
function literalTexts(node: unknown): string[] {
  if (!isNode(node)) {
    return [];
  }
  switch (node.type) {
    case "StringLiteral":
      return typeof node.value === "string" ? [node.value] : [];
    case "TemplateLiteral": {
      const quasis = Array.isArray(node.quasis) ? node.quasis : [];
      const fixed = quasis
        .map((quasi: unknown) =>
          isNode(quasi) && typeof quasi.cooked === "string" ? quasi.cooked : "",
        )
        .join(" ");
      return [fixed];
    }
    case "ConditionalExpression":
      return [...literalTexts(node.consequent), ...literalTexts(node.alternate)];
    case "BinaryExpression":
      return node.operator === "&&" || node.operator === "||" || node.operator === "??"
        ? [...literalTexts(node.left), ...literalTexts(node.right)]
        : [];
    case "ParenthesisExpression":
    case "TsAsExpression":
    case "TsSatisfiesExpression":
    case "TsConstAssertion":
      return literalTexts(node.expression);
    default:
      return [];
  }
}

/** The literal texts of a JSX attribute value (`"x"` or `{expression}`). */
function attributeTexts(value: unknown): string[] {
  if (isNode(value) && value.type === "JSXExpressionContainer") {
    return literalTexts(value.expression);
  }
  return literalTexts(value);
}

function attributeName(name: unknown): string | null {
  if (isNode(name) && name.type === "Identifier" && typeof name.value === "string") {
    return name.value;
  }
  return null;
}

function* walk(node: unknown): Generator<AstNode> {
  if (Array.isArray(node)) {
    for (const child of node) {
      yield* walk(child);
    }
    return;
  }
  if (!isNode(node)) {
    return;
  }
  yield node;
  for (const [key, child] of Object.entries(node)) {
    if (key !== "span" && typeof child === "object" && child !== null) {
      yield* walk(child);
    }
  }
}

/** `source` parsed, with the line each span starts on. */
function parsed(source: string, tsx: boolean) {
  // swc reports UTF-8 byte offsets that keep counting across parses. A leading `;` gives the
  // module a first token at byte 0, so offsets can be made relative to the file.
  const ast = parseSync(`;${source}`, { syntax: "typescript", tsx });
  const base = ast.span.start + 1;
  const bytes = Buffer.from(source);
  const lineAt = (span: Span | undefined): number =>
    span === undefined
      ? 0
      : bytes
          .subarray(0, Math.max(0, span.start - base))
          .toString()
          .split("\n").length;
  return { ast, lineAt };
}

/**
 * Finds hard-coded user-facing strings in one TSX source file. `file` is used for reporting only.
 */
export function findUiStrings(source: string, file: string): UiStringViolation[] {
  const { ast, lineAt } = parsed(source, true);
  const violations: UiStringViolation[] = [];
  const report = (node: AstNode, where: string, text: string) => {
    if (READABLE.test(text)) {
      violations.push({ file, line: lineAt(node.span), where, text: text.trim() });
    }
  };

  for (const node of walk(ast)) {
    if (node.type === "JSXText" && typeof node.value === "string") {
      report(node, "text", node.value);
    } else if (
      (node.type === "JSXElement" || node.type === "JSXFragment") &&
      Array.isArray(node.children)
    ) {
      // {"Literal"} as a child is JSX text in disguise.
      for (const child of node.children) {
        if (isNode(child) && child.type === "JSXExpressionContainer") {
          for (const text of literalTexts(child.expression)) report(child, "text", text);
        }
      }
    } else if (node.type === "JSXAttribute") {
      const name = attributeName(node.name);
      if (name !== null && isUserFacingAttribute(name)) {
        for (const text of attributeTexts(node.value)) report(node, name, text);
      }
    }
  }
  return violations.toSorted((a, b) => a.line - b.line);
}

/** The catalogue's messages in one file of it: each property's key, text and line. */
function messagesIn(source: string): { key: string; text: string; line: number }[] {
  const { ast, lineAt } = parsed(source, false);
  return [...walk(ast)].flatMap((node) => {
    if (node.type !== "KeyValueProperty" || !isNode(node.key)) return [];
    const { key } = node;
    if (key.type !== "StringLiteral" || typeof key.value !== "string") return [];
    const name = key.value;
    return literalTexts(node.value).map((text) => ({ key: name, text, line: lineAt(key.span) }));
  });
}

/** Elements whose `title` isn't a tooltip: it names the frame for screen readers. */
const TITLED_ELEMENTS: ReadonlySet<string> = new Set(["iframe", "frame"]);

/** The tag of a JSX element's opening, when it's an HTML or SVG element (lower case), else null. */
function intrinsicTag(opening: unknown): string | null {
  if (!isNode(opening) || !isNode(opening.name)) return null;
  const name = opening.name;
  return name.type === "Identifier" && typeof name.value === "string" && /^[a-z]/.test(name.value)
    ? name.value
    : null;
}

/** Whether `node` is the string `"title"`, or the name `title`. */
function isTitle(node: unknown): boolean {
  return (
    isNode(node) &&
    (node.type === "Identifier" || node.type === "StringLiteral") &&
    node.value === "title"
  );
}

/** Whether an object literal in `node` has a `title` key, written out or shorthand (`{ title }`). */
function hasTitleKey(node: unknown): boolean {
  return [...walk(node)].some(
    (part) =>
      part.type === "ObjectExpression" &&
      Array.isArray(part.properties) &&
      part.properties.some(
        (property: unknown) =>
          isNode(property) &&
          ((property.type === "Identifier" && isTitle(property)) ||
            (property.type === "KeyValueProperty" && isTitle(property.key))),
      ),
  );
}

/** Whether `node` is a member `x.title` or `x["title"]`, other than `document.title`. */
function isTitleMember(node: unknown): boolean {
  if (!isNode(node) || node.type !== "MemberExpression") return false;
  const { object, property } = node;
  const named =
    isNode(property) &&
    (property.type === "Computed"
      ? isTitle(property.expression)
      : property.type === "Identifier" && isTitle(property));
  // The document's title is the window's name, not a tooltip.
  const document = isNode(object) && object.type === "Identifier" && object.value === "document";
  return named && !document;
}

/** Where a DOM call or assignment sets an element's `title`, and how. */
function domTitle(node: AstNode, properties: boolean): string | null {
  if (node.type === "CallExpression") {
    const { callee } = node;
    // swc's arguments are `{ spread, expression }`, with no `type` of their own.
    const first: unknown = Array.isArray(node.arguments) ? node.arguments[0] : undefined;
    const name =
      typeof first === "object" && first !== null && "expression" in first
        ? first.expression
        : undefined;
    const setter =
      isNode(callee) &&
      callee.type === "MemberExpression" &&
      isNode(callee.property) &&
      callee.property.type === "Identifier" &&
      callee.property.value === "setAttribute";
    return setter && isNode(name) && name.type === "StringLiteral" && isTitle(name)
      ? 'setAttribute("title")'
      : null;
  }
  if (properties && node.type === "AssignmentExpression" && isTitleMember(node.left)) {
    return ".title =";
  }
  return null;
}

/**
 * Finds `title` attributes on elements in one source file (#1011): the editor shows its own
 * tooltips (`Button`'s `tooltip`, `WithTooltip`, the canvas's `data-wf-tip`). It finds them in JSX
 * (written out, or a key of an object spread onto the element) and set by `setAttribute`; with
 * `properties`, also set as a property (`element.title = …`), for code that writes the frame's
 * elements itself, where nothing else has a `title` to set. A component's `title` prop (a
 * dialog's) is no attribute and passes, as do frames, whose `title` names them. `file` says
 * whether it's TSX, and is used for reporting.
 */
export function findTitleAttributes(
  source: string,
  file: string,
  { properties = false }: { readonly properties?: boolean } = {},
): UiStringViolation[] {
  const { ast, lineAt } = parsed(source, file.endsWith(".tsx"));
  const violations: UiStringViolation[] = [];
  for (const node of walk(ast)) {
    const set = domTitle(node, properties);
    if (set !== null) {
      violations.push({ file, line: lineAt(node.span), where: set, text: "title" });
      continue;
    }
    if (node.type !== "JSXOpeningElement") continue;
    const tag = intrinsicTag(node);
    if (tag === null || TITLED_ELEMENTS.has(tag) || !Array.isArray(node.attributes)) continue;
    for (const attribute of node.attributes) {
      if (!isNode(attribute)) continue;
      const titled =
        attribute.type === "JSXAttribute"
          ? attributeName(attribute.name) === "title"
          : hasTitleKey(attribute);
      if (titled) {
        // swc gives a spread its place as `spread`, not `span`.
        const span = attribute.span ?? (attribute.spread as Span | undefined);
        violations.push({ file, line: lineAt(span), where: `<${tag} title>`, text: "title" });
      }
    }
  }
  return violations.toSorted((a, b) => a.line - b.line);
}

/** Whether a file's `title`s are checked: sources, TS or TSX, not their tests or stories. */
export function isTitleCheckedFile(path: string): boolean {
  return /\.tsx?$/.test(path) && !/\.(test|stories|d)\.tsx?$/.test(path);
}

/**
 * Checks every file under `folders` with {@link findTitleAttributes}, and under `propertyFolders`
 * with its `properties` too, relative to `root`.
 */
export function checkTitleFolders(
  folders: readonly string[],
  root: string,
  propertyFolders: readonly string[] = [],
): UiStringViolation[] {
  const check = (within: readonly string[], properties: boolean) =>
    checkEach(within, root, isTitleCheckedFile, (text, path) =>
      findTitleAttributes(text, path, { properties }),
    );
  return [...check(folders, false), ...check(propertyFolders, true)];
}

/** One line per `title` attribute, for the terminal. */
export function formatTitleViolations(violations: readonly UiStringViolation[]): string {
  const lines = violations.map(
    (violation) => `  ${violation.file}:${violation.line}  ${violation.where}`,
  );
  return [
    `Found ${violations.length} title attribute(s). Use Button's tooltip, WithTooltip, or data-wf-tip on the canvas (#1011):`,
    ...lines,
  ].join("\n");
}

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

/** Whether a file is one of the string catalogue's: its messages, not their tests. */
export function isCatalogueFile(name: string): boolean {
  return name.endsWith(".ts") && !name.endsWith(".test.ts");
}

/**
 * The string catalogue's files under `folder` but its own `main.ts`, which `pnpm main-strings`
 * copies from the others.
 */
function catalogueFilesButMain(folder: string): string[] {
  const main = resolve(folder, "main.ts");
  return listFiles(folder, isCatalogueFile).filter((path) => resolve(path) !== main);
}

/**
 * A name in straight or curly single quotation marks: a placeholder, such as `{name}`, in `'…'`,
 * `"…"` or `‘…’`. Names take curly double ones, “{name}” (#1445).
 *
 * It catches a mark directly beside a placeholder only. A quoted phrase around one
 * (`'{name} copy'`) or a literal name in straight quotes (`'Home'`) isn't caught: those are left
 * to review, as no pattern can tell a quoted name from an apostrophe.
 */
const NOT_CURLY_DOUBLE = /(['"‘’])\{[A-Za-z]+\}(['"‘’])/;

/** Text a site's visitors read, in its own catalogues, with each language's own quotation marks. */
const VISITOR_TEXT = "siteText.";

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

/**
 * The reason in the comments just above line `line` (1-based) of `lines` that `comment` matches
 * (its first group), if one of them does: `// words: <reason>`, `// names: <reason>`.
 */
function reasonAbove(lines: readonly string[], line: number, comment: RegExp): string | undefined {
  for (let index = line - 2; index >= 0; index -= 1) {
    const text = lines[index] ?? "";
    if (!/^\s*\/\//.test(text)) return undefined;
    const reason = comment.exec(text)?.[1];
    if (reason !== undefined) return reason.trim();
  }
  return undefined;
}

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

/**
 * The files that may quote a name before passing it to `t()` (#1941), with why. A message quotes
 * its own name's placeholders, so a caller passes the name itself; these quote one for a
 * placeholder the catalogue's check doesn't cover. Through `history.namedItem`, or by hand in a
 * template literal (`“${title}”`).
 */
export const NAME_QUOTERS: Readonly<Record<string, string>> = {
  "apps/desktop/src/renderer/editor/labels.ts":
    "quotedName: {item}, a kind word or a name in quotes (D2)",
  "apps/desktop/src/renderer/clipboard/element-clipboard.ts":
    "the {item} of cantPaste and of a cut copy",
  "apps/desktop/src/renderer/media/MediaPanel.tsx": "{names}, a list of names each in quotes",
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
        : `  NAME_QUOTERS in tools/src/check-ui-strings.ts: "${violation.file}" no longer quotes a name before t(): delete its entry`,
    ),
    "A message quotes its own name's placeholders, so pass the name itself, or it shows quoted",
    "twice. Only for a placeholder the catalogue's check doesn't cover, add the file to",
    "NAME_QUOTERS with why.",
  ].join("\n");
}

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
const PLURAL = /\.(zero|one|two|few|many|other)$/;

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

/**
 * The repository's .ts, .tsx and .json files, as paths from `root`: those git tracks and those it
 * doesn't yet but would (not ignored), so a new feature's strings are read before `git add`, as a
 * scaffold's are before its files are committed (#2379). Only files, on disk: one deleted but not
 * yet staged is still tracked, and reading it would stop the check; and a submodule's folder (a
 * gitlink in the index) is listed by `--cached` under its own name, "nested.ts" matching `*.ts`.
 * An untracked checkout of its own, which `--others` would list as a folder ending in "/", the
 * patterns never match; the "/" test is a defence, should a pattern ever be a folder's. A path a
 * merge conflict holds in several stages is listed once (`--deduplicate`), not once a stage.
 */
export function sourceFiles(root: string): string[] {
  const listed = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--deduplicate",
      "--",
      "*.ts",
      "*.tsx",
      "*.json",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  return listed
    .split("\0")
    .filter(
      (file) =>
        file !== "" &&
        !file.endsWith("/") &&
        statSync(resolve(root, file), { throwIfNoEntry: false })?.isFile() === true,
    );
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
    "goes in UNUSED_KEY_EXCEPTIONS (tools/src/check-ui-strings.ts) with why.",
  ].join("\n");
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

/**
 * A rule on the class names one element takes (#1734): a class it may have only with another
 * beside it, or not at all. The classes of one element are those of one `cn(…)`, `cva(…)` or
 * `clsx(…)` call, or of one string outside such a call, as a `className="…"`. A class is matched
 * with its variants (`focus-visible:`, `group-focus-visible:`…) taken off; `variants`, when given,
 * says which of them the rule is about.
 */
export type ClassRule = {
  readonly name: string;
  /** The class the rule is about, without its variants. */
  readonly match: RegExp;
  /** The variants it is about, when only some: any of them. */
  readonly variants?: RegExp;
  /** A class, without its variants, that must be beside it; with none, it is never allowed. */
  readonly needs?: RegExp;
  /** What is wrong, and what to do instead. */
  readonly message: string;
  /**
   * The comment that lets one element through, on its line or the two above it, with its reason
   * after it: `// focus: shown by the item's highlight`. Each one let through is listed.
   */
  readonly escape?: string;
};

/** The class name rules (UI rules §8.4, #1734). #1741 adds its rows here. */
export const CLASS_RULES: readonly ClassRule[] = [
  {
    name: "focus hidden",
    match: /^outline-(?:none|hidden)$/,
    needs: /^focus-ring(?:-inset)?$/,
    message:
      "hides the keyboard's focus with nothing in its place: add `focus-visible:focus-ring` (or `focus-ring-inset`), or say what shows it with `// focus: shown by <what>`",
    escape: "focus: shown by",
  },
  {
    name: "second focus style",
    match: /^-?(?:ring|outline)(?:-(?!none$|hidden$)|$)/,
    variants: /^(?:(?:group-|peer-)?focus(?:-visible|-within)?|has-\[[^\]]*:focus(?:-visible)?\])$/,
    message: "is a second focus style: use `focus-visible:focus-ring` (or `focus-ring-inset`)",
  },
];

/** A broken class name rule, or (with `escaped`) one let through by its comment. */
export type ClassRuleViolation = {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  /** The class that breaks it. */
  readonly className: string;
  readonly message: string;
  /** The reason its comment gives, when it was let through. */
  readonly escaped?: string;
};

const CLASS_LIST_CALLS: ReadonlySet<string> = new Set(["cn", "cva", "clsx"]);

/** A class name's variants and the class itself: `group-focus-visible:ring-2` → […, `ring-2`]. */
function variantsOf(className: string): { variants: string[]; base: string } {
  // Split at the colons outside brackets: `has-[:focus-visible]:outline-2` has one variant.
  const variants: string[] = [];
  let depth = 0;
  let part = "";
  for (const char of className) {
    if (char === "[") depth += 1;
    else if (char === "]") depth -= 1;
    if (char === ":" && depth === 0) {
      variants.push(part);
      part = "";
    } else {
      part += char;
    }
  }
  return { variants, base: part };
}

/**
 * Every node in `node`, as {@link walk} gives them, and also those inside the parts of the tree
 * that aren't nodes themselves, as a call's arguments (`{ spread, expression }`).
 */
function* walkAll(node: unknown): Generator<AstNode> {
  if (Array.isArray(node)) {
    for (const child of node) yield* walkAll(child);
    return;
  }
  if (typeof node !== "object" || node === null) return;
  if (isNode(node)) yield node;
  for (const [key, child] of Object.entries(node)) {
    if (key !== "span" && typeof child === "object" && child !== null) yield* walkAll(child);
  }
}

/** The text of a string literal, or of a template literal's fixed part; none for other nodes. */
function classText(node: AstNode): string | undefined {
  if (node.type === "StringLiteral") return typeof node.value === "string" ? node.value : undefined;
  if (node.type === "TemplateElement") {
    return typeof node.cooked === "string" ? node.cooked : undefined;
  }
  return undefined;
}

/** The string literals and template literals' fixed parts in `node`, at any depth. */
function stringsIn(node: unknown): AstNode[] {
  return [...walkAll(node)].filter((each) => classText(each) !== undefined);
}

/**
 * Checks the classes of each element in one .ts or .tsx source file against `rules`. `file` is
 * used for reporting only. Elements let through by a rule's comment come back with `escaped` set.
 */
export function findClassRuleViolations(
  source: string,
  file: string,
  rules: readonly ClassRule[] = CLASS_RULES,
): ClassRuleViolation[] {
  const { ast, lineAt } = parsed(source, file.endsWith(".tsx"));
  const lines = source.split("\n");
  const listed = new Set<AstNode>();
  const lists: AstNode[][] = [];
  for (const node of walkAll(ast)) {
    if (
      node.type === "CallExpression" &&
      isNode(node.callee) &&
      node.callee.type === "Identifier" &&
      typeof node.callee.value === "string" &&
      CLASS_LIST_CALLS.has(node.callee.value)
    ) {
      const strings = stringsIn(node.arguments).filter((each) => !listed.has(each));
      for (const each of strings) listed.add(each);
      lists.push(strings);
    }
  }
  // A template literal outside those calls is one element's classes, as a string is.
  for (const node of walkAll(ast)) {
    if (node.type !== "TemplateLiteral") continue;
    const parts = stringsIn(node.quasis).filter((each) => !listed.has(each));
    for (const each of parts) listed.add(each);
    if (parts.length > 0) lists.push(parts);
  }
  for (const node of walkAll(ast)) {
    if (node.type === "StringLiteral" && !listed.has(node)) lists.push([node]);
  }

  const violations: ClassRuleViolation[] = [];
  for (const list of lists) {
    const classes = list.flatMap((node) =>
      (classText(node) ?? "")
        .split(/\s+/)
        .filter((name) => name !== "")
        .map((name) => ({ name, node })),
    );
    for (const rule of rules) {
      const { needs, variants: about, escape: escapeWord } = rule;
      for (const { name, node } of classes) {
        const { variants, base } = variantsOf(name);
        if (!rule.match.test(base)) continue;
        if (about !== undefined && !variants.some((each) => about.test(each))) continue;
        if (needs !== undefined && classes.some((each) => needs.test(variantsOf(each.name).base))) {
          continue;
        }
        const line = lineAt(node.span);
        const around = lines.slice(Math.max(0, line - 3), line).join("\n");
        const reason =
          escapeWord === undefined
            ? undefined
            : new RegExp(`(?://|/\\*)[ \\t]*${escapeWord}[ \\t]+([^*\\n]+)`)
                .exec(around)?.[1]
                ?.trim();
        violations.push({
          file,
          line,
          rule: rule.name,
          className: name,
          message: rule.message,
          ...(reason === undefined ? {} : { escaped: reason }),
        });
      }
    }
  }
  return violations.toSorted((a, b) => a.line - b.line);
}

/**
 * The last part of a message's key that says what's missing, the words of an empty state:
 * `layers.empty`, `aiApps.none`, `add.noMatch`, `blog.noPosts` (#1741).
 */
const EMPTY_KEY = /\.(?:empty|none|no[A-Z][A-Za-z]*)$/;

/** The comment that lets one hand-written empty state through, with its reason. */
const EMPTY_STATE_ESCAPE = /(?:\/\/|\/\*|\{\/\*)[ \t]*empty state:[ \t]+([^*\n]+)/;

/** An empty state written by hand, or (with `escaped`) one let through by its comment. */
export type EmptyStateViolation = {
  readonly file: string;
  readonly line: number;
  /** The key of the message it shows. */
  readonly key: string;
  /** The reason its comment gives, when it was let through. */
  readonly escaped?: string;
};

/** The keys of the `t()` messages `node` shows: a call, or either branch of a `?:`. */
function shownKeys(node: unknown): string[] {
  if (!isNode(node)) return [];
  if (node.type === "ParenthesisExpression") return shownKeys(node.expression);
  if (node.type === "ConditionalExpression") {
    return [...shownKeys(node.consequent), ...shownKeys(node.alternate)];
  }
  if (
    node.type !== "CallExpression" ||
    !isNode(node.callee) ||
    node.callee.type !== "Identifier" ||
    node.callee.value !== "t" ||
    !Array.isArray(node.arguments)
  ) {
    return [];
  }
  const first: unknown = node.arguments[0];
  const key =
    typeof first === "object" && first !== null && "expression" in first ? first.expression : null;
  return isNode(key) && key.type === "StringLiteral" && typeof key.value === "string"
    ? [key.value]
    : [];
}

/**
 * Empty states written by hand in one .tsx source file (#1741): an element of muted text that
 * holds nothing but a message whose key says what's missing, where `EmptyState` should be. Those
 * let through by `// empty state: <reason>` come back with `escaped` set.
 */
export function findEmptyStates(source: string, file: string): EmptyStateViolation[] {
  const { ast, lineAt } = parsed(source, true);
  const lines = source.split("\n");
  const found: EmptyStateViolation[] = [];
  for (const node of walkAll(ast)) {
    if (node.type !== "JSXElement" || !isNode(node.opening)) continue;
    const attributes = Array.isArray(node.opening.attributes) ? node.opening.attributes : [];
    const muted = attributes.some(
      (attribute: unknown) =>
        isNode(attribute) &&
        attribute.type === "JSXAttribute" &&
        attributeName(attribute.name) === "className" &&
        stringsIn(attribute.value).some((each) =>
          (classText(each) ?? "").split(/\s+/).includes("text-muted-foreground"),
        ),
    );
    if (!muted || !Array.isArray(node.children)) continue;
    const content = node.children.filter(
      (child: unknown) =>
        !(isNode(child) && child.type === "JSXText" && String(child.value).trim() === ""),
    );
    const only: unknown = content.length === 1 ? content[0] : null;
    if (!isNode(only) || only.type !== "JSXExpressionContainer") continue;
    const key = shownKeys(only.expression).find((each) => EMPTY_KEY.test(each));
    if (key === undefined) continue;
    const line = lineAt(node.span);
    // On the line directly above, so it can't let a neighbour through too.
    const reason = EMPTY_STATE_ESCAPE.exec(lines[line - 2] ?? "")?.[1]?.trim();
    found.push({ file, line, key, ...(reason === undefined ? {} : { escaped: reason }) });
  }
  return found.toSorted((a, b) => a.line - b.line);
}

/** Checks every .tsx file under `folders` for hand-written empty states. Paths relative to `root`. */
export function checkEmptyStateFolders(
  folders: readonly string[],
  root: string,
): EmptyStateViolation[] {
  return checkEach(folders, root, isCheckedFile, findEmptyStates);
}

/** An empty state let through, by its file (from the root) and its message's key. */
export type PinnedEmptyState = { readonly file: string; readonly key: string };

/**
 * The empty states written by hand that `// empty state: <reason>` lets through, pinned (#2427):
 * a new escape, or one of these going, fails the check until this list is updated in the same PR.
 * So does a folder left with a stray file after its panels moved out. The reasons stay in the
 * source's comments.
 */
export const EMPTY_STATES_LET_THROUGH: readonly PinnedEmptyState[] = [
  { file: "apps/desktop/src/renderer/site/PagesPanel.tsx", key: "blog.noPosts" },
  {
    file: "apps/desktop/src/renderer/site/SearchResultCard.tsx",
    key: "pageSettings.preview.noDescription",
  },
  { file: "apps/desktop/src/renderer/site/ShareCard.tsx", key: "pageSettings.preview.noImage" },
  { file: "apps/desktop/src/renderer/start/QuickStartDialog.tsx", key: "quickStart.noType" },
  { file: "apps/desktop/src/renderer/start/StartScreen.tsx", key: "site.start.noRecent" },
  {
    file: "apps/desktop/src/renderer/theme/studio/StudioOneOffColours.tsx",
    key: "theme.studio.oneOff.none",
  },
  {
    file: "apps/desktop/src/renderer/theme/studio/StudioOwnColours.tsx",
    key: "theme.studio.own.none",
  },
];

/**
 * How the empty states let through in `found` differ from `pinned`: those let through that it
 * doesn't list, and its entries no longer let through. Only entries in `folders` (paths from the
 * root, as `found`'s are) count as gone, so a run over other folders isn't held to them.
 */
export function checkLetThrough(
  found: readonly EmptyStateViolation[],
  folders: readonly string[],
  pinned: readonly PinnedEmptyState[] = EMPTY_STATES_LET_THROUGH,
): { added: EmptyStateViolation[]; gone: PinnedEmptyState[] } {
  const id = (each: PinnedEmptyState) => `${each.file}\0${each.key}`;
  const escaped = found.filter((each) => each.escaped !== undefined);
  const pinnedIds = new Set(pinned.map(id));
  const foundIds = new Set(escaped.map(id));
  const within = (file: string) =>
    folders.some((folder) => file.startsWith(`${folder.replace(/\/+$/, "")}/`));
  return {
    added: escaped.filter((each) => !pinnedIds.has(id(each))),
    gone: pinned
      .filter((each) => within(each.file) && !foundIds.has(id(each)))
      .map((each) => ({ file: each.file, key: each.key })),
  };
}

/** The empty states let through that changed, for the terminal. */
export function formatLetThrough(changed: ReturnType<typeof checkLetThrough>): string {
  return [
    "The empty states let through have changed (#2427). Update EMPTY_STATES_LET_THROUGH in tools/src/check-ui-strings.ts in the same PR, and say why in its description:",
    ...changed.added.map(
      (each) => `  added: ${each.file}:${each.line}  ${each.key}: ${each.escaped ?? ""}`,
    ),
    ...changed.gone.map((each) => `  gone: ${each.file}  ${each.key}`),
  ].join("\n");
}

/** A folder option of `pnpm ui-strings`: its name, the folders given and the files its pass reads. */
export type FolderOption = {
  readonly option: string;
  readonly folders: readonly string[];
  readonly keep: (name: string) => boolean;
};

/**
 * The folders that hold no file their option's pass reads, each as `<option> <folder>`. A folder
 * that's gone throws, but one whose sources moved out would find nothing and pass, so the check
 * refuses it (#2423, #2427).
 */
export function foldersWithNothingToCheck(options: readonly FolderOption[]): string[] {
  return options.flatMap(({ option, folders, keep }) =>
    folders
      .filter((folder) => listFiles(folder, keep).length === 0)
      .map((folder) => `${option} ${folder}`),
  );
}

/** The folders with nothing to check, for the terminal. */
export function formatFoldersWithNothingToCheck(bare: readonly string[]): string {
  return [
    `Nothing to check in ${bare.length} folder(s) given to pnpm ui-strings: each holds no file its pass reads. If the sources moved, point the option in package.json's ui-strings script at where they are now (#2427):`,
    ...bare.map((each) => `  ${each}`),
  ].join("\n");
}

/** One line per hand-written empty state, for the terminal. */
export function formatEmptyStateViolations(violations: readonly EmptyStateViolation[]): string {
  return [
    `Found ${violations.length} empty state(s) written by hand. Use EmptyState from @webforge/editor-ui, with the next step in its words (UI rules §8.1, #1741), or say why not with \`// empty state: <reason>\`:`,
    ...violations.map((violation) => `  ${violation.file}:${violation.line}  ${violation.key}`),
  ].join("\n");
}

/** Whether a file's class names are checked: sources, not their tests or stories. */
export function isClassCheckedFile(path: string): boolean {
  return /\.tsx?$/.test(path) && !/\.(test|stories)\.tsx?$/.test(path) && !path.endsWith(".d.ts");
}

/** Checks every file under `folders` against {@link CLASS_RULES}. Paths are relative to `root`. */
export function checkClassFolders(folders: readonly string[], root: string): ClassRuleViolation[] {
  return checkEach(folders, root, isClassCheckedFile, findClassRuleViolations);
}

/** One line per broken rule, for the terminal. */
export function formatClassRuleViolations(violations: readonly ClassRuleViolation[]): string {
  return [
    `Found ${violations.length} class name(s) against the rules (UI rules §8.4, #1734):`,
    ...violations.map(
      (violation) =>
        `  ${violation.file}:${violation.line}  ${violation.className} ${violation.message}`,
    ),
  ].join("\n");
}

/** Whether a file is checked: component sources, not their tests or stories. */
export function isCheckedFile(path: string): boolean {
  return path.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(path);
}

/** Checks every file under `folders`. Paths in the result are relative to `root`. */
export function checkFolders(folders: readonly string[], root: string): UiStringViolation[] {
  return checkEach(folders, root, isCheckedFile, findUiStrings);
}

/** One line per violation, for the terminal. */
export function formatUiStringViolations(violations: readonly UiStringViolation[]): string {
  const lines = violations.map(
    (violation) =>
      `  ${violation.file}:${violation.line}  ${violation.where}: ${JSON.stringify(violation.text)}`,
  );
  return [
    `Found ${violations.length} hard-coded UI string(s). Add a key to packages/i18n/src/en/ and use t():`,
    ...lines,
  ].join("\n");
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

function main(): void {
  const args = process.argv.slice(2);
  const folders: string[] = [];
  const titled: string[] = [];
  const titledProperties: string[] = [];
  const classChecked: string[] = [];
  const emptyChecked: string[] = [];
  let catalogue: string | undefined;
  let missing = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (
      arg === "--catalogue" ||
      arg === "--no-title" ||
      arg === "--no-title-property" ||
      arg === "--class-rules" ||
      arg === "--empty-states"
    ) {
      const value = args[index + 1];
      index += 1;
      if (value === undefined) missing = true;
      else if (arg === "--catalogue") catalogue = value;
      else if (arg === "--no-title") titled.push(value);
      else if (arg === "--class-rules") classChecked.push(value);
      else if (arg === "--empty-states") emptyChecked.push(value);
      else titledProperties.push(value);
    } else {
      folders.push(arg);
    }
  }
  if (folders.length === 0 || missing) {
    console.error(
      "Usage: node tools/src/check-ui-strings.ts [--catalogue <folder>] [--no-title <folder>]... [--no-title-property <folder>]... [--class-rules <folder>]... [--empty-states <folder>]... <folder>... Run it from the repository's root, as EMPTY_STATES_LET_THROUGH's paths are from there.",
    );
    process.exitCode = 2;
    return;
  }
  // Before any pass reads a file, so a misconfigured folder shows whatever else fails (#2427).
  const bare = foldersWithNothingToCheck([
    {
      option: "--catalogue",
      folders: catalogue === undefined ? [] : [catalogue],
      keep: isCatalogueFile,
    },
    { option: "--no-title", folders: titled, keep: isTitleCheckedFile },
    { option: "--no-title-property", folders: titledProperties, keep: isTitleCheckedFile },
    { option: "--class-rules", folders: classChecked, keep: isClassCheckedFile },
    { option: "--empty-states", folders: emptyChecked, keep: isCheckedFile },
    { option: "(folder)", folders, keep: isCheckedFile },
  ]);
  if (bare.length > 0) {
    console.error(formatFoldersWithNothingToCheck(bare));
    process.exitCode = 1;
    return;
  }
  const violations = checkFolders(folders, process.cwd());
  if (violations.length > 0) {
    console.error(formatUiStringViolations(violations));
    process.exitCode = 1;
    return;
  }
  const titles = checkTitleFolders(titled, process.cwd(), titledProperties);
  if (titles.length > 0) {
    console.error(formatTitleViolations(titles));
    process.exitCode = 1;
    return;
  }
  // The editor's own folders only: the site's components and the engine can't use EmptyState.
  const empty = checkEmptyStateFolders(emptyChecked, process.cwd());
  const handWritten = empty.filter((violation) => violation.escaped === undefined);
  if (handWritten.length > 0) {
    console.error(formatEmptyStateViolations(handWritten));
    process.exitCode = 1;
    return;
  }
  const letThrough = checkLetThrough(
    empty,
    emptyChecked.map((folder) => repoPath(process.cwd(), resolve(folder))),
  );
  if (letThrough.added.length > 0 || letThrough.gone.length > 0) {
    console.error(formatLetThrough(letThrough));
    process.exitCode = 1;
    return;
  }
  const classes = checkClassFolders(classChecked, process.cwd());
  const broken = classes.filter((violation) => violation.escaped === undefined);
  if (broken.length > 0) {
    console.error(formatClassRuleViolations(broken));
    process.exitCode = 1;
    return;
  }
  const named = catalogue === undefined ? [] : checkCatalogue(catalogue, process.cwd());
  if (named.length > 0) {
    console.error(formatAppNameViolations(named));
    process.exitCode = 1;
    return;
  }
  const quoted = catalogue === undefined ? [] : checkCatalogueQuotes(catalogue, process.cwd());
  if (quoted.length > 0) {
    console.error(formatQuotedNameViolations(quoted));
    process.exitCode = 1;
    return;
  }
  const names = catalogue === undefined ? [] : checkCatalogueNames(catalogue, process.cwd());
  const unquoted = names.filter(failsNames);
  if (unquoted.length > 0) {
    console.error(formatUnquotedNames(unquoted));
    process.exitCode = 1;
    return;
  }
  const quoters = catalogue === undefined ? [] : checkNameQuoters(process.cwd());
  if (quoters.length > 0) {
    console.error(formatNameQuoters(quoters));
    process.exitCode = 1;
    return;
  }
  const words = catalogue === undefined ? [] : checkCatalogueWords(catalogue, process.cwd());
  const avoided = words.filter(failsWords);
  if (avoided.length > 0) {
    console.error(formatAvoidedWords(avoided));
    process.exitCode = 1;
    return;
  }
  const unused = catalogue === undefined ? [] : checkUnusedKeys(catalogue, process.cwd());
  if (unused.length > 0) {
    console.error(formatUnusedKeys(unused));
    process.exitCode = 1;
    return;
  }
  console.log(`No hard-coded UI strings in ${folders.join(", ")}.`);
  const noTitles = [...new Set([...titled, ...titledProperties])];
  if (noTitles.length > 0) console.log(`No title attributes in ${noTitles.join(", ")}.`);
  console.log(`Every empty state in ${emptyChecked.join(", ")} is an EmptyState. Let through:`);
  for (const violation of empty) {
    console.log(`  ${violation.file}:${violation.line}  ${violation.key}: ${violation.escaped}`);
  }
  if (classChecked.length > 0) {
    console.log(`Every class name in ${classChecked.join(", ")} keeps to the rules. Let through:`);
    for (const violation of classes) {
      console.log(
        `  ${violation.file}:${violation.line}  ${violation.className}: ${violation.escaped}`,
      );
    }
  }
  if (catalogue !== undefined) {
    console.log(`No message in ${catalogue} spells out the app's name.`);
    console.log(`Every name in ${catalogue} is in curly double quotation marks.`);
    console.log(`Every name in running text in ${catalogue} is quoted. Let through:`);
    for (const violation of names) {
      console.log(
        `  ${violation.file}:${violation.line}  ${violation.where}: ${violation.escaped}`,
      );
    }
    console.log("No source quotes a name before t() but these, each for its reason:");
    for (const [file, why] of Object.entries(NAME_QUOTERS)) console.log(`  ${file}: ${why}`);
    console.log(`No message in ${catalogue} uses a word the glossary avoids. Let through:`);
    for (const violation of words) {
      console.log(
        `  ${violation.file}:${violation.line}  ${violation.where}: ${violation.escaped}`,
      );
    }
    console.log(`Every key in ${catalogue} is read. Kept though unread:`);
    for (const { key, why } of UNUSED_KEY_EXCEPTIONS) console.log(`  ${key}: ${why}`);
  }
}

if (import.meta.main) {
  main();
}
