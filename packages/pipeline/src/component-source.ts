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

/** Words that start a declaration of types only, when a name follows on the same line. */
const TYPE_DECLARATIONS: ReadonlySet<string> = new Set([
  "type",
  "interface",
  "declare",
  "namespace",
  "module",
]);

/** The attributes with a colon that React has a name of its own for (`xlink:href`, `xlinkHref`). */
const REACT_ATTRIBUTE =
  /^(?:xlink:(?:actuate|arcrole|href|role|show|title|type)|xml:(?:base|lang|space)|xmlns:xlink)$/;

/**
 * The component's source, ready for sucrase, each line where it was; and the lines of the
 * `namespace`s with code in them, which sucrase would leave out. Throws a
 * {@link ComponentSyntaxError} where the source can't be read.
 *
 * - **A `;` before each import, export and declaration of types.** sucrase takes most of them out
 *   with their own `;`, so the line above would run on into the one below: `const a = b`, a `type`
 *   and `(c)()` would become a call of `b`.
 * - **React's names for `xlink:href` and its like,** which a pasted icon has and sucrase can't read.
 *   Any other name with a colon is a syntax error, as it's in no element React draws.
 */
export function readyForSucrase(source: string): { text: string; namespaces: number[] } {
  const tokens = tokensOf(source);
  const textOf = (token: Token | undefined) =>
    token === undefined ? "" : source.slice(token.start, token.end);
  const lineAt = (position: number) => getLineInfo(source, position).line;
  /** Whether a name comes next, on the same line, as after the word that starts a declaration. */
  const namesNext = (index: number) => {
    const [token, next] = [tokens[index], tokens[index + 1]];
    return (
      token !== undefined &&
      next !== undefined &&
      /^[\p{ID_Start}$_\\"']/u.test(textOf(next)) &&
      !/[\n\r\u2028\u2029]/.test(source.slice(token.end, next.start))
    );
  };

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
      if (before?.type === tt.jsxTagStart || !REACT_ATTRIBUTE.test(name)) {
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
    const isWord = token.type === tt.name || token.type === tt._declare;
    const word = isWord && token.isType ? textOf(token) : "";
    const declares = TYPE_DECLARATIONS.has(word) && namesNext(index);
    // An import that isn't `import()` or `import.meta`.
    const imports =
      token.type === tt._import &&
      tokens[index + 1]?.type !== tt.parenL &&
      tokens[index + 1]?.type !== tt.dot;
    // Not inside a statement already begun (`export type A`, `import { type A }`), nor where
    // nothing before it could run on.
    const begins =
      before !== undefined &&
      before.type !== tt._export &&
      before.type !== tt._default &&
      before.type !== tt._declare &&
      before.type !== tt.braceL &&
      before.type !== tt.comma &&
      before.type !== tt.semi;
    if (begins && (declares || imports || token.type === tt._export)) {
      put(token.start, token.start, ";");
    }
    if (declares && word !== "type" && word !== "interface") {
      const end = endOfNamespace(tokens, word === "declare" ? index + 1 : index, textOf);
      if (end !== undefined) {
        if (word !== "declare") namespaces.push(lineAt(token.start));
        index = end;
      }
    }
  }
  return { text: text + source.slice(copied), namespaces };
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
  if (tokens[at]?.type !== tt.braceL) return undefined;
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

/**
 * What's put before a part of the source to read it alone, each with another way to go on after it.
 */
const BEFORE_PART = ["", "(", "{", "["] as const;

/** Where an element may start, and not a `<` that compares. */
const ELEMENT = /(?<=(?:[(,=?:&|[{};>]|\b(?:return|default|case|yield))\s*)<[\p{ID_Start}$_>]/gu;

/** A function's block, after any comments: an object there would be in brackets. */
const BLOCK = /^(?:\s|\/\/.*\n|\/\*(?:(?!\*\/)[\s\S])*\*\/)*\{/;

/** How many of the elements before an error are read again, from the nearest. */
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
 * So that part is read again, where it can only be the one thing. An error inside it comes at the
 * same place whatever is put before it; one after it, where the text goes on without its beginning,
 * doesn't.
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
  const arrow = arrowBefore(source, at);
  if (arrow !== undefined) {
    const body = source.slice(arrow + 2);
    const isBlock = BLOCK.test(body);
    return errorInPart(source, arrow + 2, isBlock ? "x=async function()" : "x=");
  }
  const elements = [...source.slice(0, at).matchAll(ELEMENT)].slice(-ELEMENTS_MAX);
  for (const { index } of elements.reverse()) {
    // Only the one that sucrase stops at `at` for, when it may read it either way.
    const either = errorIn(`x=${source.slice(index)}`);
    if (either !== at - index + 2) continue;
    const error = errorInPart(source, index, "x=!");
    if (error !== undefined && error > at) return error;
  }
  return undefined;
}

/**
 * The arrow that sucrase stopped at, if it's one: at `at`, or, in an element's `onClick={…}`, before
 * it, as sucrase reads the `>` as the end of the tag, and goes on to the first `{` or so.
 */
function arrowBefore(source: string, at: number): number | undefined {
  const arrow = source.lastIndexOf("=>", at);
  return arrow !== -1 && /^[^<{]*\{?\s*$/.test(source.slice(arrow + 2, at)) ? arrow : undefined;
}

/** The error in the part of the source at `start`, read after `before`, which says what it is. */
function errorInPart(source: string, start: number, before: string): number | undefined {
  let found: number | undefined;
  for (const first of BEFORE_PART) {
    const error = errorIn(first + before + source.slice(start));
    if (error === undefined) return undefined;
    const next = start + error - first.length - before.length;
    if (found !== undefined && next !== found) return undefined;
    found = next;
  }
  return found;
}
