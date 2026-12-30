import { eachNode, findNode as findIn, type NodeDoc, nodesIn, type PageDoc } from "@webforge/model";

/** Puck's id for the page's top-level list of sections. */
export const ROOT_ZONE = "root:default-zone";

/** Finds a node anywhere in the page by id. */
export function findNode(page: PageDoc, id: string): NodeDoc | undefined {
  return findIn(page.content, (node) => node.props.id === id);
}

/** The list of nodes a Puck zone (`<parentId>:<slot>`) refers to. */
export function zoneContent(page: PageDoc, zone: string = ROOT_ZONE): readonly NodeDoc[] {
  if (zone === ROOT_ZONE) {
    return page.content;
  }
  const separator = zone.lastIndexOf(":");
  const parent = findNode(page, zone.slice(0, separator));
  return nodesIn(parent?.props[zone.slice(separator + 1)]);
}

/** Where element `id` is in `page`: its parent's id, its slot and its place there. */
export function placeOf(page: PageDoc, id: string): string | undefined {
  for (const { node, parent, slot, index } of eachNode(page.content)) {
    if (node.props.id === id) return `${parent?.props.id ?? ""}:${slot ?? ""}:${index}`;
  }
  return undefined;
}

/** The node at `index` of `zone`. */
export function nodeAt(
  page: PageDoc,
  zone: string | undefined,
  index: number,
): NodeDoc | undefined {
  return zoneContent(page, zone)[index];
}

/** Every node in the page, in document order. */
export function allNodes(page: PageDoc): NodeDoc[] {
  return Array.from(eachNode(page.content), ({ node }) => node);
}
