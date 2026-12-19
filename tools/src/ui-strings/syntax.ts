// What the checks of `pnpm ui-strings` (tools/src/check-ui-strings.ts) share to read a source:
// its syntax tree and the text in it. TypeScript 7 has no JavaScript compiler API, so the files
// are parsed with swc, as dependency-cruiser does (ADR 0001).

import { parseSync } from "@swc/core";

/** A hard-coded user-facing string. */
export type UiStringViolation = {
  readonly file: string;
  readonly line: number;
  /** `text` for JSX text, otherwise the attribute's name. */
  readonly where: string;
  readonly text: string;
};

export type Span = { readonly start: number; readonly end: number };
export type AstNode = {
  readonly type: string;
  readonly span?: Span;
  readonly [key: string]: unknown;
};

export function isNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && typeof (value as AstNode).type === "string";
}

/**
 * The literal text an expression can put on screen: string literals, the fixed parts of template
 * literals, and both branches of `?:`, `&&`, `||` and `??`. Calls such as `t("key")` give none.
 */
export function literalTexts(node: unknown): string[] {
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

export function attributeName(name: unknown): string | null {
  if (isNode(name) && name.type === "Identifier" && typeof name.value === "string") {
    return name.value;
  }
  return null;
}

export function* walk(node: unknown): Generator<AstNode> {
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
export function parsed(source: string, tsx: boolean) {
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
 * Every node in `node`, as {@link walk} gives them, and also those inside the parts of the tree
 * that aren't nodes themselves, as a call's arguments (`{ spread, expression }`).
 */
export function* walkAll(node: unknown): Generator<AstNode> {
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
export function classText(node: AstNode): string | undefined {
  if (node.type === "StringLiteral") return typeof node.value === "string" ? node.value : undefined;
  if (node.type === "TemplateElement") {
    return typeof node.cooked === "string" ? node.cooked : undefined;
  }
  return undefined;
}

/** The string literals and template literals' fixed parts in `node`, at any depth. */
export function stringsIn(node: unknown): AstNode[] {
  return [...walkAll(node)].filter((each) => classText(each) !== undefined);
}
