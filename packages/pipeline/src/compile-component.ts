import { COMPILED_COMPONENT_MAX, COMPONENT_SOURCE_MAX } from "@webforge/model";
import {
  type AnyNode,
  type Expression,
  type ImportDeclaration,
  type PrivateIdentifier,
  type Program,
  parse,
  type Super,
} from "acorn";
import { full } from "acorn-walk";
import { transform } from "sucrase";
import { readyForSucrase } from "./component-source.js";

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

/** How acorn reads it: today's JavaScript, with its lines. */
const JS = { ecmaVersion: "latest", allowHashBang: false, locations: true } as const;

/**
 * CommonJS's own names, which the compiled module uses, so a component can't, not even for a
 * variable of its own. `module` it never uses, so only `module.exports` is refused.
 */
const MODULE_NAMES: ReadonlySet<string> = new Set(["require", "exports"]);

/**
 * What the caller has declared around the compiled module, which it runs as a function's body: its
 * parameters. A `const module` of the component's own can't be there too. (The other two names are
 * refused wherever they are.)
 */
const AROUND = '"use strict";var module;';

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
 * its line. An import used for its types alone is left out, as TypeScript leaves it.
 *
 * The check reads the code's syntax tree, so a word in a text or a comment is no reason to refuse
 * it. It isn't a boundary: a name built as the code runs gets past (`globalThis["ev" + "al"]`).
 * That is the hidden view's page policy, which has no `unsafe-eval` (ADR 0028 point 2).
 */
export function compileComponent(source: string): CompiledComponent {
  if (source.length > COMPONENT_SOURCE_MAX) return refused([{ reason: "too-long" }]);
  try {
    const { text, namespaces } = readyForSucrase(source);
    // Plain JavaScript, still a module, each line where it was.
    const plain = transform(text, {
      transforms: ["typescript", "jsx"],
      jsxRuntime: "automatic",
      production: true,
      disableESTransforms: true,
    }).code;
    const tree = parse(plain, { ...JS, sourceType: "module" });
    const refusals = [
      ...refusalsIn(tree),
      ...namespaces.map((line) => ({ reason: "namespace", line }) as const),
    ];
    if (refusals.length > 0) {
      return refused(refusals.sort((a, b) => a.line - b.line).slice(0, REFUSALS_MAX));
    }
    const { code } = transform(importsFirst(plain, tree), {
      transforms: ["imports"],
      disableESTransforms: true,
    });
    // Before it's read again: a source within the cap can compile to hundreds of millions of
    // characters.
    if (code.length > COMPILED_COMPONENT_MAX) return refused([{ reason: "too-large" }]);
    // What will run, read as it will run: a whole script by itself. A top-level `await` or
    // `import.meta` can't, nor can code that closes the function it's put in to run.
    let htmlComment: number | undefined;
    const script = AROUND + code;
    parse(script, {
      ...JS,
      sourceType: "script",
      onComment: (isBlock, _text, start, _end, at) => {
        // `<!--` and `-->` start a comment in a script and are operators in a module, so what the
        // check read as text could run.
        if (!isBlock && !script.startsWith("//", start)) htmlComment ??= at?.line;
      },
    });
    return htmlComment === undefined
      ? { status: "compiled", code }
      : refused([{ reason: "syntax", line: htmlComment }]);
  } catch (error) {
    if (error instanceof RangeError) {
      // Longer than any text can be, or nested too deep to read: the compiler, the parser or the
      // walk ran out of stack.
      const long = error.message === "Invalid string length";
      return refused([{ reason: long ? "too-large" : "too-complex" }]);
    }
    return refused([{ reason: "syntax", ...lineOf(error) }]);
  }
}

const refused = (refusals: readonly ComponentRefusal[]): CompiledComponent => ({
  status: "refused",
  refusals,
});

/** Where a syntax error is: component-source.ts gives its `loc`, and so does acorn, untyped. */
function lineOf(error: unknown): { line?: number } {
  const line = (error as { loc?: { line?: unknown } } | undefined)?.loc?.line;
  return typeof line === "number" ? { line } : {};
}

/**
 * `code` with every import before the rest, as they are when a module runs: sucrase gives each its
 * `require` where it stands, too late for what's above it. One that moves goes on the first line.
 */
function importsFirst(code: string, { body }: Program): string {
  const others = body.findIndex((each) => each.type !== "ImportDeclaration");
  const late = body.filter(
    (each, index): each is ImportDeclaration =>
      each.type === "ImportDeclaration" && others !== -1 && index > others,
  );
  let first = "";
  let rest = "";
  let copied = 0;
  for (const each of late) {
    const names = each.specifiers.map(({ local, ...specifier }) => {
      if (specifier.type === "ImportDefaultSpecifier") return `default as ${local.name}`;
      if (specifier.type === "ImportNamespaceSpecifier") return `* as ${local.name}`;
      return `${code.slice(specifier.imported.start, specifier.imported.end)} as ${local.name}`;
    });
    const from = JSON.stringify(each.source.value);
    // `* as a` stands without braces, and only a default can be beside it.
    const all = names.filter((name) => name.startsWith("*"));
    const some = names.filter((name) => !name.startsWith("*"));
    for (const name of all) first += `import ${name} from ${from};`;
    if (some.length > 0 || all.length === 0) first += `import {${some.join(", ")}} from ${from};`;
    rest += code.slice(copied, each.start);
    // Its own lines stay, empty.
    rest += code.slice(each.start, each.end).replace(/[^\n\r\u2028\u2029]+/g, "");
    copied = each.end;
  }
  return first + rest + code.slice(copied);
}

/** What `tree`, a module of plain JavaScript, is refused for, by line. */
function refusalsIn(tree: Program): LineRefusal[] {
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
    // An import's own name: the walk doesn't visit it.
    case "ImportSpecifier":
    case "ImportDefaultSpecifier":
    case "ImportNamespaceSpecifier":
      return MODULE_NAMES.has(node.local.name) ? { reason: "require" } : undefined;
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
