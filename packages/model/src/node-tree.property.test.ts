import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isNodeDoc, type NodeDoc } from "./documents.js";
import { eachNode, findNode, mapNodes } from "./node-tree.js";

// The walker against the walks it replaced (#1991), over trees as a site holds them: slots full and
// empty, list fields of plain items full and empty, a page's links as strings, nested slots.

/** The walk `findNode` and `site-elements` did before #1991: every array's nodes, in order. */
function oldOrder(nodes: readonly NodeDoc[], found: string[] = []): string[] {
  for (const node of nodes) {
    found.push(node.props.id);
    for (const value of Object.values(node.props)) {
      if (Array.isArray(value)) oldOrder(value.filter(isNodeDoc), found);
    }
  }
  return found;
}

let next = 0;
const { tree } = fc.letrec<{ node: NodeDoc; tree: NodeDoc[] }>((arbitrary) => ({
  node: fc
    .record({
      type: fc.constantFrom("Section", "Heading", "Columns", "Faq", "FormField", "MenuLinks"),
      content: fc.oneof({ depthSize: "small" }, fc.constant(undefined), arbitrary("tree")),
      items: fc.option(fc.array(fc.record({ question: fc.string() }), { maxLength: 3 })),
      options: fc.option(fc.constant([])),
      leaveOut: fc.option(fc.array(fc.string(), { maxLength: 2 })),
    })
    .map(({ type, content, items, options, leaveOut }) => {
      next += 1;
      const props: Record<string, unknown> = { id: `n${next}` };
      if (content !== undefined) props.content = content;
      if (items !== null) props.items = items;
      if (options !== null) props.options = options;
      if (leaveOut !== null) props.leaveOut = leaveOut;
      return { type, props: props as NodeDoc["props"] };
    }),
  tree: fc.array(arbitrary("node"), { maxLength: 3 }),
}));

describe("the page tree's walker (#1991)", () => {
  it("visits exactly the nodes the old walks did, in the same order", () => {
    fc.assert(
      fc.property(tree, (nodes) => {
        const visited = [...eachNode(nodes)].map(({ node }) => node.props.id);
        expect(visited).toEqual(oldOrder(nodes));
        const found: string[] = [];
        findNode(nodes, (node) => {
          found.push(node.props.id);
          return false;
        });
        expect(found).toEqual(visited);
      }),
    );
  });

  it("gives each node the parent, slot and ancestors it sits under", () => {
    fc.assert(
      fc.property(tree, (nodes) => {
        for (const { node, parent, slot, list, index, ancestors } of eachNode(nodes)) {
          expect(list[index]).toBe(node);
          expect(ancestors.at(-1)).toBe(parent);
          if (parent === undefined) {
            expect(list).toBe(nodes);
            expect(slot).toBeUndefined();
          } else if (slot !== undefined) {
            expect(parent.props[slot]).toBe(list);
          }
        }
      }),
    );
  });

  it("gives back the same tree, object for object, when nothing changes", () => {
    fc.assert(
      fc.property(tree, (nodes) => {
        expect(mapNodes(nodes, (node) => node)).toBe(nodes);
      }),
    );
  });

  it("makes new only the nodes on the way to one that changes", () => {
    fc.assert(
      fc.property(tree, fc.nat(), (nodes, pick) => {
        const all = [...eachNode(nodes)];
        const target = all[pick % Math.max(all.length, 1)];
        if (target === undefined) return;
        const changed = mapNodes(nodes, (node) =>
          node.props.id === target.node.props.id
            ? { ...node, props: { ...node.props, marked: true } }
            : node,
        );
        const onTheWay = new Set([...target.ancestors, target.node].map((node) => node.props.id));
        for (const { node } of eachNode(changed)) {
          const before = all.find((each) => each.node.props.id === node.props.id)?.node;
          if (onTheWay.has(node.props.id)) expect(node).not.toBe(before);
          else expect(node).toBe(before);
        }
      }),
    );
  });
});
