import {
  COMPONENT_PLACES_MAX,
  type ComponentPlace,
  type ComponentProblem,
  type ComponentProblemCode,
  componentProblem,
  isExternalUrl,
  PROBLEM_NAME_MAX,
} from "@webforge/model";
import type { AnyNode, CallExpression, NewExpression, ObjectExpression, Program } from "acorn";
import { full } from "acorn-walk";
import { effectsIn } from "./component-effects.js";
import { nameOf } from "./node-name.js";

// What a read of a component's code finds beyond why it's refused (C8, #2166): a name Webforge
// doesn't have, a call that reaches the internet, a web address, a script, a handler or an effect
// that never runs. Only the check says it, so a component that draws today still draws. Like the refusals, it
// isn't a boundary: what's put together as the code runs gets past, and the hidden view and the
// cleaning are what protect.

/** What `@webforge/component` offers: a test there holds it to `contract.d.ts`. */
export const COMPONENT_NAMES: ReadonlySet<string> = new Set([
  "Carousel",
  "CarouselButton",
  "Link",
  "Picture",
  "RichText",
  "Slide",
  "Tab",
  "Tabs",
  "defineCustomComponent",
]);

/** What a page reaches the internet with, by the global it's called. */
const REACHES_OUT: ReadonlySet<string> = new Set([
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "WebTransport",
  "RTCPeerConnection",
]);

/** What the page's globals can be read from. */
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set([
  "window",
  "globalThis",
  "self",
  "document",
  "top",
  "parent",
]);

/** The ways to leave the page that `location` has. */
const LEAVES: ReadonlySet<string> = new Set(["assign", "replace", "reload"]);

/** The attributes a tag loads or opens an address with. */
const ADDRESS_ATTRIBUTES: ReadonlySet<string> = new Set([
  "href",
  "xlinkHref",
  "src",
  "srcSet",
  "poster",
  "action",
  "formAction",
  "data",
  "style",
  "className",
]);

/** How deep in a definition a place is: `fields.prices.fields.name.kind`. */
const PLACE_DEPTH = 5;

/** What {@link findingsIn} gives. */
type Findings = {
  readonly found: readonly ComponentProblem[];
  readonly places: readonly ComponentPlace[];
  /** The lines of the effects that ask for the present date or time (#3184). */
  readonly clockEffects: readonly number[];
};

/** Whether `text` is an address on another website, with a website in it: `https://` alone isn't. */
const isAddress = (text: string): boolean => isExternalUrl(text) && /^[^/]*\/\/[^\s/]/.test(text);

/** The web address the attribute `name` loads or opens, given `text`; undefined without one. */
function addressIn(name: string, text: string): string | undefined {
  // In a style, only what it loads.
  if (name === "style" || name === "className") {
    return /url\(\s*["']?((?:https?:)?\/\/[^\s"'()/][^\s"'()]*)/i.exec(text)?.[1];
  }
  const given = text.trim();
  if (name !== "srcSet") return isAddress(given) ? given.split(/\s/, 1)[0] : undefined;
  return given.split(/[\s,]+/).find(isAddress);
}

/** A name of a kind of XML, which looks like an address and is never opened: `xmlns`. */
const isNamespace = (text: string) => text.startsWith("http://www.w3.org/");

/** A node with a text in it: a string, or a part of a template. */
type TextNode = Extract<AnyNode, { type: "Literal" | "TemplateElement" }>;

const isText = (node: AnyNode): node is TextNode =>
  (node.type === "Literal" && typeof node.value === "string") || node.type === "TemplateElement";

const textOf = (node: TextNode): string =>
  node.type === "TemplateElement" ? (node.value.cooked ?? "") : String(node.value);

/** What the code names, gathered in one walk: what's read depends on names declared below it. */
function gather(tree: Program) {
  /** Every name the code declares anywhere: one of those is never the page's own. */
  const declared = new Set<string>();
  const assigned = new Set<AnyNode>();
  /** `jsx` and its like, and `defineCustomComponent`, by what the code calls them. */
  const imported = new Map<string, string>();
  const nodes: AnyNode[] = [];
  const patterns: Extract<AnyNode, { type: "Identifier" }>[] = [];
  full(tree, (each, _state, type) => {
    const node = each as AnyNode;
    nodes.push(node);
    if (node.type === "AssignmentExpression") assigned.add(node.left);
    if (node.type === "Identifier" && type === "VariablePattern") patterns.push(node);
    if (node.type !== "ImportDeclaration") return;
    for (const specifier of node.specifiers) {
      declared.add(specifier.local.name);
      if (specifier.type !== "ImportSpecifier") continue;
      imported.set(specifier.local.name, importedName(specifier.imported));
    }
  });
  // `location = place` is read as `const location = place` is.
  for (const node of patterns) if (!assigned.has(node)) declared.add(node.name);
  return { declared, imported, nodes };
}

const importedName = (name: Extract<AnyNode, { type: "Identifier" | "Literal" }>): string =>
  name.type === "Identifier" ? name.name : String(name.value);

/** What `tree`, a component's code as plain JavaScript, has in it, and where its definition is. */
export function findingsIn(tree: Program): Findings {
  const { declared, imported, nodes } = gather(tree);
  const found: ComponentProblem[] = [];
  const add = (code: ComponentProblemCode, node: AnyNode, name?: string) => {
    found.push(componentProblem(code, { line: node.loc?.start.line, name }));
  };

  /** Whether `node` is the page's own `name`: `fetch`, `window.fetch`. */
  const isGlobal = (node: AnyNode, name: string): boolean => {
    if (node.type === "Identifier") return node.name === name && !declared.has(name);
    return (
      node.type === "MemberExpression" &&
      nameOf(node.property, node.computed) === name &&
      node.object.type === "Identifier" &&
      GLOBAL_OBJECTS.has(node.object.name) &&
      !declared.has(node.object.name)
    );
  };

  /** Texts that have been read as what they are, or needn't be. */
  const read = new Set<AnyNode>();
  const constants = constantsOf(tree);
  let definition: ObjectExpression | undefined;

  /** Reads one attribute of a tag. */
  const attribute = (name: string, value: AnyNode) => {
    if (/^on[A-Z]/.test(name)) add("handler", value, name);
    // The rest hold no address, and an element inside one is read as itself.
    if (!ADDRESS_ATTRIBUTES.has(name) && !name.startsWith("xmlns")) return;
    full(value, (each) => {
      const node = each as AnyNode;
      if (!isText(node) || read.has(node)) return;
      const text = textOf(node);
      if (name.startsWith("xmlns")) read.add(node);
      const address = ADDRESS_ATTRIBUTES.has(name) ? addressIn(name, text) : undefined;
      if (address === undefined) return;
      read.add(node);
      add("address", node, address);
    });
  };

  /** Reads a call that makes an element: `jsx("a", { href: … })`. */
  const element = (call: CallExpression) => {
    const [tag, attributes, ...children] = call.arguments;
    if (tag?.type === "Literal" && tag.value === "script") add("script", call);
    const isTag = tag?.type === "Literal";
    if (attributes?.type === "ObjectExpression") {
      for (const each of attributes.properties) {
        if (each.type !== "Property") continue;
        const name = nameOf(each.key, each.computed);
        if (name === "children") children.push(each.value);
        else if (isTag && name !== undefined) attribute(name, each.value);
      }
    }
    // The words between two tags load nothing.
    for (const child of children) {
      for (const one of child.type === "ArrayExpression" ? child.elements : [child]) {
        if (one?.type === "Literal") read.add(one);
        if (one?.type === "TemplateLiteral") for (const part of one.quasis) read.add(part);
      }
    }
  };

  const call = (node: CallExpression | NewExpression) => {
    const { callee } = node;
    if (node.type === "NewExpression") {
      if (isGlobal(callee, "Image")) add("network", node, "new Image");
      return;
    }
    const called = callee.type === "Identifier" ? imported.get(callee.name) : undefined;
    if (called === "jsx" || called === "jsxs" || called === "createElement") element(node);
    if (called === "defineCustomComponent") {
      const [given] = node.arguments;
      definition ??= objectOf(given, constants);
    }
    if (isGlobal(callee, "open")) add("network", node, "window.open");
    if (callee.type !== "MemberExpression") return;
    const name = nameOf(callee.property, callee.computed);
    if (name === "createElement") element(node);
    if (name !== undefined && LEAVES.has(name) && isGlobal(callee.object, "location")) {
      add("network", node, `location.${name}`);
    }
  };

  for (const node of nodes) {
    switch (node.type) {
      case "ImportDeclaration":
        read.add(node.source);
        if (node.source.value !== "@webforge/component") break;
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") continue;
          const name =
            specifier.type === "ImportSpecifier"
              ? importedName(specifier.imported)
              : specifier.local.name;
          if (specifier.type === "ImportSpecifier" && COMPONENT_NAMES.has(name)) continue;
          add("no-such-name", node, name);
        }
        break;
      case "Identifier":
        if (REACHES_OUT.has(node.name) && isGlobal(node, node.name)) {
          add("network", node, node.name);
        }
        break;
      case "MemberExpression": {
        const name = nameOf(node.property, node.computed);
        if (name === undefined) break;
        if (name === "sendBeacon" || (REACHES_OUT.has(name) && isGlobal(node, name))) {
          add("network", node, name);
        }
        break;
      }
      case "AssignmentExpression": {
        const { left } = node;
        const changed = left.type === "MemberExpression" ? left.object : left;
        if (isGlobal(left, "location") || isGlobal(changed, "location")) {
          add("network", node, "location");
        }
        break;
      }
      case "CallExpression":
      case "NewExpression":
        call(node);
        break;
      default:
    }
  }

  const effects = effectsIn(nodes);
  for (const { name, node } of effects) add("effect", node, name);

  const given = definition === undefined ? [] : partsOf(definition, constants);
  // What a field is called and starts with is the person's own text.
  const own = given.filter(({ path }) => path[0] === "fields" || path[0] === "defaults");
  const isOwn = (node: AnyNode) =>
    own.some(({ value }) => value.start <= node.start && node.end <= value.end);
  for (const node of nodes) {
    if (!isText(node) || read.has(node)) continue;
    const text = textOf(node).trim();
    // One by itself, as an address in a sentence is only read.
    if (!isAddress(text) || /\s/.test(text)) continue;
    if (!isNamespace(text) && !isOwn(node)) add("address-in-text", node, text);
  }
  return {
    found,
    clockEffects: effects
      .flatMap(({ node, readsClock }) => (readsClock ? (node.loc?.start.line ?? []) : []))
      .slice(0, COMPONENT_PLACES_MAX),
    places: given.flatMap(({ path, line }) => {
      const joined = path.join(".");
      return line === undefined || joined.length > PROBLEM_NAME_MAX ? [] : [{ path: joined, line }];
    }),
  };
}

/** The code's own constants with something in them, by name, so a definition may use one. */
function constantsOf({ body }: Program): ReadonlyMap<string, AnyNode> {
  const constants = new Map<string, AnyNode>();
  for (const each of body) {
    const statement = each.type === "ExportNamedDeclaration" ? each.declaration : each;
    if (statement?.type !== "VariableDeclaration" || statement.kind !== "const") continue;
    for (const { id, init } of statement.declarations) {
      if (id.type === "Identifier" && init != null) constants.set(id.name, init);
    }
  }
  return constants;
}

/** `node`, or what the constant it names is. */
const constantOf = (node: AnyNode, constants: ReadonlyMap<string, AnyNode>): AnyNode =>
  node.type === "Identifier" ? (constants.get(node.name) ?? node) : node;

function objectOf(
  node: AnyNode | undefined,
  constants: ReadonlyMap<string, AnyNode>,
): ObjectExpression | undefined {
  const value = node === undefined ? undefined : constantOf(node, constants);
  return value?.type === "ObjectExpression" ? value : undefined;
}

/** One part of a definition: its path in it, its line, and what the code gives it. */
type Part = {
  readonly path: readonly string[];
  readonly line: number | undefined;
  readonly value: AnyNode;
};

/** The parts of `definition`, each before those inside it, as far as the code itself says them. */
function partsOf(
  definition: ObjectExpression,
  constants: ReadonlyMap<string, AnyNode>,
): readonly Part[] {
  const parts: Part[] = [];
  const visit = (node: AnyNode, path: readonly string[]): void => {
    if (path.length === PLACE_DEPTH) return;
    const inside: (readonly [name: string, at: AnyNode, value: AnyNode])[] = [];
    if (node.type === "ObjectExpression") {
      for (const each of node.properties) {
        if (each.type !== "Property") continue;
        const name = nameOf(each.key, each.computed);
        if (name !== undefined) inside.push([name, each, each.value]);
      }
    } else if (node.type === "ArrayExpression") {
      node.elements.forEach((each, index) => {
        if (each !== null) inside.push([String(index), each, each]);
      });
    }
    for (const [name, at, written] of inside) {
      if (parts.length === COMPONENT_PLACES_MAX) return;
      const value = constantOf(written, constants);
      parts.push({ path: [...path, name], line: at.loc?.start.line, value });
      visit(value, [...path, name]);
    }
  };
  visit(definition, []);
  return parts;
}
