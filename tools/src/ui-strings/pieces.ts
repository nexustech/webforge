// With `--pieces <folder>`, `pnpm ui-strings` also fails on a sentence built from pieces in code
// (#1754), which no translation can reorder:
//
// - a template literal that puts a message (`t()`, `plural()`, `template()`, a `reason()` or a
//   `refusal()`) beside other text or another value: `${t("a")} ${t("b")}`, `${t("label")}:`;
// - a `+` that joins a message to text or to another message;
// - a JSX element whose own children put a message beside another, or beside text with a letter or
//   a mark in it: `{t("you")}: `;
// - a list joined with ", ", " and " or " or " (`.join(", ")`), which `formatList` joins as the
//   language does.
//
// A line can say why it's no sentence in a comment on it or just above it, `// pieces: <why>` (or
// `{/* pieces: <why> */}` in JSX), and each one let through is listed. A comment with nothing to
// let through fails, so an escape doesn't outlive its piece.

import { checkFolders as checkEach } from "@webforge/tools/lib/files";
import { escapeComment, reasonNear } from "@webforge/tools/ui-strings/catalogue";
import { isClassCheckedFile } from "@webforge/tools/ui-strings/class-rules";
import { type AstNode, isNode, parsed, walkAll } from "@webforge/tools/ui-strings/syntax";

/**
 * The calls that give a message of the catalogue: `t` and `plural`, and those that give one as a
 * disabled control's reason (`reason`, `pluralReason`, #1796) or as a refusal (`refusal`,
 * `pluralRefusal`, #2033), which are messages all the same.
 */
const MESSAGE_CALLS: ReadonlySet<string> = new Set([
  "t",
  "plural",
  "template",
  "reason",
  "pluralReason",
  "refusal",
  "pluralRefusal",
]);

/** What `.join()` joins a list a person reads with: `formatList` does it for the language. */
const LIST_JOINS: ReadonlySet<string> = new Set([", ", " and ", " or ", ", and ", ", or "]);

/** The word of a comment that lets the line under it (or its own) through, with its reason. */
const PIECES_ESCAPE = "pieces:";

/** What is built from pieces, as the report says it. */
type PiecesKind = "template" | "plus" | "jsx" | "join" | "unneeded";

/** A sentence built from pieces, or (with `escaped`) one let through by its comment. */
export type PiecesViolation = {
  readonly file: string;
  readonly line: number;
  readonly kind: PiecesKind;
  readonly escaped?: string;
};

/** Whether `node` is a call that gives a message: `t("key")`, `plural(base, n)`, `refusal("key")`. */
function isMessageCall(node: unknown): boolean {
  return (
    isNode(node) &&
    node.type === "CallExpression" &&
    isNode(node.callee) &&
    node.callee.type === "Identifier" &&
    typeof node.callee.value === "string" &&
    MESSAGE_CALLS.has(node.callee.value)
  );
}

/** Whether `node` gives a message, as itself or as either side of a `?:`, `&&`, `||` or `??`. */
function givesMessage(node: unknown): boolean {
  if (!isNode(node)) return false;
  if (isMessageCall(node)) return true;
  switch (node.type) {
    case "ParenthesisExpression":
    case "TsAsExpression":
      return givesMessage(node.expression);
    case "ConditionalExpression":
      return givesMessage(node.consequent) || givesMessage(node.alternate);
    case "BinaryExpression":
      return (
        (node.operator === "&&" || node.operator === "||" || node.operator === "??") &&
        (givesMessage(node.left) || givesMessage(node.right))
      );
    default:
      return false;
  }
}

/** Whether `text` holds a letter, a digit or a mark: more than the space between two pieces. */
const hasWords = (text: string) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(text);

/** Whether `node` is text in JSX, or a string put there, with words or marks in it. */
function isJsxText(node: unknown): boolean {
  if (!isNode(node)) return false;
  if (node.type === "JSXText") return typeof node.value === "string" && hasWords(node.value);
  if (node.type === "JSXExpressionContainer" && isNode(node.expression)) {
    const { expression } = node;
    return (
      expression.type === "StringLiteral" &&
      typeof expression.value === "string" &&
      hasWords(expression.value)
    );
  }
  return false;
}

/** The fixed text of a template literal, its parts run together. */
function fixedText(node: AstNode): string {
  const quasis = Array.isArray(node.quasis) ? node.quasis : [];
  return quasis
    .map((quasi: unknown) =>
      isNode(quasi) && typeof quasi.cooked === "string" ? quasi.cooked : "",
    )
    .join("");
}

/** What `node` builds from pieces, if it does. */
function piecesOf(node: AstNode): PiecesKind | undefined {
  if (node.type === "TemplateLiteral") {
    const values = Array.isArray(node.expressions) ? node.expressions : [];
    return values.some(givesMessage) && (values.length > 1 || fixedText(node) !== "")
      ? "template"
      : undefined;
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    return givesMessage(node.left) || givesMessage(node.right) ? "plus" : undefined;
  }
  if (node.type === "JSXElement" || node.type === "JSXFragment") {
    const children = Array.isArray(node.children) ? node.children : [];
    const messages = children.filter(
      (child: unknown) =>
        isNode(child) && child.type === "JSXExpressionContainer" && givesMessage(child.expression),
    ).length;
    return messages > 1 || (messages === 1 && children.some(isJsxText)) ? "jsx" : undefined;
  }
  if (
    node.type === "CallExpression" &&
    isNode(node.callee) &&
    node.callee.type === "MemberExpression" &&
    isNode(node.callee.property) &&
    node.callee.property.value === "join"
  ) {
    // A call's arguments are `{ spread, expression }`, not nodes themselves.
    const [first]: unknown[] = Array.isArray(node.arguments) ? node.arguments : [];
    const separator =
      typeof first === "object" && first !== null && "expression" in first
        ? first.expression
        : undefined;
    return isNode(separator) &&
      separator.type === "StringLiteral" &&
      typeof separator.value === "string" &&
      LIST_JOINS.has(separator.value)
      ? "join"
      : undefined;
  }
  return undefined;
}

/**
 * Finds the sentences built from pieces in one .ts or .tsx source file. One let through by a
 * `// pieces: <why>` comment on its line or the two above comes back with `escaped` set; a comment
 * with nothing on its line or the two below to let through comes back as `unneeded`. `file` is used
 * for reporting only.
 */
export function findPieces(source: string, file: string): PiecesViolation[] {
  const { ast, lineAt } = parsed(source, file.endsWith(".tsx"));
  const lines = source.split("\n");
  const found = new Map<number, PiecesKind>();
  for (const node of walkAll(ast)) {
    const kind = piecesOf(node);
    if (kind === undefined) continue;
    // One report a line: an element and the template inside it are one sentence.
    const line = lineAt(node.span);
    if (!found.has(line)) found.set(line, kind);
  }
  const violations: PiecesViolation[] = [...found].map(([line, kind]) => {
    const reason = reasonNear(lines, line, PIECES_ESCAPE);
    return { file, line, kind, ...(reason === undefined ? {} : { escaped: reason }) };
  });
  // An escape that lets nothing through: none of its line and the two below it is a piece.
  const escapeLine = escapeComment(PIECES_ESCAPE);
  lines.forEach((text, index) => {
    const reason = escapeLine.exec(text)?.[1]?.trim();
    const line = index + 1;
    if (reason === undefined || [line, line + 1, line + 2].some((each) => found.has(each))) return;
    violations.push({ file, line, kind: "unneeded", escaped: reason });
  });
  return violations.toSorted((a, b) => a.line - b.line);
}

/** Checks every file under `folders` with {@link findPieces}. Paths are relative to `root`. */
export function checkPiecesFolders(folders: readonly string[], root: string): PiecesViolation[] {
  return checkEach(folders, root, isClassCheckedFile, findPieces);
}

/** Whether `violation` fails the check: a piece with no reason, or an unneeded escape. */
export function failsPieces(violation: PiecesViolation): boolean {
  return violation.escaped === undefined || violation.kind === "unneeded";
}

/** What each kind of piece is, and what to do about it. */
const KINDS: Readonly<Record<PiecesKind, string>> = {
  template: "a message beside other text in a template: make it one message, with {placeholders}",
  plus: "a message joined with +: make it one message, with {placeholders}",
  jsx: "a message beside other text in an element: one message, or Message for an element in it",
  join: "a list joined by hand: formatList joins it as the language does",
  unneeded: "nothing built from pieces here: remove its // pieces: comment",
};

/** The report of sentences built from pieces, and of escapes with nothing to let through. */
export function formatPieces(violations: readonly PiecesViolation[]): string {
  return [
    `${violations.length} sentence(s) built from pieces in code, or escapes with nothing to let through (UI rules §9.5, #1754):`,
    ...violations.map(({ file, line, kind }) => `  ${file}:${line}  ${KINDS[kind]}`),
    "A sentence is one message, so a language can put its words in its own order. Where the",
    "pieces are no sentence (a list of codes, words for an AI app), say why in a comment on the",
    "line or just above it: // pieces: <why>",
  ].join("\n");
}
