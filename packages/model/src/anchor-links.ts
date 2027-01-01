import { anchorFinder, eachLink, type SiteTarget } from "./broken-links.js";
import { isNodeDoc, type NodeDoc } from "./documents.js";
import type { PageId } from "./ids.js";
import { anchorIdSchema, linkValueSchema } from "./link.js";
import type { MenuItem } from "./menu.js";
import { eachNode } from "./node-tree.js";
import { mapRichTextPageLinks } from "./rich-text-links.js";
import {
  copiedAnchor,
  expandSharedCopies,
  isSharedCopy,
  nodeIdInShared,
} from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import {
  type ElementPlace,
  elementAt,
  elementsAt,
  mapSiteElements,
  nodeInDraft,
} from "./site-elements.js";

/** What a link to a page, or a section of one, goes to. */
type PageTarget = Pick<Extract<SiteTarget, { kind: "page" }>, "pageId" | "anchor">;

/** Where a link should go instead; `undefined` leaves it as it is. */
export type MovePageLink = (link: PageTarget) => PageTarget | undefined;

/**
 * `value`, a field's value, with its links to pages going where `move` says: link values, a list's
 * items' too, and links in rich text's HTML, those {@link eachLink} finds. Not in elements inside
 * it. Only what changes is new: `value` itself when nothing does.
 */
export function mapPageLinks(value: unknown, move: MovePageLink): unknown {
  if (typeof value === "string") return mapRichTextPageLinks(value, move);
  if (Array.isArray(value)) {
    const next = value.map((item: unknown) => mapPageLinks(item, move));
    return next.every((item, index) => item === value[index]) ? value : next;
  }
  if (typeof value !== "object" || value === null || isNodeDoc(value)) return value;
  const link = "kind" in value ? linkValueSchema.safeParse(value) : undefined;
  if (link?.success === true) {
    const to = link.data.kind === "page" ? move(link.data) : undefined;
    return to === undefined ? value : { ...value, ...to };
  }
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    next[key] = mapPageLinks(item, move);
    if (next[key] !== item) changed = true;
  }
  return changed ? next : value;
}

/** Menu item `item` with its link, or those in its dropdown, going where `move` says; itself if none moves. */
export function mapMenuItemLinks<Item extends MenuItem>(item: Item, move: MovePageLink): Item {
  if (item.kind === "group") {
    const children = item.children.map((child) => mapMenuItemLinks(child, move));
    return children.every((child, index) => child === item.children[index])
      ? item
      : { ...item, children };
  }
  if (!("link" in item)) return item;
  const link = mapPageLinks(item.link, move);
  return link === item.link ? item : ({ ...item, link } as Item);
}

/** An element, by its id where it's kept: in its shared section for one a linked copy shows. */
export type KeptAt = { readonly on: ElementPlace; readonly nodeId: string };

/** An anchor an element has, as a page shows it. */
type ShownAnchor = KeptAt & { readonly anchor: string };

const anchorOf = (node: NodeDoc): string | undefined => node.props.advanced?.anchorId || undefined;

/** The anchors of `nodes`, kept `on`, and everything in them, as they're stored. */
const storedAnchors = (nodes: readonly NodeDoc[], on: ElementPlace): ShownAnchor[] =>
  Array.from(eachNode(nodes)).flatMap(({ node }) => {
    const anchor = anchorOf(node);
    return anchor === undefined ? [] : [{ on, nodeId: node.props.id, anchor }];
  });

/**
 * Every anchor on page `pageId`, of elements set to Don't publish too: its own, those of its copies
 * of shared sections as they show them, its collection's design's, and the Header's and Footer's,
 * which count as on every page, as for {@link anchorFinder}.
 */
function anchorsOnPage(site: SiteDoc, pageId: PageId): ShownAnchor[] {
  const page = site.pages[pageId];
  const own = (page?.doc.content ?? []).flatMap((node) => {
    if (!isSharedCopy(node)) return storedAnchors([node], pageId);
    const { id, sharedSectionId } = node.props;
    return storedAnchors(expandSharedCopies([node], site.sharedSections), sharedSectionId).map(
      (each) => ({ ...each, nodeId: nodeIdInShared(id, each.nodeId) }),
    );
  });
  const design = page?.collection;
  return [
    ...storedAnchors(site.layout.header, "header"),
    ...(design === undefined ? [] : storedAnchors(elementsAt(site, design), design)),
    ...own,
    ...storedAnchors(site.layout.footer, "footer"),
  ];
}

/**
 * The pages that show what's kept `on`, each with how it shows an anchor there: as it's stored, or
 * in a linked copy as that copy gives it. A page is given once for each copy on it.
 */
function pagesWith(
  site: SiteDoc,
  on: ElementPlace,
): { readonly pageId: PageId; readonly shown: (anchor: string) => string }[] {
  const asStored = (anchor: string) => anchor;
  return site.pageOrder.flatMap((pageId) => {
    const page = site.pages[pageId];
    if (page === undefined) return [];
    if (on === "header" || on === "footer" || on === pageId || on === page.collection) {
      return [{ pageId, shown: asStored }];
    }
    return page.doc.content
      .filter(isSharedCopy)
      .filter((copy) => copy.props.sharedSectionId === on)
      .map(({ props }) => ({
        pageId,
        shown: (anchor: string) => copiedAnchor(anchor, props.anchorSuffix),
      }));
  });
}

/** What has an anchor already: where it's kept, and a page that shows both, if one does. */
export type AnchorClash = { readonly on: ElementPlace; readonly pageId?: PageId };

/**
 * What else has `anchor` where `element` would show it (F-ED-11), if anything does: in its own
 * shared section or design, or on any page that shows the element, as the page shows both. The one
 * answer to whether an anchor is free: for the Edit panel's field, the anchor the link dialog gives
 * and {@link changeAnchor}. Page `first` is looked at before the others.
 */
export function anchorTaken(
  site: SiteDoc,
  element: KeptAt,
  anchor: string,
  first?: PageId,
): AnchorClash | undefined {
  const isOther = ({ on, nodeId }: KeptAt) => on !== element.on || nodeId !== element.nodeId;
  const pages = pagesWith(site, element.on);
  const inOrder = [
    ...pages.filter(({ pageId }) => pageId === first),
    ...pages.filter(({ pageId }) => pageId !== first),
  ];
  const mine = new Map<PageId, Set<string>>();
  const anchorsOf = new Map<PageId, readonly ShownAnchor[]>();
  for (const { pageId, shown } of inOrder) {
    const would = shown(anchor);
    // Two copies that shorten a long anchor to the same one.
    const own = mine.get(pageId) ?? new Set();
    if (own.has(would)) return { on: element.on, pageId };
    mine.set(pageId, own.add(would));
    const there = anchorsOf.get(pageId) ?? anchorsOnPage(site, pageId);
    anchorsOf.set(pageId, there);
    const clash = there.find((each) => each.anchor === would && isOther(each));
    if (clash !== undefined) return { on: clash.on, pageId };
  }
  // A shared section on no page, or the design of a Blog with no posts.
  const beside = storedAnchors(elementsAt(site, element.on), element.on);
  return beside.some((each) => each.anchor === anchor && isOther(each))
    ? { on: element.on }
    : undefined;
}

/** `site` with the anchor of `node`, one of its elements, as `anchor`. */
const withAnchor = (site: SiteDoc, node: NodeDoc, anchor: string): SiteDoc =>
  mapSiteElements(site, (each) =>
    each === node
      ? {
          ...each,
          props: { ...each.props, advanced: { ...each.props.advanced, anchorId: anchor } },
        }
      : each,
  );

/** Where the links to `node`'s anchor go once it's `next`: what moves each, or leaves it. */
function movedWith(site: SiteDoc, on: ElementPlace, node: NodeDoc, next: string): MovePageLink {
  const from = anchorOf(node);
  const moves = new Map<PageId, Map<string, string>>();
  if (from !== undefined) {
    for (const { pageId, shown } of pagesWith(site, on)) {
      const there = moves.get(pageId) ?? new Map<string, string>();
      moves.set(pageId, there.set(shown(from), shown(next)));
    }
  }
  const anchorAfter = anchorFinder(withAnchor(site, node, next));
  return ({ pageId, anchor }) => {
    if (anchor === undefined) return undefined;
    const to = moves.get(pageId)?.get(anchor);
    // Something else shown there has the old anchor too: the link still works.
    if (to === undefined || to === anchor || anchorAfter(pageId, anchor) === "shown") {
      return undefined;
    }
    return { pageId, anchor: to };
  };
}

/**
 * Gives `element` the anchor `next` in `draft`, an Immer draft of `site`, and points every link to
 * its old one at it (#3225), wherever they are: a page's links hold its id, so they survive a
 * rename, while a section's hold the anchor itself. So nothing may change an anchor another way. A
 * link to an old anchor that something else shown on the page has stays as it is. Changes nothing,
 * and returns false, for an element that isn't there, or an anchor that isn't valid or is taken
 * ({@link anchorTaken}).
 *
 * It writes the fields holding such a link and no others, so the step stays as small as the change
 * (ADR 0007); and it leaves a text's example marks, as none of its words change.
 */
export function changeAnchor(
  draft: SiteDoc,
  site: SiteDoc,
  element: KeptAt,
  next: string,
): boolean {
  const node = elementAt(site, element.on, element.nodeId);
  const target = nodeInDraft(draft, site, element.on, element.nodeId);
  if (node === undefined || target === undefined) return false;
  if (!anchorIdSchema.safeParse(next).success) return false;
  if (anchorTaken(site, element, next) !== undefined) return false;
  const move = movedWith(site, element.on, node, next);
  const fields = new Map<string, KeptAt & { readonly field: string }>();
  eachLink(site, (on, nodeId, link, at) => {
    if (on === "menu" || link.kind !== "page" || move(link) === undefined) return;
    const field = at.slice(0, at.lastIndexOf("#"));
    fields.set(JSON.stringify([on, nodeId, field]), { on, nodeId, field });
  });
  target.props.advanced = { ...node.props.advanced, anchorId: next };
  for (const { on, nodeId, field } of fields.values()) {
    const into = nodeInDraft(draft, site, on, nodeId);
    const held = elementAt(site, on, nodeId)?.props[field];
    if (into !== undefined) into.props[field] = mapPageLinks(held, move);
  }
  for (const [index, item] of site.menu.items.entries()) {
    const moved = mapMenuItemLinks(item, move);
    if (moved !== item) draft.menu.items[index] = moved;
  }
  return true;
}
