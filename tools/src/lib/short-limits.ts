// Finds the limits and waits in the tests that are shorter than the generous ones every test has,
// and don't say why (ADR 0014, #3099). A limit is there to end what would never finish: set close
// to what a test usually takes, it fails the test now and then on a busy computer, with nothing
// wrong. `tools/src/short-limits.test.ts` runs it over the repository.
//
// It refuses whatever it can't show to be long enough, so a new way of writing a value fails until
// its reason is given: `shortLimit(ms, "why")`. It works a value out from numbers, sums, constants
// (imported ones too, by their relative path) and the functions that scale one to the run.
//
// What it can't see: a loop written by hand with a deadline, a fixed pause followed by one look, and
// a small number passed to a helper whose own limit has given its reason.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type AstNode, isNode, parsed } from "@webforge/tools/ui-strings/syntax";

/** Which tests a file holds: Playwright's, or Vitest's. */
export type Suite = "e2e" | "unit";

/** The least a limit may be, in ms, without a reason. */
export const LEAST = {
  /** For a whole test, a group or a hook. */
  test: 60_000,
  /** For a wait in the app's and the exported site's tests, and for `AbortSignal.timeout`. */
  wait: 30_000,
  /** For a wait in a unit test. */
  unitWait: 10_000,
} as const;

/** A limit with no reason that is too short, or can't be shown not to be. */
export type ShortLimit = {
  readonly file: string;
  readonly line: number;
  /** What sets it: `timeout`, `setTimeout`, `it`… */
  readonly where: string;
  readonly problem: string;
};

/** The functions that make a limit longer on a busier or slower computer, never shorter. */
const SCALING = new Set(["scaledTestTimeout", "scaledTimeout", "timeForRun"]);
const GROUPS_AND_TESTS = new Set(["it", "test", "describe"]);
const HOOKS = new Set(["beforeEach", "beforeAll", "afterEach", "afterAll"]);
/** What waits in a unit test: Vitest's, and Testing Library's. */
const UNIT_WAIT = /^(?:waitFor|waitForElementToBeRemoved|waitUntil|poll|find(?:All)?By\w+)$/;
/**
 * Whether `text` can hold a limit, by its words alone. The others aren't parsed, as they're most of
 * 1,600 files and parsing is nearly all the time this takes. A limit is a `timeout` of some kind, a
 * bound beside a clock, or a number or a constant beside a function: after one that's written out
 * or named, or before one, as a test's options are.
 */
function mayHoldLimit(text: string, suite: Suite): boolean {
  if (suite === "e2e") return /timeout|toBeLessThan/i.test(text);
  return (
    /timeout|(?<!set|clear)Timeout/.test(text) ||
    (/toBeLessThan/.test(text) && /\bnow\(\)/.test(text)) ||
    /(?:[)}]|["'`]\s*,\s*\w+|\b(?:before|after|wait)\w+\(\s*\w+)\s*,\s*(?:\d[\d_]{2,}|[A-Z][A-Z\d_]+)\s*,?\s*\)/.test(
      text,
    ) ||
    /["'`]\s*,\s*[A-Z][A-Z\d_]+\s*,/.test(text)
  );
}
const ELAPSED_BOUND = new Set(["toBeLessThan", "toBeLessThanOrEqual"]);

/** What a limit is known to be: at least `ms`; `reason` once `shortLimit` gave one. */
type Limit = { readonly ms: number; readonly scaled: boolean; readonly reason: boolean };

const child = (node: AstNode, key: string): AstNode | undefined => {
  const value = node[key];
  return isNode(value) ? value : undefined;
};

/**
 * Every node in `node`, itself included. A list, not `walkAll`'s generators, which hand each node up
 * through every level above it: over all the tests' files that took minutes.
 */
function nodesIn(node: unknown): AstNode[] {
  const found: AstNode[] = [];
  const left: unknown[] = [node];
  for (let at = left.pop(); at !== undefined; at = left.pop()) {
    if (isNode(at)) found.push(at);
    for (const value of Object.values(at as object)) {
      if (typeof value === "object" && value !== null) left.push(value);
    }
  }
  return found;
}

/** `node` without the brackets, `as` and `satisfies` round it. */
function bare(node: AstNode | undefined): AstNode | undefined {
  let inner = node;
  while (
    inner !== undefined &&
    /^(?:Parenthesis|TsAs|TsSatisfies|TsNonNull)Expression$|^TsConstAssertion$/.test(inner.type)
  ) {
    inner = child(inner, "expression");
  }
  return inner;
}

/** A name, a property's key or a string, as text. */
function textOf(node: AstNode | undefined): string | undefined {
  const named = node?.type === "Computed" ? child(node, "expression") : node;
  return named !== undefined &&
    (named.type === "Identifier" || named.type === "StringLiteral") &&
    typeof named.value === "string"
    ? named.value
    : undefined;
}

/** A call's arguments; one that is spread (`...rest`) can't be read, so it's `undefined`. */
function argumentsOf(call: AstNode): (AstNode | undefined)[] {
  const list = Array.isArray(call.arguments) ? call.arguments : [];
  return list.map((each: { readonly spread?: unknown; readonly expression?: unknown }) =>
    each.spread == null && isNode(each.expression) ? bare(each.expression) : undefined,
  );
}

/** The last name of what a call calls: `poll` for `expect.poll(…)`. */
function calledName(call: AstNode): string | undefined {
  const callee = bare(child(call, "callee"));
  return callee?.type === "MemberExpression" ? textOf(child(callee, "property")) : textOf(callee);
}

/** The first name of a chain: `it` for `it.skipIf(windows)(…)` and `test.describe.configure(…)`. */
function rootName(node: AstNode | undefined): string | undefined {
  let at = bare(node);
  while (at !== undefined && at.type !== "Identifier") {
    at = bare(child(at, at.type === "MemberExpression" ? "object" : "callee"));
  }
  return textOf(at);
}

/** The value `object` gives `key`: a shorthand's is its name, and one it doesn't have, none. */
function property(object: AstNode, key: string): AstNode | undefined {
  const list = Array.isArray(object.properties) ? object.properties : [];
  for (const each of list.toReversed()) {
    if (!isNode(each)) continue;
    if (each.type === "Identifier" && textOf(each) === key) return each;
    if (each.type === "KeyValueProperty" && textOf(child(each, "key")) === key) {
      return bare(child(each, "value"));
    }
  }
  return undefined;
}

/** A file's syntax, its constants, and what it imports by a relative path. */
type Source = {
  readonly path: string;
  readonly nodes: readonly AstNode[];
  readonly lineOf: (node: AstNode) => number;
  /** Each `const`'s value; `undefined` where two in the file share the name. */
  readonly constants: ReadonlyMap<string, AstNode | undefined>;
  /** Each imported name: the file it comes from, and what it's called there. */
  readonly imports: ReadonlyMap<string, { readonly from: string; readonly name: string }>;
};

/** Reads sources once each, and works out the limits in them. */
export class LimitReader {
  private readonly sources = new Map<string, Source | undefined>();

  constructor(private readonly root: string) {}

  /** The limits in `text`, the file at `path` under the root, that are too short and don't say why. */
  shortLimits(path: string, text: string, suite: Suite): ShortLimit[] {
    if (!mayHoldLimit(text, suite)) return [];
    const source = this.parse(path, text);
    const found: ShortLimit[] = [];
    const check = (at: AstNode, where: string, value: AstNode | undefined, least: number) => {
      const limit = this.limit(source, value);
      let problem: string | undefined;
      if (limit === undefined) problem = `can't be shown to be ${least} ms or more`;
      else if (limit.reason) return;
      else if (limit.ms < least) problem = `is ${limit.ms} ms, under ${least}`;
      else if (suite === "unit" && least === LEAST.test && !limit.scaled) {
        problem = "isn't scaled to the run's load (scaledTestTimeout)";
      }
      if (problem !== undefined) {
        found.push({ file: path, line: source.lineOf(at), where, problem });
      }
    };
    // Objects whose `timeout` isn't a wait's, or has been checked against another least.
    const settled = new Set<AstNode>();
    for (const node of source.nodes) {
      if (node.type === "CallExpression") this.checkCall(source, node, suite, check, settled);
    }
    for (const node of source.nodes) {
      if (node.type === "ObjectExpression") {
        const timeout = property(node, "timeout");
        if (suite === "e2e" && timeout !== undefined && !settled.has(node)) {
          // A run's own limit for a test, at the top of its config, is a test's.
          const forTests = property(node, "testDir") !== undefined;
          check(timeout, "timeout", timeout, forTests ? LEAST.test : LEAST.wait);
        }
        for (const key of ["testTimeout", "hookTimeout"]) {
          const value = property(node, key);
          if (value !== undefined) check(value, key, value, LEAST.test);
        }
        // A config's `expect: { poll: { timeout } }`: what every `expect.poll` gets.
        const poll = suite === "unit" ? property(node, "poll") : undefined;
        const wait = poll && property(poll, "timeout");
        if (wait !== undefined) check(wait, "poll", wait, LEAST.unitWait);
      }
      if (suite === "e2e" && node.type === "AssignmentExpression") {
        const left = child(node, "left");
        if (left?.type === "MemberExpression" && textOf(child(left, "property")) === "timeout") {
          check(node, "timeout", child(node, "right"), LEAST.wait);
        }
      }
    }
    return found.toSorted((a, b) => a.line - b.line);
  }

  private checkCall(
    source: Source,
    call: AstNode,
    suite: Suite,
    check: (at: AstNode, where: string, value: AstNode | undefined, least: number) => void,
    settled: Set<AstNode>,
  ): void {
    const name = calledName(call) ?? "";
    const args = argumentsOf(call);
    const callee = bare(child(call, "callee"));
    const root = rootName(callee);
    const [first] = args;
    // The browser's own, whose `timeout` is when to stop waiting for an idle moment.
    if (name === "requestIdleCallback" && args[1] !== undefined) settled.add(args[1]);
    if (root === "AbortSignal" && name === "timeout") check(call, name, first, LEAST.wait);
    if (ELAPSED_BOUND.has(name) && this.measuresTime(source, callee)) {
      check(call, name, first, LEAST.wait);
    }
    if (suite === "e2e") {
      if (/^setDefault(?:Navigation)?Timeout$/.test(name)) check(call, name, first, LEAST.wait);
      // `test.setTimeout(ms)`, not a timer's `setTimeout(callback, ms)`.
      if (name === "setTimeout" && callee?.type === "MemberExpression" && args.length === 1) {
        check(call, name, first, LEAST.test);
      }
      if (name === "configure" && root !== "expect" && first?.type === "ObjectExpression") {
        settled.add(first);
        const timeout = property(first, "timeout");
        if (timeout !== undefined) check(timeout, name, timeout, LEAST.test);
      }
      return;
    }
    const isHook = HOOKS.has(name) && callee?.type === "Identifier";
    // `it.each(…)` and `it.skipIf(…)` give the test's function, which is called next.
    const isTest = root !== undefined && GROUPS_AND_TESTS.has(root) && args.length > 1;
    if (isTest || isHook) {
      for (const arg of args.slice(1)) {
        if (arg === undefined || /^(?:Arrow)?FunctionExpression$/.test(arg.type)) continue;
        const options = this.object(source, arg);
        const value = options === undefined ? arg : property(options, "timeout");
        // The test itself, given by its name, is a function: no number to read.
        if (options === undefined && !this.mayBeLimit(source, arg)) continue;
        if (value !== undefined) check(arg, root ?? name, value, LEAST.test);
      }
      return;
    }
    if (UNIT_WAIT.test(name)) {
      for (const arg of args.slice(1)) {
        const options = this.object(source, arg);
        const value = options === undefined ? undefined : property(options, "timeout");
        if (value !== undefined) check(value, name, value, LEAST.unitWait);
        else if (arg?.type === "NumericLiteral") check(arg, name, arg, LEAST.unitWait);
      }
    }
  }

  /** Whether `node`, a test's or a hook's argument, could be its limit rather than its function. */
  private mayBeLimit(source: Source, node: AstNode): boolean {
    if (node.type === "NumericLiteral" || node.type === "BinaryExpression") return true;
    if (this.limit(source, node) !== undefined) return true;
    if (node.type === "CallExpression") return SCALING.has(calledName(node) ?? "");
    // A constant in capitals is a number whose value can't be followed.
    return node.type === "Identifier" && /^[A-Z][A-Z0-9_]*$/.test(textOf(node) ?? "");
  }

  /** Whether `expect(…)`, before a bound such as `.toBeLessThan`, is given a time taken by a clock. */
  private measuresTime(source: Source, callee: AstNode | undefined): boolean {
    const expected = callee === undefined ? undefined : bare(child(callee, "object"));
    if (expected?.type !== "CallExpression") return false;
    const elapsed = (node: AstNode | undefined, depth = 0): boolean => {
      if (node === undefined || depth > 5) return false;
      // One time over another is how many times longer it took, which a busy computer moves less.
      if (node.type === "BinaryExpression" && node.operator === "/") {
        if (elapsed(child(node, "right"), depth + 1)) return false;
      }
      return nodesIn(node).some(
        (each) =>
          (each.type === "CallExpression" &&
            calledName(each) === "now" &&
            /^(?:Date|performance)$/.test(rootName(child(each, "callee")) ?? "")) ||
          (each.type === "Identifier" &&
            elapsed(source.constants.get(textOf(each) ?? ""), depth + 1)),
      );
    };
    return elapsed(argumentsOf(expected)[0]);
  }

  /** `node` as an object written out, or the constant one it names. */
  private object(source: Source, node: AstNode | undefined): AstNode | undefined {
    if (node?.type === "ObjectExpression") return node;
    if (node?.type !== "Identifier") return undefined;
    const value = bare(source.constants.get(textOf(node) ?? ""));
    return value?.type === "ObjectExpression" ? value : undefined;
  }

  /** What `node` is known to be at least, or `undefined` when it can't be worked out. */
  private limit(source: Source, node: AstNode | undefined, depth = 0): Limit | undefined {
    const at = bare(node);
    if (at === undefined || depth > 10) return undefined;
    const next = (each: AstNode | undefined, from = source) => this.limit(from, each, depth + 1);
    switch (at.type) {
      case "NumericLiteral":
        return typeof at.value === "number"
          ? { ms: at.value, scaled: false, reason: false }
          : undefined;
      case "BinaryExpression": {
        const [a, b] = [next(child(at, "left")), next(child(at, "right"))];
        if (a === undefined || b === undefined) return undefined;
        const both = { scaled: a.scaled || b.scaled, reason: a.reason || b.reason };
        if (at.operator === "+") return { ms: a.ms + b.ms, ...both };
        if (at.operator === "*") return { ms: a.ms * b.ms, ...both };
        // By a number as it stands: one that is scaled is only known to be at least so much.
        return at.operator === "/" && !b.scaled ? { ms: a.ms / b.ms, ...both } : undefined;
      }
      case "Identifier": {
        const name = textOf(at) ?? "";
        if (source.constants.has(name)) return next(source.constants.get(name));
        const imported = source.imports.get(name);
        const from = imported === undefined ? undefined : this.read(imported.from);
        return imported === undefined || from === undefined
          ? undefined
          : next(from.constants.get(imported.name), from);
      }
      case "MemberExpression": {
        const object = this.object(source, bare(child(at, "object")));
        const key = textOf(child(at, "property"));
        return object === undefined || key === undefined ? undefined : next(property(object, key));
      }
      case "CallExpression": {
        const name = calledName(at) ?? "";
        const args = argumentsOf(at);
        // Its two arguments are held by its type, and that the reason isn't empty by itself.
        if (name === "shortLimit") return { ms: 0, scaled: true, reason: true };
        if (name === "max" && rootName(child(at, "callee")) === "Math") {
          const known = args.map((each) => next(each)).filter((each) => each !== undefined);
          return known.toSorted((a, b) => b.ms - a.ms)[0];
        }
        const inner = SCALING.has(name) ? next(args[0]) : undefined;
        return inner === undefined ? undefined : { ...inner, scaled: true };
      }
      default:
        return undefined;
    }
  }

  /** The source at `path` under the root, read once; none when there is no such file. */
  private read(path: string): Source | undefined {
    if (!this.sources.has(path)) {
      const file = join(this.root, path);
      this.sources.set(
        path,
        existsSync(file) ? this.parse(path, readFileSync(file, "utf8")) : undefined,
      );
    }
    return this.sources.get(path);
  }

  private parse(path: string, text: string): Source {
    const { ast, lineAt } = parsed(text, path.endsWith("x"));
    const nodes = nodesIn(ast);
    const constants = new Map<string, AstNode | undefined>();
    const imports = new Map<string, { from: string; name: string }>();
    for (const node of nodes) {
      if (node.type === "VariableDeclaration" && Array.isArray(node.declarations)) {
        for (const each of node.declarations) {
          const name = textOf(child(each, "id"));
          if (name === undefined) continue;
          // One that can change, or shares its name with another, can't be followed.
          const known = node.kind === "const" && !constants.has(name);
          constants.set(name, known ? child(each, "init") : undefined);
        }
      }
      if (node.type === "ImportDeclaration" && Array.isArray(node.specifiers)) {
        const from = textOf(child(node, "source"));
        if (from?.startsWith(".") !== true) continue;
        const file = join(dirname(path), from).replaceAll("\\", "/").replace(/\.js$/, ".ts");
        for (const each of node.specifiers) {
          const local = textOf(child(each, "local"));
          if (local === undefined) continue;
          imports.set(local, { from: file, name: textOf(child(each, "imported")) ?? local });
        }
      }
    }
    return { path, nodes, lineOf: (node) => lineAt(node.span), constants, imports };
  }
}
