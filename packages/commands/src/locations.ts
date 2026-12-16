import {
  childListsOf,
  isSharedCopy,
  type NodeDoc,
  pageEntryOf,
  pageIdSchema,
  type SiteDoc,
  sharedSectionIdSchema,
  sharedSectionOf,
} from "@webforge/model";
import { z } from "zod";
import type { CommandTarget } from "./types.js";

/**
 * Where elements live: a page's content, the Header or Footer every page shares, or a shared
 * section's own section (which its linked copies on pages show).
 */
export const locationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("page"), pageId: pageIdSchema }),
  z.strictObject({ kind: z.literal("layout"), part: z.enum(["header", "footer"]) }),
  z.strictObject({ kind: z.literal("shared"), sharedSectionId: sharedSectionIdSchema }),
]);

/** See {@link locationSchema}. */
export type Location = z.infer<typeof locationSchema>;

/**
 * What a change at `location` names for the assistant's _Show_ (6.9b, #1990): its page, and the
 * element `nodeId` on it. None off a page: the Header, the Footer and a shared section are on many.
 */
export function targetAt(location: Location, nodeId?: string): { readonly target?: CommandTarget } {
  if (location.kind !== "page") return {};
  const { pageId } = location;
  return { target: nodeId === undefined ? { pageId } : { pageId, nodeId } };
}

/**
 * The top-level nodes at `location` in `site`, the array itself (a draft's, to change), or none
 * when the page or shared section isn't there. A shared section's is its one section, in a list
 * of its own: nothing splices it, as `canGo` refuses the top of anywhere but a page and
 * `removeNode` refuses a shared section's own section.
 *
 * Each kind finds its own kind of place only (#1990): the model's `elementsAt` takes any id, the
 * Header's first, so a page named "header" would reach the Header past its question (D7).
 */
export function nodesAt(site: SiteDoc, location: Location): NodeDoc[] | undefined {
  switch (location.kind) {
    case "page":
      return pageEntryOf(site.pages, location.pageId)?.doc.content;
    case "layout":
      return site.layout[location.part];
    case "shared": {
      // Its own sections only: an id such as "constructor" finds none (#1968).
      const shared = sharedSectionOf(site.sharedSections, location.sharedSectionId);
      return shared === undefined ? undefined : [shared.section];
    }
  }
}

/** A node and where it sits: its parent and slot (none at the top level), and its list. */
export type Placed = {
  readonly node: NodeDoc;
  readonly parent: NodeDoc | null;
  readonly slot: string | null;
  readonly list: NodeDoc[];
  readonly index: number;
};

/** The node `id` in `nodes` or their slots, and where it sits. */
export function locate(
  nodes: NodeDoc[],
  id: string,
  parent: NodeDoc | null = null,
  slot: string | null = null,
): Placed | undefined {
  for (const [index, node] of nodes.entries()) {
    if (node.props.id === id) return { node, parent, slot, list: nodes, index };
    for (const [name, children] of childListsOf(node)) {
      const found = locate(children, id, node, name);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/** Whether `ancestor` holds `id` in one of its slots, at any depth. */
export function holds(ancestor: NodeDoc, id: string): boolean {
  return childListsOf(ancestor).some(([, children]) => locate(children, id) !== undefined);
}

/** The pages that show `location`'s elements: the Header or Footer, or a shared section's copies. */
export function pagesShowing(site: SiteDoc, location: Location): number {
  const pages = site.pageOrder.flatMap((id) => {
    const page = site.pages[id];
    return page === undefined ? [] : [page];
  });
  switch (location.kind) {
    case "page":
      return 1;
    case "layout":
      return pages.filter((page) =>
        location.part === "header" ? !page.settings.hideHeader : !page.settings.hideFooter,
      ).length;
    case "shared":
      return pages.filter((page) => hasCopy(page.doc.content, location.sharedSectionId)).length;
  }
}

/** Whether `nodes` hold a linked copy of the shared section `id`. */
function hasCopy(nodes: readonly NodeDoc[], id: string): boolean {
  return nodes.some(
    (node) =>
      (isSharedCopy(node) && node.props.sharedSectionId === id) ||
      childListsOf(node).some(([, children]) => hasCopy(children, id)),
  );
}
