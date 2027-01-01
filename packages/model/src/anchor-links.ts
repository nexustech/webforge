import {
  anchorFinder,
  anchorsHeld,
  type HeldAnchor,
  type KeptElement,
  pageAnchorsHeld,
} from "./broken-links.js";
import { isNodeDoc, type NodeDoc } from "./documents.js";
import type { PageId } from "./ids.js";
import { anchorIdSchema, linkValueSchema } from "./link.js";
import type { MenuItem } from "./menu.js";
import { type MovePageLink, mapRichTextPageLinks } from "./rich-text-links.js";
import { copiedAnchor, isSharedCopy } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import {
  type ElementPlace,
  eachElement,
  elementAt,
  elementsAt,
  mapSiteElements,
  nodeInDraft,
} from "./site-elements.js";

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

const anchorOf = (node: NodeDoc): string | undefined => node.props.advanced?.anchorId || undefined;

/** A page that shows an element, and how it shows an anchor there: once, or once for each copy. */
type ShowingPage = {
  readonly pageId: PageId;
  readonly shown: readonly ((anchor: string) => string)[];
};

/**
 * The pages that show what's kept `on`, each with how it shows an anchor there: as it's stored, or
 * in linked copies as each of them gives it.
 */
const pagesWith = (site: SiteDoc, on: ElementPlace): ShowingPage[] =>
  site.pageOrder.flatMap((pageId) => {
    const page = site.pages[pageId];
    if (page === undefined) return [];
    if (on === "header" || on === "footer" || on === pageId || on === page.collection) {
      return [{ pageId, shown: [(anchor: string) => anchor] }];
    }
    const shown = page.doc.content
      .filter(isSharedCopy)
      .filter((copy) => copy.props.sharedSectionId === on)
      .map(
        ({ props }) =>
          (anchor: string) =>
            copiedAnchor(anchor, props.anchorSuffix),
      );
    return shown.length === 0 ? [] : [{ pageId, shown }];
  });

/** What has an anchor already: where it's kept, and a page that shows both, if one does. */
export type AnchorClash = { readonly on: ElementPlace; readonly pageId?: PageId };

/**
 * What says, for an anchor, what else has it where `element` would show it (F-ED-11), if anything
 * does: in its own shared section or design, or on any page that shows the element. The Header and
 * Footer count as on every page, one that hides them too. The one answer to whether an anchor is
 * free: for the Edit panel's field, the anchor the link dialog gives and {@link changeAnchor}. Page
 * `first` is looked at before the others. Each page is read once, however many anchors are asked
 * about.
 */
export function anchorClashes(
  site: SiteDoc,
  element: KeptElement,
  first?: PageId,
): (anchor: string) => AnchorClash | undefined {
  const others = (anchors: readonly HeldAnchor[]) =>
    anchors.filter(({ on, nodeId }) => on !== element.on || nodeId !== element.nodeId);
  const pages = pagesWith(site, element.on);
  const inOrder = [
    ...pages.filter(({ pageId }) => pageId === first),
    ...pages.filter(({ pageId }) => pageId !== first),
  ];
  const everywhere = others([
    ...anchorsHeld(site.layout.header, "header"),
    ...anchorsHeld(site.layout.footer, "footer"),
  ]);
  const read = new Map<PageId, readonly HeldAnchor[]>();
  const onPage = (pageId: PageId) => {
    const found = read.get(pageId) ?? others(pageAnchorsHeld(site, pageId));
    read.set(pageId, found);
    return found;
  };
  return (anchor) => {
    for (const { pageId, shown } of inOrder) {
      const mine = new Set(shown.map((as) => as(anchor)));
      // Two copies that shorten a long anchor to the same one.
      if (mine.size < shown.length) return { on: element.on, pageId };
      const has = (each: HeldAnchor) => mine.has(each.anchor);
      const clash = everywhere.find(has) ?? onPage(pageId).find(has);
      if (clash !== undefined) return { on: clash.on, pageId };
    }
    if (pages.length > 0) return undefined;
    // A shared section on no page, or the design of a Blog with no posts.
    const beside = others(anchorsHeld(elementsAt(site, element.on), element.on));
    return beside.some((each) => each.anchor === anchor) ? { on: element.on } : undefined;
  };
}

/** What else has `anchor` where `element` would show it, if anything does ({@link anchorClashes}). */
export const anchorTaken = (
  site: SiteDoc,
  element: KeptElement,
  anchor: string,
  first?: PageId,
): AnchorClash | undefined => anchorClashes(site, element, first)(anchor);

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

/** Where the links to `from`, the anchor `node` has, go once it's `next`: what moves each, or leaves it. */
function movedWith(
  site: SiteDoc,
  on: ElementPlace,
  node: NodeDoc,
  from: string,
  next: string,
): MovePageLink {
  const moves = new Map(
    pagesWith(site, on).map(({ pageId, shown }) => [
      pageId,
      new Map(shown.map((as) => [as(from), as(next)])),
    ]),
  );
  // Without its own, as a copy of it may be given the one that another copy had.
  const anchorElsewhere = anchorFinder(withAnchor(site, node, ""));
  return ({ pageId, anchor }) => {
    if (anchor === undefined) return undefined;
    const to = moves.get(pageId)?.get(anchor);
    // Something else shown there has the old anchor too: the link still works.
    if (to === undefined || to === anchor || anchorElsewhere(pageId, anchor) === "shown") {
      return undefined;
    }
    return { pageId, anchor: to };
  };
}

/**
 * Gives `element` the anchor `next` in `draft`, an Immer draft of `site`, and points every link to
 * its old one at it (#3225), wherever they are: a page's links hold its id, so they survive a
 * rename, while a section's hold the anchor itself. So nothing may give an element that has an
 * anchor another one any other way. A link to an old anchor that something else shown on the page
 * has stays as it is. Changes nothing, and returns false, for an element that isn't there, or an
 * anchor that isn't valid or is taken ({@link anchorTaken}).
 *
 * It writes the fields holding such a link and no others, so the step stays as small as the change
 * (ADR 0007); and it leaves a text's example marks, as none of its words change.
 */
export function changeAnchor(
  draft: SiteDoc,
  site: SiteDoc,
  element: KeptElement,
  next: string,
): boolean {
  const node = elementAt(site, element.on, element.nodeId);
  const target = nodeInDraft(draft, site, element.on, element.nodeId);
  if (node === undefined || target === undefined) return false;
  if (!anchorIdSchema.safeParse(next).success) return false;
  if (anchorTaken(site, element, next) !== undefined) return false;
  target.props.advanced = { ...node.props.advanced, anchorId: next };
  const from = anchorOf(node);
  // It has none, so no link goes to it: those to one it had were left behind as it was cleared.
  if (from === undefined) return true;
  const move = movedWith(site, element.on, node, from, next);
  eachElement(site, ({ props }, on) => {
    for (const [field, held] of Object.entries(props)) {
      if (field === "advanced") continue;
      const moved = mapPageLinks(held, move);
      const into = moved === held ? undefined : nodeInDraft(draft, site, on, props.id);
      if (into !== undefined) into.props[field] = moved;
    }
  });
  for (const [index, item] of site.menu.items.entries()) {
    const moved = mapMenuItemLinks(item, move);
    if (moved !== item) draft.menu.items[index] = moved;
  }
  return true;
}
