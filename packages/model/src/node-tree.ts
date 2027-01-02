import { isNodeDoc, type NodeDoc } from "./documents.js";

// The page tree, walked one way (#1991). What holds child nodes is decided here, in two ways:
//
// - By the value, for walking: {@link isChildList} is the rule, which the walks call on each prop,
//   and {@link childListsOf} gives the props of a node that hold child nodes, as lists. A prop
//   holds child nodes when it's a non-empty array whose every item is a node. The file's schema
//   (`documents.ts`' `isSlot`) checks every item of an array that holds one node as a node, and a
//   list field's items never have `props`, so in a site that has been read an array is all nodes,
//   all list items or empty. An empty array is left out: it may be an empty slot or an empty list
//   field (a form field's options, a menu's pages), and walking it finds nothing either way.
// - By the component: {@link slotFieldsOf}, for "can this hold elements". Its fields say which props
//   are slots, an empty one included.
//
// Code that runs before the schema (the migrations' raw walker), or that guards something and so
// must see every node in every array whatever else it holds (the Custom Code cleaners, and the
// count of media in use: docs/anti-patterns.md #28), walks on its own, on purpose.

/** A prop of a node that holds child nodes: its name, and its nodes, as stored. */
export type ChildList = readonly [name: string, nodes: NodeDoc[]];

/** Whether a prop's `value` holds child nodes: a non-empty array of nodes (see the module's comment). */
export function isChildList(value: unknown): value is NodeDoc[] {
  return Array.isArray(value) && value.length > 0 && value.every(isNodeDoc);
}

/** No child nodes: what {@link nodesIn} gives for a value that holds none. */
const NO_NODES: readonly NodeDoc[] = [];

/** The child nodes a prop's `value` holds ({@link isChildList}), as stored, or none. */
export function nodesIn(value: unknown): readonly NodeDoc[] {
  return isChildList(value) ? value : NO_NODES;
}

/**
 * The props of `node` that hold child nodes, by their value: each non-empty array whose every item
 * is a node (see the module's comment). The arrays are the stored ones, never copies, so a caller
 * can tell whether it changed one.
 */
export function childListsOf(node: NodeDoc): ChildList[] {
  const lists: ChildList[] = [];
  for (const name of Object.keys(node.props)) {
    const value = node.props[name];
    if (isChildList(value)) lists.push([name, value]);
  }
  return lists;
}

/** A component's fields by kind, as a library or the catalogue's data gives them. */
export type FieldKindsOf = (
  type: string,
) => Readonly<Record<string, { readonly kind: string }>> | undefined;

/**
 * The slots of `node` by its component's fields (`fieldsOf`): each field of kind `slot` whose value
 * is an array of nodes, an empty one included, as stored. A slot the node has no value for is left
 * out.
 */
export function slotFieldsOf(node: NodeDoc, fieldsOf: FieldKindsOf): ChildList[] {
  return Object.entries(fieldsOf(node.type) ?? {}).flatMap(([name, field]): ChildList[] => {
    const value = node.props[name];
    return field.kind === "slot" && Array.isArray(value) && value.every(isNodeDoc)
      ? [[name, value]]
      : [];
  });
}

/** A node {@link eachNode} visits, and where it sits. */
export type NodeVisit = {
  readonly node: NodeDoc;
  /** The node whose slot holds it, or undefined at the top of the nodes walked. */
  readonly parent: NodeDoc | undefined;
  /** The name of that slot, or undefined at the top. */
  readonly slot: string | undefined;
  /** The list it's in, as stored. */
  readonly list: readonly NodeDoc[];
  readonly index: number;
  /** The nodes above it, outermost first. */
  readonly ancestors: readonly NodeDoc[];
};

/** Every node in `nodes` and their slots ({@link childListsOf}), in document order. */
export function eachNode(nodes: readonly NodeDoc[]): Generator<NodeVisit> {
  return visitNodes(nodes, undefined, undefined, []);
}

/** {@link eachNode}'s walk, for the nodes of `parent`'s `slot` below `ancestors`. */
function* visitNodes(
  nodes: readonly NodeDoc[],
  parent: NodeDoc | undefined,
  slot: string | undefined,
  ancestors: readonly NodeDoc[],
): Generator<NodeVisit> {
  for (const [index, node] of nodes.entries()) {
    yield { node, parent, slot, list: nodes, index, ancestors };
    const lists = childListsOf(node);
    if (lists.length === 0) continue;
    const below = [...ancestors, node];
    for (const [name, children] of lists) {
      yield* visitNodes(children, node, name, below);
    }
  }
}

/** The first node in `nodes` or their slots, in document order, that `matches`. */
export function findNode(
  nodes: readonly NodeDoc[],
  matches: (node: NodeDoc) => boolean,
): NodeDoc | undefined {
  for (const node of nodes) {
    if (matches(node)) return node;
    for (const value of Object.values(node.props)) {
      const found = isChildList(value) ? findNode(value, matches) : undefined;
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * Where the node `id` sits in `nodes` or their slots, as the keys down to it: `[2, "props",
 * "content", 0]`. Looked for in the plain nodes, it finds the same node in an Immer draft of them
 * with no draft made of the others (ADR 0007).
 */
export function nodePath(
  nodes: readonly NodeDoc[],
  id: string,
): readonly (string | number)[] | undefined {
  for (const [index, node] of nodes.entries()) {
    if (node.props.id === id) return [index];
    for (const [name, children] of childListsOf(node)) {
      const found = nodePath(children, id);
      if (found !== undefined) return [index, "props", name, ...found];
    }
  }
  return undefined;
}

/** The node at `path` ({@link nodePath}) in `nodes`, the nodes it was found in or a draft of them. */
export function nodeAtPath(nodes: readonly NodeDoc[], path: readonly (string | number)[]): NodeDoc {
  let target: unknown = nodes;
  for (const key of path) target = (target as Record<string | number, unknown>)[key];
  return target as NodeDoc;
}

/**
 * The node in `nodes` or their slots whose slot holds the node `id`, or undefined for one at the top
 * of `nodes` (a page's section), or one that isn't there.
 */
export function findParent(nodes: readonly NodeDoc[], id: string): NodeDoc | undefined {
  return parentIn(nodes, undefined, id);
}

/** {@link findParent} below `parent`, whose slot holds `nodes`. */
function parentIn(
  nodes: readonly NodeDoc[],
  parent: NodeDoc | undefined,
  id: string,
): NodeDoc | undefined {
  for (const node of nodes) {
    if (node.props.id === id) return parent;
    for (const value of Object.values(node.props)) {
      const found = isChildList(value) ? parentIn(value, node, id) : undefined;
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * Removes the node `id` from `nodes` or their slots; whether it was there. A list field's plain
 * items (an FAQ's questions as data, menu links) are no slot ({@link childListsOf}).
 */
export function removeNode(nodes: NodeDoc[], id: string): boolean {
  const index = nodes.findIndex((node) => node.props.id === id);
  if (index !== -1) {
    nodes.splice(index, 1);
    return true;
  }
  return nodes.some((node) => childListsOf(node).some(([, children]) => removeNode(children, id)));
}

/**
 * `node` with each list of nodes in its slots ({@link childListsOf}) as `change` makes it, which
 * gives a list back itself when nothing in it changes. `node` itself when none does.
 */
export function withChildLists(
  node: NodeDoc,
  change: (nodes: readonly NodeDoc[]) => readonly NodeDoc[],
): NodeDoc {
  let props: Record<string, unknown> | undefined;
  for (const [name, children] of childListsOf(node)) {
    const next = change(children);
    if (next === children) continue;
    props ??= { ...node.props };
    props[name] = next;
  }
  return props === undefined ? node : { ...node, props: props as NodeDoc["props"] };
}

/**
 * `nodes` as `change` makes each of them, the nodes in their slots ({@link childListsOf}) changed
 * first, or left out, with everything in it, where `change` gives `undefined`. Only what changes is
 * new: a node `change` gives back as it was, with nothing below it changed, is kept, and so are
 * `nodes` themselves when none changed. `change` returns a new node for one it changes and never
 * alters the one it's given, which may be the stored one.
 */
export function mapNodes(
  nodes: readonly NodeDoc[],
  change: (node: NodeDoc) => NodeDoc | undefined,
): readonly NodeDoc[] {
  let changed = false;
  const next: NodeDoc[] = [];
  for (const node of nodes) {
    const result = change(withChildLists(node, (children) => mapNodes(children, change)));
    if (result !== node) changed = true;
    if (result !== undefined) next.push(result);
  }
  return changed ? next : nodes;
}
