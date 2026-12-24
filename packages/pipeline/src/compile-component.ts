import { COMPILED_COMPONENT_MAX, COMPONENT_SOURCE_MAX } from "@webforge/model";
import { type AnyNode, type Expression, type PrivateIdentifier, parse, type Super } from "acorn";
import { full } from "acorn-walk";
import { getFormattedTokens, type Options, transform } from "sucrase";

// Compiles one of a site's own components (ADR 0028 point 1): its TSX to a CommonJS module, after
// checking what it imports and calls. Text in, text out: nothing here runs what it reads. At
// @webforge/pipeline/compile-component, apart from the site build, as only a component's compile
// needs sucrase and acorn.
//
// The length cap doesn't bound the work: sucrase reads some short sources again and again (101
// characters of nested arrow functions took 5 s, #2160), and others compile to hundreds of
// megabytes. So the caller runs this where it can be stopped, apart from everything else.

/** The modules a component may import: React, and Webforge's own helpers. */
const ALLOWED_MODULES: ReadonlySet<string> = new Set([
  "react",
  "react/jsx-runtime",
  "@webforge/component",
]);

/** What runs text as code. */
const RUNS_TEXT: ReadonlySet<string> = new Set(["eval", "Function"]);

/** What a component is written in, for sucrase. */
const TSX: Options = { transforms: ["typescript", "jsx"] };

/** How a `namespace` or `module` starts: its name, with a brace, a dot or a comment after it. */
const NAMESPACE_START = /\b(?:namespace|module)\s+[\p{ID_Start}$_\\][^\s{./]*\s*[{./]/u;

/** How acorn reads it: today's JavaScript, with its lines. */
const JS = { ecmaVersion: "latest", allowHashBang: false, locations: true } as const;

/**
 * CommonJS's own names, which the compiled module uses, so a component can't, not even for a
 * variable of its own. `module` it never uses, so only `module.exports` is refused.
 */
const MODULE_NAMES: ReadonlySet<string> = new Set(["require", "exports"]);

/** The most refusals one compile reports. */
const REFUSALS_MAX = 20;

/** The longest module name a refusal gives. */
const NAME_MAX = 200;

/** Why a component's source is refused: a code, which the editor words for people (C8, #2166). */
type RefusalReason =
  | "too-long"
  | "import"
  | "dynamic-import"
  | "require"
  | "runs-text"
  | "namespace"
  | "syntax"
  | "too-complex"
  | "too-large";

/** One thing a component's source is refused for. */
type ComponentRefusal = {
  readonly reason: RefusalReason;
  /** The line of the person's source, from 1, where one is to blame. */
  readonly line?: number;
  /** The module an `import` names: the person's own text, so never logged. */
  readonly name?: string;
};

/** One that a line is always to blame for. */
type LineRefusal = ComponentRefusal & { readonly line: number };

/** What compiling a component gives: its module's code, or why it's refused. */
type CompiledComponent =
  | { readonly status: "compiled"; readonly code: string }
  | { readonly status: "refused"; readonly refusals: readonly ComponentRefusal[] };

/**
 * Compiles a component's TSX to the body of a CommonJS module, in strict mode, which `require`s
 * React, its JSX runtime and `@webforge/component` only; or says why it's refused, each reason with
 * its line.
 *
 * The check reads the code's syntax tree, so a word in a text or a comment is no reason to refuse
 * it. It isn't a boundary: a name built as the code runs gets past (`globalThis["ev" + "al"]`).
 * That is the hidden view's page policy, which has no `unsafe-eval` (ADR 0028 point 2).
 */
export function compileComponent(source: string): CompiledComponent {
  if (source.length > COMPONENT_SOURCE_MAX) return refused([{ reason: "too-long" }]);
  try {
    // Plain JavaScript, still a module, each line where it was. An import nothing uses is kept, so
    // one that isn't allowed is refused, not dropped unsaid.
    const plain = transform(source, {
      ...TSX,
      jsxRuntime: "automatic",
      production: true,
      disableESTransforms: true,
      keepUnusedImports: true,
    }).code;
    const refusals = [...refusalsIn(plain), ...namespacesIn(source)];
    if (refusals.length > 0) {
      return refused(refusals.sort((a, b) => a.line - b.line).slice(0, REFUSALS_MAX));
    }
    const { code } = transform(plain, { transforms: ["imports"], disableESTransforms: true });
    // Before it's read again: a source within the cap can compile to hundreds of millions of
    // characters.
    if (code.length > COMPILED_COMPONENT_MAX) return refused([{ reason: "too-large" }]);
    // What will run, read as it will run: a whole script by itself. A top-level `await` or
    // `import.meta` can't, nor can code that closes the function it's put in to run.
    let htmlComment: number | undefined;
    parse(code, {
      ...JS,
      sourceType: "script",
      onComment: (isBlock, _text, start, _end, at) => {
        // `<!--` and `-->` start a comment in a script and are operators in a module, so what the
        // check read as text could run.
        if (!isBlock && !code.startsWith("//", start)) htmlComment ??= at?.line;
      },
    });
    return htmlComment === undefined
      ? { status: "compiled", code }
      : refused([{ reason: "syntax", line: htmlComment }]);
  } catch (error) {
    // Nested too deep to read: the compiler, the parser or the walk ran out of stack.
    if (error instanceof RangeError) return refused([{ reason: "too-complex" }]);
    return refused([{ reason: "syntax", ...lineOf(error) }]);
  }
}

const refused = (refusals: readonly ComponentRefusal[]): CompiledComponent => ({
  status: "refused",
  refusals,
});

/** Where a syntax error of sucrase's or acorn's is: both give its `loc`, which neither types. */
function lineOf(error: unknown): { line?: number } {
  const line = (error as { loc?: { line?: unknown } } | undefined)?.loc?.line;
  return typeof line === "number" ? { line } : {};
}

/** What `code`, a module of plain JavaScript, is refused for, by line; a syntax error is thrown. */
function refusalsIn(code: string): LineRefusal[] {
  const tree = parse(code, { ...JS, sourceType: "module" });
  // By what they say, so one thing the tree has twice (`{ Function }` taken out of an object is a
  // key and a variable) is said once.
  const found = new Map<string, LineRefusal>();
  full(tree, (each) => {
    // acorn-walk's own type for a node is the plain one; every node of acorn's tree is an AnyNode.
    const node = each as AnyNode;
    const refusal = refusalOf(node);
    if (refusal === undefined) return;
    const at = { ...refusal, line: node.loc?.start.line ?? 1 };
    found.set(JSON.stringify([at.line, at.reason, at.name]), at);
  });
  return [...found.values()];
}

/**
 * TypeScript's `namespace A { … }` in `source`, by line: sucrase leaves the block out without a
 * word, so what uses it would fail as it runs. Only one outside any braces counts: one inside is in
 * another namespace, or in a `declare`, which has nothing to run. sucrase lists what it read as
 * text, a row for each token, which takes seconds for the longest source, so it's asked for only
 * where the text has `namespace A {` or `namespace A.B`, not for the word alone.
 */
function namespacesIn(source: string): LineRefusal[] {
  if (!NAMESPACE_START.test(source)) return [];
  const found: LineRefusal[] = [];
  let depth = 0;
  let before = "";
  const rows = getFormattedTokens(source, TSX).split("\n");
  for (const [index, row] of rows.entries()) {
    // Its place, its kind and the start of its text.
    const [, line, kind = "", text = ""] = /^(\d+):\S+ +(\S+) +(\S*)/.exec(row) ?? [];
    if (kind === "{" || kind === "${") depth += 1;
    if (kind === "}") depth -= 1;
    const starts = kind === "name" && (text === "namespace" || text === "module");
    const named = /^\S+ +name /.test(rows[index + 1] ?? "");
    if (depth === 0 && starts && named && before !== "declare" && / isType /.test(row)) {
      found.push({ reason: "namespace", line: Number(line) });
    }
    before = kind;
  }
  return found;
}

/** What one node of the tree is refused for, itself and not what's inside it. */
function refusalOf(node: AnyNode): Omit<ComponentRefusal, "line"> | undefined {
  switch (node.type) {
    case "ImportDeclaration":
    case "ExportAllDeclaration":
    case "ExportNamedDeclaration": {
      const name = node.source?.value;
      return typeof name !== "string" || ALLOWED_MODULES.has(name)
        ? undefined
        : { reason: "import", name: name.slice(0, NAME_MAX) };
    }
    case "ImportExpression":
      return { reason: "dynamic-import" };
    // A variable: the walk doesn't visit the names of properties, nor of labels.
    case "Identifier":
      return MODULE_NAMES.has(node.name) ? { reason: "require" } : runsText(isRunner(node.name));
    case "MemberExpression": {
      const name = nameOf(node.property, node.computed);
      const { object } = node;
      return name === "exports" && object.type === "Identifier" && object.name === "module"
        ? { reason: "require" }
        : runsText(isRunner(name));
    }
    case "ObjectPattern":
      return runsText(
        node.properties.some(
          (each) => each.type === "Property" && isRunner(nameOf(each.key, each.computed)),
        ),
      );
    case "CallExpression":
    case "NewExpression":
      return runsText(isConstructor(node.callee));
    case "TaggedTemplateExpression":
      return runsText(isConstructor(node.tag));
    default:
      return undefined;
  }
}

const runsText = (does: boolean) => (does ? ({ reason: "runs-text" } as const) : undefined);

const isRunner = (name: string | undefined): boolean => name !== undefined && RUNS_TEXT.has(name);

/** Something's `constructor`, by that name: a function's is `Function`, or its async like. */
const isConstructor = (callee: Expression | Super): boolean =>
  callee.type === "MemberExpression" && nameOf(callee.property, callee.computed) === "constructor";

/** The name a property is read by, where the code itself says it: `a.b`, `a["b"]`, `` a[`b`] ``. */
function nameOf(key: Expression | PrivateIdentifier, computed: boolean): string | undefined {
  if (key.type === "Identifier") return computed ? undefined : key.name;
  if (key.type === "Literal") return typeof key.value === "string" ? key.value : undefined;
  if (key.type !== "TemplateLiteral" || key.expressions.length > 0) return undefined;
  return key.quasis[0]?.value.cooked ?? undefined;
}
