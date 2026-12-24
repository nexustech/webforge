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

/** CommonJS's own names, which the compiled module's wrapper gives it. */
const MODULE_NAMES: ReadonlySet<string> = new Set(["require", "module", "exports"]);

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
    const refusals = [...namespacesIn(source), ...refusalsIn(plain)];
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
      ecmaVersion: "latest",
      sourceType: "script",
      allowHashBang: false,
      locations: true,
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
  const tree = parse(code, {
    ecmaVersion: "latest",
    sourceType: "module",
    allowHashBang: false,
    locations: true,
  });
  // By what they say, so one thing the tree has twice (`{ Function }` taken out of an object is a
  // key and a variable) is said once.
  const found = new Map<string, LineRefusal>();
  full(tree, (each) => {
    // acorn-walk's own type for a node is the plain one; every node of acorn's tree is an AnyNode.
    const node = each as AnyNode;
    const line = node.loc?.start.line ?? 1;
    for (const refusal of refusalsOf(node)) {
      const at = { ...refusal, line };
      found.set(JSON.stringify([at.line, at.reason, at.name]), at);
    }
  });
  return [...found.values()];
}

/**
 * TypeScript's `namespace A { … }` in `source`, by line: sucrase leaves the block out without a
 * word, so what uses it would fail as it runs. One after `declare` has nothing to run. sucrase
 * lists what it read as text, a row for each token, which is asked for only when the word is there.
 */
function namespacesIn(source: string): LineRefusal[] {
  if (!/\b(?:namespace|module)\s+[\p{ID_Start}$_\\]/u.test(source)) return [];
  const rows = getFormattedTokens(source, TSX).split("\n");
  return rows.flatMap((row, index) => {
    const line = /^(\d+):\S+ +name +(?:namespace|module) .* isType /.exec(row)?.[1];
    const named = /^\S+ +name /.test(rows[index + 1] ?? "");
    const declared = /^\S+ +declare /.test(rows[index - 1] ?? "");
    return line !== undefined && named && !declared
      ? [{ reason: "namespace", line: Number(line) }]
      : [];
  });
}

/** What one node of the tree is refused for, itself and not what's inside it. */
function refusalsOf(node: AnyNode): Omit<ComponentRefusal, "line">[] {
  switch (node.type) {
    case "ImportDeclaration":
    case "ExportAllDeclaration":
    case "ExportNamedDeclaration": {
      const name = node.source?.value;
      return typeof name !== "string" || ALLOWED_MODULES.has(name)
        ? []
        : [{ reason: "import", name: name.slice(0, NAME_MAX) }];
    }
    case "ImportExpression":
      return [{ reason: "dynamic-import" }];
    case "Identifier":
      // A variable: the walk doesn't visit the names of properties, nor of labels.
      if (RUNS_TEXT.has(node.name)) return [{ reason: "runs-text" }];
      return MODULE_NAMES.has(node.name) ? [{ reason: "require" }] : [];
    case "MemberExpression":
      return runsText(nameOf(node.property, node.computed));
    case "ObjectPattern":
      return node.properties.flatMap((property) =>
        property.type === "Property" ? runsText(nameOf(property.key, property.computed)) : [],
      );
    // A function's constructor is `Function`, or its async or generator like.
    case "CallExpression":
    case "NewExpression":
      return constructs(node.callee);
    case "TaggedTemplateExpression":
      return constructs(node.tag);
    default:
      return [];
  }
}

const runsText = (name: string | undefined): Omit<ComponentRefusal, "line">[] =>
  name !== undefined && RUNS_TEXT.has(name) ? [{ reason: "runs-text" }] : [];

/** Whether `callee` is something's `constructor`, called by that name. */
const constructs = (callee: Expression | Super): Omit<ComponentRefusal, "line">[] =>
  callee.type === "MemberExpression" && nameOf(callee.property, callee.computed) === "constructor"
    ? [{ reason: "runs-text" }]
    : [];

/** The name a property is read by, where the code itself says it: `a.b`, `a["b"]`, `` a[`b`] ``. */
function nameOf(key: Expression | PrivateIdentifier, computed: boolean): string | undefined {
  if (key.type === "Identifier") return computed ? undefined : key.name;
  if (key.type === "Literal") return typeof key.value === "string" ? key.value : undefined;
  if (key.type !== "TemplateLiteral" || key.expressions.length > 0) return undefined;
  return key.quasis[0]?.value.cooked ?? undefined;
}
