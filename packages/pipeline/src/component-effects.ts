import type { AnyNode, CallExpression, NewExpression } from "acorn";
import { full } from "acorn-walk";
import { nameOf } from "./node-name.js";

// React's effects in a component's code (#3184). They run once it's on a page, and a website is
// drawn once, before that: an effect never runs for a visitor. They're found by reading the code,
// not by watching it run, so one in a part no draw reaches is found too.

/** React's hooks that run nothing until a component is on a page. */
const EFFECTS: ReadonlySet<string> = new Set([
  "useEffect",
  "useLayoutEffect",
  "useInsertionEffect",
]);

/** An effect in the code: the hook's own name, whatever the code calls it, and where it is. */
type Effect = {
  readonly name: string;
  readonly node: CallExpression;
  /** It asks for the present date or time, itself or in a function of the code's own it uses. */
  readonly readsClock: boolean;
};

type FunctionNode = Extract<
  AnyNode,
  { type: "ArrowFunctionExpression" | "FunctionExpression" | "FunctionDeclaration" }
>;

const isFunction = (node: AnyNode): node is FunctionNode =>
  node.type === "ArrowFunctionExpression" ||
  node.type === "FunctionExpression" ||
  node.type === "FunctionDeclaration";

/** The effects in a component's code, given every node of it, in order. */
export function effectsIn(nodes: readonly AnyNode[]): readonly Effect[] {
  /** What the code calls React itself, and each hook of it, by the hook's own name. */
  const react = new Set<string>();
  const hooks = new Map<string, string>();
  for (const node of nodes) {
    if (node.type !== "ImportDeclaration" || node.source.value !== "react") continue;
    for (const specifier of node.specifiers) {
      const { local } = specifier;
      if (specifier.type !== "ImportSpecifier") react.add(local.name);
      else if (specifier.imported.type === "Identifier") {
        const { name } = specifier.imported;
        if (name === "default") react.add(local.name);
        else if (EFFECTS.has(name)) hooks.set(local.name, name);
      }
    }
  }
  const isReact = (node: AnyNode | null | undefined) =>
    node?.type === "Identifier" && react.has(node.name);
  /** The hook `node` is, if it's one of {@link EFFECTS}. */
  const hookOf = (node: AnyNode): string | undefined => {
    if (node.type === "Identifier") return hooks.get(node.name);
    if (node.type !== "MemberExpression" || !isReact(node.object)) return undefined;
    const name = nameOf(node.property, node.computed);
    return name !== undefined && EFFECTS.has(name) ? name : undefined;
  };

  const functions = new Map<string, FunctionNode>();
  for (const node of nodes) {
    if (node.type === "FunctionDeclaration" && node.id != null) functions.set(node.id.name, node);
    if (node.type !== "VariableDeclarator" || node.init == null) continue;
    const { id, init } = node;
    if (id.type === "Identifier") {
      const hook = hookOf(init);
      if (hook !== undefined) hooks.set(id.name, hook);
      if (isFunction(init)) functions.set(id.name, init);
    } else if (id.type === "ObjectPattern" && isReact(init)) {
      // `const { useEffect: run } = React`.
      for (const each of id.properties) {
        if (each.type !== "Property" || each.value.type !== "Identifier") continue;
        const name = nameOf(each.key, each.computed);
        if (name !== undefined && EFFECTS.has(name)) hooks.set(each.value.name, name);
      }
    }
  }

  return nodes.flatMap((node) => {
    if (node.type !== "CallExpression") return [];
    const name = hookOf(node.callee);
    if (name === undefined) return [];
    const [given] = node.arguments;
    const run = given?.type === "Identifier" ? functions.get(given.name) : given;
    if (run !== undefined && onlyTidies(run)) return [];
    return [{ name, node, readsClock: run !== undefined && readsClock(run, functions) }];
  });
}

/** Whether an effect does nothing but give what tidies up after it, or nothing at all. */
function onlyTidies(run: AnyNode): boolean {
  if (!isFunction(run)) return false;
  if (run.body.type !== "BlockStatement") return isFunction(run.body);
  const [first, ...others] = run.body.body;
  if (first === undefined) return true;
  return (
    others.length === 0 &&
    first.type === "ReturnStatement" &&
    (first.argument == null || isFunction(first.argument))
  );
}

/** Whether `run` asks for the present date or time, itself or in one of `functions` it names. */
function readsClock(run: AnyNode, functions: ReadonlyMap<string, FunctionNode>): boolean {
  const waiting: AnyNode[] = [run];
  const seen = new Set<AnyNode>(waiting);
  let reads = false;
  for (const each of waiting) {
    full(each, (inside) => {
      const node = inside as AnyNode;
      if (asksNow(node)) reads = true;
      const used = node.type === "Identifier" ? functions.get(node.name) : undefined;
      if (used === undefined || seen.has(used)) return;
      seen.add(used);
      waiting.push(used);
    });
  }
  return reads;
}

/** Whether `node` is a way to ask for now: `new Date()`, `Date.now()`, a date format, `Temporal.Now`. */
function asksNow(node: AnyNode): boolean {
  if (node.type === "MemberExpression") {
    const { object } = node;
    const name = nameOf(node.property, node.computed);
    if (object.type !== "Identifier") return false;
    return (
      (object.name === "Date" && name === "now") ||
      (object.name === "Temporal" && name === "Now") ||
      (object.name === "Intl" && name === "DateTimeFormat")
    );
  }
  return node.type === "CallExpression" || node.type === "NewExpression" ? isNewDate(node) : false;
}

/** `Date()` is now whatever it's given; `new Date(day)` is that day. */
const isNewDate = ({ type, callee, arguments: given }: CallExpression | NewExpression): boolean =>
  callee.type === "Identifier" &&
  callee.name === "Date" &&
  (type === "CallExpression" || given.length === 0);
