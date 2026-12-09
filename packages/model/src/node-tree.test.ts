import { describe, expect, it } from "vitest";
import type { NodeDoc } from "./documents.js";
import {
  childListsOf,
  eachNode,
  type FieldKindsOf,
  findNode,
  findParent,
  isChildList,
  nodesIn,
  removeNode,
  slotFieldsOf,
} from "./node-tree.js";

const tree = (): NodeDoc[] => [
  {
    type: "Section",
    props: {
      id: "section",
      content: [
        { type: "Heading", props: { id: "heading", text: "Hello" } },
        { type: "Text", props: { id: "text", text: "<p>Hi</p>" } },
      ],
    },
  },
  { type: "Faq", props: { id: "faq", items: [{ id: "q1", question: "Why?" }] } },
];

describe("the page tree (4.8)", () => {
  it("finds a node anywhere in the tree, in document order", () => {
    expect(findNode(tree(), (node) => node.props.id === "text")?.type).toBe("Text");
    expect(findNode(tree(), (node) => node.type === "Section")?.props.id).toBe("section");
    expect(findNode(tree(), (node) => node.props.id === "nowhere")).toBeUndefined();
  });

  it("finds the node whose slot holds a node, and none for a node at the top (6.16c)", () => {
    expect(findParent(tree(), "text")?.props.id).toBe("section");
    expect(findParent(tree(), "section")).toBeUndefined();
    // A list's plain item isn't a node, so nothing holds one as such.
    expect(findParent(tree(), "q1")).toBeUndefined();
    expect(findParent(tree(), "nowhere")).toBeUndefined();
  });

  it("removes a node from its slot, and leaves a list's plain items alone", () => {
    const nodes = tree();
    expect(removeNode(nodes, "heading")).toBe(true);
    expect(findNode(nodes, (node) => node.props.id === "heading")).toBeUndefined();
    expect(removeNode(nodes, "q1")).toBe(false);
    expect(removeNode(nodes, "faq")).toBe(true);
    expect(nodes.map((node) => node.props.id)).toEqual(["section"]);
  });
});

describe("what holds child nodes (#1991)", () => {
  /** A Section with an empty slot, and a form field with an empty list field and a page list. */
  const section: NodeDoc = {
    type: "Section",
    props: {
      id: "section",
      content: [{ type: "Heading", props: { id: "heading", text: "Hi" } }],
      aside: [],
      options: [],
      leaveOut: ["home"],
    },
  };
  const FIELDS: FieldKindsOf = (type) =>
    type === "Section"
      ? {
          content: { kind: "slot" },
          aside: { kind: "slot" },
          missing: { kind: "slot" },
          options: { kind: "list" },
          leaveOut: { kind: "pages" },
        }
      : undefined;

  it("by the value: non-empty arrays of nodes only, as stored", () => {
    const lists = childListsOf(section);
    expect(lists.map(([name]) => name)).toEqual(["content"]);
    expect(lists[0]?.[1]).toBe(section.props.content);
    expect(isChildList([])).toBe(false);
    expect(isChildList(["home"])).toBe(false);
    expect(isChildList([{ question: "Why?" }])).toBe(false);
  });

  // Only code that skips the schema can make such an array.
  it("leaves out an array that holds anything but nodes: it's no slot", () => {
    const heading: NodeDoc = { type: "Heading", props: { id: "mixed-heading" } };
    const mixed: NodeDoc = { type: "Section", props: { id: "mixed", content: [heading, "x"] } };
    expect(childListsOf(mixed)).toEqual([]);
    expect([...eachNode([mixed])].map(({ node }) => node.props.id)).toEqual(["mixed"]);
    expect(findNode([mixed], (node) => node.props.id === "mixed-heading")).toBeUndefined();
  });

  it("gives the child nodes a value holds, as stored, or none", () => {
    expect(nodesIn(section.props.content)).toBe(section.props.content);
    expect(nodesIn(section.props.aside)).toEqual([]);
    expect(nodesIn(section.props.leaveOut)).toEqual([]);
    expect(nodesIn(undefined)).toEqual([]);
  });

  it("finds the parent of the first node with an id, in document order", () => {
    const twice: NodeDoc[] = [
      { type: "Section", props: { id: "first", content: [{ type: "Text", props: { id: "t" } }] } },
      { type: "Section", props: { id: "second", content: [{ type: "Text", props: { id: "t" } }] } },
    ];
    expect(findParent(twice, "t")?.props.id).toBe("first");
  });

  it("by the component: its slot fields, an empty one too, and never a list field", () => {
    const slots = slotFieldsOf(section, FIELDS);
    expect(slots.map(([name]) => name)).toEqual(["content", "aside"]);
    expect(slots[1]?.[1]).toBe(section.props.aside);
    expect(slotFieldsOf({ type: "Unknown", props: { id: "u", content: [] } }, FIELDS)).toEqual([]);
  });

  it("walks a node's children with where each sits", () => {
    const [top, heading] = [...eachNode([section])];
    expect(top).toMatchObject({ node: section, parent: undefined, slot: undefined, index: 0 });
    expect(heading).toMatchObject({ parent: section, slot: "content", index: 0 });
    expect(heading?.ancestors).toEqual([section]);
  });
});
