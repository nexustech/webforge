import { getLineInfo } from "acorn";
import { parse } from "sucrase/dist/parser/index.js";
import { TokenType as tt } from "sucrase/dist/parser/tokenizer/types.js";

// What a component's TSX needs before sucrase turns it into JavaScript (compile-component.ts): the
// true line of a syntax error, and what sucrase would drop or change without a word.

/** One token of the source, as sucrase reads it. */
type Token = ReturnType<typeof parse>["tokens"][number];

/** A syntax error in the source, by its line. */
class ComponentSyntaxError extends Error {
  readonly loc: { readonly line: number };
  constructor(line: number) {
    super("The component has a syntax error");
    this.loc = { line };
  }
}

/** The name and block of a `namespace` or a `module`, whose name can be quoted or have escapes. */
const NAMED_BLOCK = /^(?:[\p{ID_Start}$_\\]\S* [{.]|["'].* \{)/u;

/**
 * What follows a word that starts a declaration of types only, by that word. Each is a good name
 * for a variable too (`(type: unknown): type is Kind`), so the word alone doesn't tell.
 */
const DECLARES: ReadonlyMap<string, RegExp> = new Map([
  ["type", /^[\p{ID_Start}$_]\S* [=<]/u],
  ["interface", /^\S+ (?:[{<]|extends )/],
  ["namespace", NAMED_BLOCK],
  ["module", NAMED_BLOCK],
  ["declare", /^(?!extends |in |is )\w/],
]);

/** The attributes with a colon that React has a name of its own for (`xlink:href`, `xlinkHref`). */
const REACT_ATTRIBUTE =
  /^(?:xlink:(?:actuate|arcrole|href|role|show|title|type)|xml:(?:base|lang|space)|xmlns:xlink)$/;

/**
 * The component's source, ready for sucrase, each line where it was; and the lines of the
 * `namespace`s with code in them, which sucrase would leave out; and the first closing tag that
 * doesn't match, which sucrase takes for the one that would. Throws a
 * {@link ComponentSyntaxError} where the source can't be read.
 *
 * - **A `;` before each import, export and declaration of types.** sucrase takes most of them out
 *   with their own `;`, so the line above would run on into the one below: `const a = b`, a `type`
 *   and `(c)()` would become a call of `b`.
 * - **React's names for `xlink:href` and its like,** which a pasted icon has and sucrase can't read.
 *   Any other name with a colon is a syntax error, as it's in no element React draws.
 */
export function readyForSucrase(source: string): {
  readonly text: string;
  readonly namespaces: readonly number[];
  readonly badTag: BadTag | undefined;
} {
  const tokens = tokensOf(source);
  const textOf = (token: Token | undefined) =>
    token === undefined ? "" : source.slice(token.start, token.end);
  const lineAt = (position: number) => getLineInfo(source, position).line;
  const namespaces: number[] = [];
  let text = "";
  let copied = 0;
  const put = (from: number, to: number, instead: string) => {
    text += source.slice(copied, from) + instead;
    copied = to;
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) break;
    const before = tokens[index - 1];
    if (token.type === tt.jsxName && tokens[index + 1]?.type === tt.colon) {
      const last = tokens[index + 2] ?? token;
      const name = source.slice(token.start, last.end);
      if (!REACT_ATTRIBUTE.test(name)) {
        throw new ComponentSyntaxError(lineAt(token.start));
      }
      put(
        token.start,
        last.end,
        name.replace(/:(.)/, (_, first: string) => first.toUpperCase()),
      );
      index += 2;
      continue;
    }
    const word = token.isType ? textOf(token) : "";
    const next = `${textOf(tokens[index + 1])} ${textOf(tokens[index + 2])} `;
    const declares = DECLARES.get(word)?.test(next) === true;
    const imports = token.type === tt._import && tokens[index + 1]?.type !== tt.parenL;
    // Not inside a statement already begun, as `type` is in `export type A = 1`.
    const begins =
      before?.type !== tt._export && before?.type !== tt._default && before?.type !== tt._declare;
    if (begins && (declares || imports || token.type === tt._export)) {
      put(token.start, token.start, ";");
    }
    if (declares) {
      const end = endOfNamespace(tokens, word === "declare" ? index + 1 : index, textOf);
      if (end !== undefined) {
        if (word !== "declare") namespaces.push(lineAt(token.start));
        index = end;
      }
    }
  }
  return { text: text + source.slice(copied), namespaces, badTag: badTagIn(source, tokens) };
}

/** A closing tag that meets no opening one, as written, and its line. */
type BadTag = { readonly name: string; readonly line: number };

/**
 * The first closing tag among `tokens` that isn't the one that was opened last. Only the first: the
 * ones after it are wrong because of it.
 */
function badTagIn(source: string, tokens: readonly Token[]): BadTag | undefined {
  /** The tags whose `>` hasn't come, one inside another's attributes: a closing one has no name. */
  const begun: (string | undefined)[] = [];
  const open: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token?.type === tt.jsxTagEnd) {
      const name = begun.pop();
      if (name !== undefined && tokens[index - 1]?.type !== tt.slash) open.push(name);
    }
    if (token?.type !== tt.jsxTagStart) continue;
    const closes = tokens[index + 1]?.type === tt.slash;
    const name = tagName(source, tokens, index + (closes ? 2 : 1));
    begun.push(closes ? undefined : name);
    if (closes && open.pop() !== name) {
      return { name: `</${name}>`, line: getLineInfo(source, token.start).line };
    }
  }
  return undefined;
}

/** The tag's name that starts at `index`, dots and all; empty for a fragment's. */
function tagName(source: string, tokens: readonly Token[], index: number): string {
  const first = tokens[index];
  if (first === undefined || first.type === tt.jsxTagEnd) return "";
  let last = first;
  for (let at = index + 1; ; at += 2) {
    const next = tokens[at + 1];
    if ((tokens[at]?.type !== tt.dot && tokens[at]?.type !== tt.colon) || next === undefined) break;
    last = next;
  }
  return source.slice(first.start, last.end).replace(/\s+/g, "");
}

/**
 * Where the block of the `namespace`, `module` or `global` at `index` ends, its own `}`, or nothing
 * when it isn't one with a block.
 */
function endOfNamespace(
  tokens: readonly Token[],
  index: number,
  textOf: (token: Token | undefined) => string,
): number | undefined {
  if (!["namespace", "module", "global"].includes(textOf(tokens[index]))) return undefined;
  let at = index + 1;
  const named: readonly (Token["type"] | undefined)[] = [tt.name, tt.dot, tt.string];
  while (named.includes(tokens[at]?.type)) at += 1;
  for (let depth = 0; at < tokens.length; at += 1) {
    const type = tokens[at]?.type;
    if (type === tt.braceL || type === tt.dollarBraceL) depth += 1;
    if (type === tt.braceR) depth -= 1;
    if (depth === 0) return at;
  }
  return undefined;
}

/** The source's tokens, or a {@link ComponentSyntaxError} at the line that's wrong. */
function tokensOf(source: string): readonly Token[] {
  try {
    return parse(source, true, true, false).tokens;
  } catch (error) {
    const at = positionOf(error);
    if (at === undefined) throw error;
    throw new ComponentSyntaxError(getLineInfo(source, trueError(source, at)).line);
  }
}

/** Where sucrase finds `text` wrong; nothing when it doesn't, or can't say. */
function errorIn(text: string): number | undefined {
  try {
    parse(text, true, true, false);
    return undefined;
  } catch (error) {
    return positionOf(error);
  }
}

/** Where sucrase says a syntax error is, which it doesn't type. */
function positionOf(error: unknown): number | undefined {
  const { pos } = error as { pos?: unknown };
  return typeof pos === "number" ? pos : undefined;
}

/** Where an element may start: not after a value, where a `<` compares or gives a call its types. */
const ELEMENT = /(?<![\p{ID_Continue}$)\]])<[\p{ID_Start}$_>]/gu;

/** How many of the elements before an error are read again: the nearest. */
const ELEMENTS_MAX = 12;

/**
 * Where the source is wrong, given where sucrase says. It reads some things in two ways, and says
 * where the second goes wrong, which can be a hundred lines too soon:
 *
 * - an arrow function with an error in its body is read as a plain `(…)`, so it stops at the `=>`,
 *   or at the `:` of the type before it;
 * - an element with an error in it is read as a function's type parameters (`<T>(…) => …`), so it
 *   stops soon after its first word.
 *
 * So that part is read again, where it can only be the one thing.
 */
function trueError(source: string, reported: number): number {
  let at = reported;
  for (;;) {
    const next = errorWithin(source, at);
    if (next === undefined || next <= at) return at;
    at = next;
  }
}

/** The error in the part that starts at `at`, or in an element before it; nothing without one. */
function errorWithin(source: string, at: number): number | undefined {
  if (source[at] === ":") {
    // The type of what an arrow function gives.
    const before = "x=function()";
    const error = errorIn(before + source.slice(at));
    if (error === undefined) return undefined;
    const next = at + error - before.length;
    return source.startsWith("=>", next) ? next : undefined;
  }
  if (source.startsWith("=>", at)) {
    const body = source.slice(at + 2);
    // An object there would be in brackets.
    const isBlock = body.trimStart().startsWith("{");
    const error = errorInPart(source, at + 2, isBlock ? "x=function()" : "x=");
    // Without one it's a handler with nothing wrong, in an element that may have something.
    if (error !== undefined) return error;
  }
  const elements = [...source.slice(0, at).matchAll(ELEMENT)].slice(-ELEMENTS_MAX);
  for (const { index } of elements) {
    // Only the one that sucrase stops at `at` for, when it may read it either way.
    const either = errorIn(`x=${source.slice(index)}`);
    if (either !== at - index + 2) continue;
    const error = errorInPart(source, index, "x=!");
    if (error !== undefined) return error;
  }
  return undefined;
}

/**
 * The error in the part of the source at `start`, read after `before`, which says what it is; or
 * nothing when it's after that part, as then it isn't in the same place in brackets and in a block.
 */
function errorInPart(source: string, start: number, before: string): number | undefined {
  const part = before + source.slice(start);
  const error = errorIn(`(${part}`);
  return error !== undefined && error === errorIn(`{${part}`)
    ? start + error - before.length - 1
    : undefined;
}
