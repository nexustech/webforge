import { collectionById, collectionOf } from "./collections.js";
import { isNodeDoc, type NodeDoc } from "./documents.js";
import type { CollectionId, MediaId, PageId } from "./ids.js";
import { isRecord } from "./is-record.js";
import { linkValueSchema } from "./link.js";
import { type ItemPlace, itemIds } from "./list-items.js";
import { richTextFileLinks, richTextListLinks, richTextPageLinks } from "./rich-text-links.js";
import { expandSharedCopies, isSharedCopy, nodeIdInShared } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import {
  type ElementPlace,
  eachElement,
  elementsAt,
  type NotDrawn,
  walk,
} from "./site-elements.js";

/**
 * Where a broken link is: the page it is on (or the Header, Footer or menu), and its element; and
 * what it points at that is gone, a page (or a section of one) or a document in Media (1.28).
 */
export type BrokenLink = {
  /**
   * The page the link is on; `"header"` or `"footer"` for the shared layout, `"menu"`, or a shared
   * section's id (F-ED-23): a link there is on every page with a copy of it.
   */
  readonly on: ElementPlace | "menu";
  /** The element holding the link, or the menu item. */
  readonly nodeId: string;
  /** The list's item it's in, for one in an item (#2942). */
  readonly item?: LinkItem;
} & (
  | {
      /** The page it points at. */
      readonly pageId: PageId;
      /** The section it points at, when that is what is missing. */
      readonly anchor?: string;
    }
  | {
      readonly pageId: PageId;
      readonly anchor: string;
      /** The element holding the section it points at, which is there but a build leaves out (#2791). */
      readonly leftOut: KeptElement;
      /** Which of its element's links it is, as {@link eachLink} tells them apart. */
      readonly at: string;
    }
  | {
      /** The document it points at, deleted from Media. */
      readonly mediaId: MediaId;
    }
  | {
      /** The collection whose list it points at (#940), a Blog the site no longer has. */
      readonly collectionId: CollectionId;
    }
);

/** The item of an element's list a link is in (#2942), so twelve cards' links are told apart. */
export type LinkItem = ItemPlace & {
  /** Which of the links in the item's field this is, from 0. */
  readonly nth: number;
};

/**
 * What a link points at in the site: a page (and section), a document in Media, or a collection's
 * list (#940), a Blog's own page.
 */
export type SiteTarget =
  | { readonly kind: "page"; readonly pageId: PageId; readonly anchor?: string | undefined }
  | { readonly kind: "file"; readonly mediaId: MediaId }
  | { readonly kind: "list"; readonly collectionId: CollectionId };

/**
 * Calls `visit` for every link to a page or a document in `value`, a field's value, but not in
 * elements inside it: link values, and links in rich text's HTML.
 */
function walkLinks(value: unknown, visit: (link: SiteTarget) => void): void {
  if (typeof value === "string") {
    // Most strings are plain text or ids: only one with a link in it is worth the patterns.
    if (!value.includes("href=")) return;
    for (const link of richTextPageLinks(value)) visit({ kind: "page", ...link });
    for (const { mediaId } of richTextFileLinks(value)) visit({ kind: "file", mediaId });
    for (const { collectionId } of richTextListLinks(value)) visit({ kind: "list", collectionId });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walkLinks(item, visit);
    return;
  }
  if (typeof value !== "object" || value === null || isNodeDoc(value)) {
    return;
  }
  // Every link value has a kind; anything else (a padding, a list item) is only looked inside.
  const link = "kind" in value ? linkValueSchema.safeParse(value) : undefined;
  if (link?.success === true) {
    if (link.data.kind === "page") visit(link.data);
    if (link.data.kind === "file") visit({ kind: "file", mediaId: link.data.mediaId });
    if (link.data.kind === "list") {
      visit({ kind: "list", collectionId: link.data.collectionId });
    }
    return;
  }
  for (const item of Object.values(value)) walkLinks(item, visit);
}

/** Whether `value` is a list's item: a link value has no id, so one with an id needs no more asked. */
const isItem = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) &&
  !isNodeDoc(value) &&
  (typeof value.id === "string" || !linkValueSchema.safeParse(value).success);

/** {@link walkLinks} in the value of an element's field `list`, saying which item each link is in. */
function walkFieldLinks(
  list: string,
  value: unknown,
  visit: (link: SiteTarget, item?: LinkItem) => void,
): void {
  if (!Array.isArray(value)) {
    walkLinks(value, visit);
    return;
  }
  const idOf = itemIds();
  for (const [index, each] of value.entries()) {
    if (!isItem(each)) {
      walkLinks(each, visit);
      continue;
    }
    const id = idOf(each);
    for (const [field, held] of Object.entries(each)) {
      let nth = 0;
      walkLinks(held, (link) => visit(link, { list, index, id, field, nth: nth++ }));
    }
  }
}

/**
 * Calls `visit` for each link of `node`'s own, kept `on` and held by `ancestors`, not those of the
 * elements in its slots, but for the fields `notDrawn` says. `at` tells them apart: the field, and
 * which of the links in it, from 0 (`text#1`); one in a list's item says which `item` too.
 */
export function linksOf(
  { node, on, ancestors }: ElementThere,
  visit: (link: SiteTarget, at: string, item?: LinkItem) => void,
  notDrawn?: NotDrawn,
): void {
  for (const [name, value] of Object.entries(node.props)) {
    if (name === "advanced") continue;
    let nth = 0;
    let off: boolean | undefined;
    walkFieldLinks(name, value, (link, item) => {
      off ??= notDrawn?.(node, ancestors, name, on) ?? false;
      if (!off) visit(link, `${name}#${nth++}`, item);
    });
  }
}

/** An element, where it's kept, and the elements holding it, outermost first. */
type ElementThere = {
  readonly node: NodeDoc;
  readonly on: ElementPlace;
  readonly ancestors: readonly NodeDoc[];
};

/**
 * Calls `visit` for each link of `site`'s menu (F-ED-17), dropdowns included, with its item's id.
 * `skipHidden` leaves out the items hidden in the menu, with those in a hidden dropdown.
 */
export function menuLinks(
  site: SiteDoc,
  visit: (itemId: string, link: SiteTarget) => void,
  { skipHidden = false }: { readonly skipHidden?: boolean } = {},
): void {
  const kept = (item: { readonly hidden: boolean }) => !(skipHidden && item.hidden);
  const items = site.menu.items
    .filter(kept)
    .flatMap((entry) =>
      entry.kind === "group" ? [entry, ...entry.children.filter(kept)] : [entry],
    );
  for (const item of items) {
    if (item.kind === "page") visit(item.id, { kind: "page", pageId: item.pageId });
    else if (item.kind !== "group") walkLinks(item.link, (link) => visit(item.id, link));
  }
}

/** What {@link eachLink} leaves out. */
type LinkOptions = { readonly skipHidden?: boolean; readonly notDrawn?: NotDrawn };

/**
 * Calls `visit` for every link in `site` to one of its pages (or a section of one) or documents,
 * with where it is: the navigation menu's items (dropdowns included), then each element's links,
 * in {@link eachElement}'s order, each with its own ({@link linksOf}). `skipHidden`
 * leaves out elements hidden in Layers and menu items hidden in the menu, with those in a hidden
 * dropdown, and `notDrawn` the fields it says: none are exported.
 */
export function eachLink(
  site: SiteDoc,
  visit: (
    on: BrokenLink["on"],
    nodeId: string,
    link: SiteTarget,
    at: string,
    item?: LinkItem,
  ) => void,
  { skipHidden = false, notDrawn }: LinkOptions = {},
): void {
  menuLinks(site, (itemId, link) => visit("menu", itemId, link, "link#0"), { skipHidden });
  eachElement(
    site,
    (node, on, ancestors) =>
      linksOf(
        { node, on, ancestors },
        (link, at, item) => visit(on, node.props.id, link, at, item),
        notDrawn,
      ),
    { skipHidden },
  );
}

/** An element, by its id where it's kept: in its shared section for one a linked copy shows. */
export type KeptElement = { readonly on: ElementPlace; readonly nodeId: string };

/** An element off the website: set to Don't publish (`hidden`), or left out of it by a build. */
type OffElement = KeptElement & { readonly hidden: boolean };

/** Anchors: those in no element that is off the website, and each other with the one that is. */
type Anchors = { readonly shown: Set<string>; readonly off: Map<string, OffElement> };

/** What an anchor on a page is: see {@link anchorFinder}. */
export type AnchorFinder = (pageId: PageId, anchor: string) => "shown" | OffElement | undefined;

/** Whether a build leaves an element out, with everything in it. */
type IsLeftOut = (node: NodeDoc) => boolean;

const isHidden = (node: NodeDoc): boolean => node.props.hidden === true;

/** Of two elements off the website with one anchor, one set to Don't publish: it can be brought back. */
const offFirst = (one?: OffElement, other?: OffElement): OffElement | undefined =>
  one?.hidden === false && other?.hidden === true ? other : (one ?? other);

/** An anchor as a page shows it, and the element that has it, set to Don't publish or not. */
export type HeldAnchor = KeptElement & {
  readonly anchor: string;
  /** The element, last, after those holding it, outermost first; a linked copy's as it shows them. */
  readonly holders: readonly NodeDoc[];
  /** Where one of `holders` is kept. */
  readonly placeOf: (holder: NodeDoc) => KeptElement;
};

/** The anchors of `nodes`, kept `on`, and of everything in them; in a linked copy, as `copy` has them. */
export function anchorsHeld(
  nodes: readonly NodeDoc[],
  on: ElementPlace,
  copy?: { readonly pageId: PageId; readonly id: string; readonly hidden: boolean },
): HeldAnchor[] {
  const found: HeldAnchor[] = [];
  const idOf = (node: NodeDoc) =>
    copy === undefined ? node.props.id : nodeIdInShared(copy.id, node.props.id);
  // A copy set to Don't publish is the page's own; anything else off is the shared section's.
  const placeOf = (holder: NodeDoc): KeptElement =>
    copy?.hidden === true ? { on: copy.pageId, nodeId: copy.id } : { on, nodeId: idOf(holder) };
  walk(
    nodes,
    on,
    (node, _on, ancestors) => {
      const anchor = node.props.advanced?.anchorId;
      if (anchor === undefined || anchor === "") return;
      found.push({ on, nodeId: idOf(node), anchor, holders: [...ancestors, node], placeOf });
    },
    false,
  );
  return found;
}

/**
 * The anchors page `pageId` of `site` has besides the Header's and Footer's: its elements', those of
 * linked copies as they have them there, and its collection's design's (#936). The one list of them,
 * for where a link goes and for whether an anchor is free.
 */
export function pageAnchorsHeld(site: SiteDoc, pageId: PageId): HeldAnchor[] {
  const page = site.pages[pageId];
  if (page === undefined) return [];
  const own = page.doc.content.flatMap((node) => {
    if (!isSharedCopy(node)) return anchorsHeld([node], pageId);
    const { id, sharedSectionId, hidden } = node.props;
    const shown = expandSharedCopies([node], site.sharedSections);
    return anchorsHeld(shown, sharedSectionId, { pageId, id, hidden: hidden === true });
  });
  const collection = collectionOf(site, page);
  return collection === undefined
    ? own
    : [...own, ...anchorsHeld(elementsAt(site, collection.id), collection.id)];
}

/**
 * Adds `held` to `found`. One off the website goes with the outermost element holding it set to
 * Don't publish, or, with none, the outermost that `isLeftOut`.
 */
function addAnchors(held: readonly HeldAnchor[], isLeftOut: IsLeftOut, found: Anchors): void {
  for (const { anchor, holders, placeOf } of held) {
    const off = holders.find(isHidden) ?? holders.find(isLeftOut);
    if (off === undefined) {
      found.shown.add(anchor);
      continue;
    }
    const element = { ...placeOf(off), hidden: isHidden(off) };
    found.off.set(anchor, offFirst(found.off.get(anchor), element) ?? element);
  }
}

/**
 * What an anchor on a page of `site` is: `"shown"`; the element holding it that is off the
 * website, set to Don't publish or one that `isLeftOut` (none, unless given); or `undefined` when
 * nothing on the page has it. The Header's and Footer's count as on every page,
 * a collection's design's on each of its items (#936), and copies of shared sections with the
 * anchors they have there. On an element that's shown and one that's off, it's shown. Each page is
 * read once.
 */
export function anchorFinder(site: SiteDoc, isLeftOut: IsLeftOut = () => false): AnchorFinder {
  const empty = (): Anchors => ({ shown: new Set(), off: new Map() });
  const everywhere = empty();
  addAnchors(anchorsHeld(site.layout.header, "header"), isLeftOut, everywhere);
  addAnchors(anchorsHeld(site.layout.footer, "footer"), isLeftOut, everywhere);
  const byPage = new Map<PageId, Anchors>();
  const read = (pageId: PageId): Anchors => {
    const found = empty();
    addAnchors(pageAnchorsHeld(site, pageId), isLeftOut, found);
    byPage.set(pageId, found);
    return found;
  };
  return (pageId, anchor) => {
    const page = byPage.get(pageId) ?? read(pageId);
    if (page.shown.has(anchor) || everywhere.shown.has(anchor)) return "shown";
    return offFirst(page.off.get(anchor), everywhere.off.get(anchor));
  };
}

/**
 * What `link` in `site` goes to: something that's there, nothing (`"gone"`), or an element off the
 * website, as `anchorAt` finds it. The one rule for it, which the lists of links below share, and
 * whatever asks about a few links only (#2873).
 */
export function linkEnd(
  site: Pick<SiteDoc, "pages" | "media" | "collections">,
  link: SiteTarget,
  anchorAt: AnchorFinder,
): "there" | "gone" | OffElement {
  if (link.kind === "file") {
    const file = Object.hasOwn(site.media, link.mediaId) ? site.media[link.mediaId] : undefined;
    return file?.kind === "file" ? "there" : "gone";
  }
  // A Blog's own page (#940): there while the site has the Blog.
  if (link.kind === "list") {
    return collectionById(site, link.collectionId) === undefined ? "gone" : "there";
  }
  if (site.pages[link.pageId] === undefined) return "gone";
  if (link.anchor === undefined) return "there";
  const target = anchorAt(link.pageId, link.anchor);
  return target === "shown" ? "there" : (target ?? "gone");
}

/**
 * The links to pages, sections of pages or documents that don't exist any more (F-ED-18, 1.28):
 * the page was deleted, or the section with that anchor was, or the document was deleted from
 * Media. Site Check lists them (3.6), leaving out those in hidden elements and menu items
 * (`skipHidden`) and in fields not drawn (`notDrawn`), which aren't exported. A section set to Don't publish is still there: links to it are
 * {@link findUnpublishedLinks}'. One to an element a build leaves out, which `anchorAt` knows, is
 * listed with that element (`leftOut`).
 */
export function findBrokenLinks(
  site: SiteDoc,
  options: LinkOptions = {},
  anchorAt: AnchorFinder = anchorFinder(site),
): BrokenLink[] {
  const broken: BrokenLink[] = [];
  eachLink(
    site,
    (on, nodeId, link, at, item) => {
      const end = linkEnd(site, link, anchorAt);
      if (end === "there" || (end !== "gone" && end.hidden)) return;
      const from = { on, nodeId, ...(item === undefined ? {} : { item }) };
      if (link.kind === "file") broken.push({ ...from, mediaId: link.mediaId });
      else if (link.kind === "list") broken.push({ ...from, collectionId: link.collectionId });
      else if (site.pages[link.pageId] === undefined) broken.push({ ...from, pageId: link.pageId });
      else if (link.anchor !== undefined) {
        const { pageId, anchor } = link;
        if (end === "gone") broken.push({ ...from, pageId, anchor });
        else {
          const leftOut = { on: end.on, nodeId: end.nodeId };
          broken.push({ ...from, pageId, anchor, leftOut, at });
        }
      }
    },
    options,
  );
  return broken;
}

/** A link visitors get to a section they don't: one set to Don't publish (#2872). */
export type UnpublishedLink = {
  /** Where the link is, as a {@link BrokenLink}'s. */
  readonly on: BrokenLink["on"];
  /** The element holding the link, or the menu item. */
  readonly nodeId: string;
  /** Which of its links it is, as {@link eachLink} tells them apart: an element may have two alike. */
  readonly at: string;
  /** The list's item it's in, for one in an item (#2942). */
  readonly item?: LinkItem;
  readonly pageId: PageId;
  readonly anchor: string;
  /** The element to publish again: the outermost set to Don't publish that holds the anchor. */
  readonly hidden: KeptElement;
};

/**
 * The links in `site` to a section set to Don't publish, or to something in one (#2872): the page
 * is there, but not the place on it. Not one from an element or a menu item that is itself hidden,
 * nor to an anchor something shown on the page has too. `anchorAt` says what a link goes to, from
 * the whole site when `site` is that with something taken out (`siteWithout`): a linked copy set to
 * Don't publish still says why something taken out of its shared section isn't there.
 */
export function findUnpublishedLinks(
  site: SiteDoc,
  anchorAt: AnchorFinder = anchorFinder(site),
  { notDrawn }: Pick<LinkOptions, "notDrawn"> = {},
): UnpublishedLink[] {
  const found: UnpublishedLink[] = [];
  eachLink(
    site,
    (on, nodeId, link, at, item) => {
      if (link.kind !== "page" || link.anchor === undefined) return;
      const { pageId, anchor } = link;
      const end = linkEnd(site, link, anchorAt);
      if (end === "there" || end === "gone" || !end.hidden) return;
      const hidden = { on: end.on, nodeId: end.nodeId };
      const within = item === undefined ? {} : { item };
      found.push({ on, nodeId, at, ...within, pageId, anchor, hidden });
    },
    { skipHidden: true, ...(notDrawn === undefined ? {} : { notDrawn }) },
  );
  return found;
}
