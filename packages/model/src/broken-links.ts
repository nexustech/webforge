import { collectionById, collectionOf } from "./collections.js";
import { isNodeDoc, type NodeDoc } from "./documents.js";
import type { CollectionId, MediaId, PageId } from "./ids.js";
import { linkValueSchema } from "./link.js";
import { richTextFileLinks, richTextListLinks, richTextPageLinks } from "./rich-text-links.js";
import { copiedNodeId, expandSharedCopies, isSharedCopy } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import { type ElementPlace, eachElement } from "./site-elements.js";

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
} & (
  | {
      /** The page it points at. */
      readonly pageId: PageId;
      /** The section it points at, when that is what is missing. */
      readonly anchor?: string;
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
 * elements inside it: link values, and links in rich text's HTML. With where each is, from `at`,
 * the field: `buttonLink`, `items.2.link`, or, in rich text, `text#0` for its first link to a page.
 */
function walkLinks(
  value: unknown,
  at: string,
  visit: (link: SiteTarget, at: string) => void,
): void {
  if (typeof value === "string") {
    // Most strings are plain text or ids: only one with a link in it is worth the patterns.
    if (!value.includes("href=")) return;
    for (const [index, link] of richTextPageLinks(value).entries()) {
      visit({ kind: "page", ...link }, `${at}#${index}`);
    }
    for (const { mediaId } of richTextFileLinks(value)) visit({ kind: "file", mediaId }, at);
    for (const { collectionId } of richTextListLinks(value)) {
      visit({ kind: "list", collectionId }, at);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) walkLinks(item, `${at}.${index}`, visit);
    return;
  }
  if (typeof value !== "object" || value === null || isNodeDoc(value)) {
    return;
  }
  // Every link value has a kind; anything else (a padding, a list item) is only looked inside.
  const link = "kind" in value ? linkValueSchema.safeParse(value) : undefined;
  if (link?.success === true) {
    if (link.data.kind === "page") visit(link.data, at);
    if (link.data.kind === "file") visit({ kind: "file", mediaId: link.data.mediaId }, at);
    if (link.data.kind === "list") {
      visit({ kind: "list", collectionId: link.data.collectionId }, at);
    }
    return;
  }
  for (const [name, item] of Object.entries(value)) walkLinks(item, `${at}.${name}`, visit);
}

/**
 * Calls `visit` for every link in `site` to one of its pages (or a section of one) or documents,
 * with where it is: the navigation menu's items (dropdowns included), then each element's links,
 * in {@link eachElement}'s order. An element's links are its own, not those of the elements in its
 * slots, which are visited as themselves. `at` is the link's place in its element: its field, or a
 * place in it. `skipHidden` leaves out elements hidden in Layers.
 */
export function eachLink(
  site: SiteDoc,
  visit: (on: BrokenLink["on"], nodeId: string, link: SiteTarget, at: string) => void,
  { skipHidden = false }: { readonly skipHidden?: boolean } = {},
): void {
  // The navigation menu's page and section items (F-ED-17), dropdowns included.
  for (const item of site.menu.items.flatMap((entry) =>
    entry.kind === "group" ? [entry, ...entry.children] : [entry],
  )) {
    if (item.kind === "page") {
      visit("menu", item.id, { kind: "page", pageId: item.pageId }, "link");
    } else if (item.kind !== "group") {
      walkLinks(item.link, "link", (link, at) => visit("menu", item.id, link, at));
    }
  }
  eachElement(
    site,
    (node, on) => {
      for (const [name, value] of Object.entries(node.props)) {
        if (name === "advanced") continue;
        walkLinks(value, name, (link, at) => visit(on, node.props.id, link, at));
      }
    },
    { skipHidden },
  );
}

/** An element, by its id, and where it's kept. */
export type KeptElement = { readonly on: ElementPlace; readonly nodeId: string };

/** Anchors: those in no element that is off the website, and each other with the outermost that is. */
type Anchors = { readonly shown: Set<string>; readonly off: Map<string, KeptElement> };

/** Whether an element, with everything in it, is off the website. */
type IsOff = (node: NodeDoc) => boolean;

const isHidden: IsOff = (node) => node.props.hidden === true;

/**
 * Adds to `found` the anchors of `nodes` and everything in them (as `anchorsIn` finds them). One off
 * the website goes with the outermost element that `isOff`, as `placeOf` says it's kept. Only what
 * holds an anchor is asked, as few elements have one: `holders`, one array kept as the walk goes.
 */
function addAnchors(
  nodes: readonly unknown[],
  isOff: IsOff,
  placeOf: (nodeId: string) => KeptElement,
  found: Anchors,
  holders: object[] = [],
): void {
  for (const node of nodes) {
    if (typeof node !== "object" || node === null) continue;
    const props = (node as { props?: Record<string, unknown> }).props ?? {};
    const anchor = (props.advanced as { anchorId?: unknown } | undefined)?.anchorId;
    holders.push(node);
    if (typeof anchor === "string" && anchor !== "") {
      const off = holders.filter(isNodeDoc).find(isOff);
      if (off === undefined) found.shown.add(anchor);
      else if (!found.off.has(anchor)) found.off.set(anchor, placeOf(off.props.id));
    }
    for (const value of Object.values(props)) {
      if (Array.isArray(value)) addAnchors(value, isOff, placeOf, found, holders);
    }
    holders.pop();
  }
}

/**
 * What an anchor on a page of `site` is: `"shown"`; the outermost element that `isOff` holding it;
 * or `undefined` when nothing on the page has it. The Header's and Footer's count as on every page,
 * a collection's design's on each of its items (#936), and copies of shared sections with the
 * anchors they have there. On an element that's shown and one that's off, it's shown. Each page is
 * read once.
 */
export function anchorFinder(
  site: SiteDoc,
  isOff: IsOff = isHidden,
): (pageId: PageId, anchor: string) => "shown" | KeptElement | undefined {
  const empty = (): Anchors => ({ shown: new Set(), off: new Map() });
  const add = (nodes: readonly NodeDoc[], on: ElementPlace, found: Anchors) =>
    addAnchors(nodes, isOff, (nodeId) => ({ on, nodeId }), found);
  const everywhere = empty();
  add(site.layout.header, "header", everywhere);
  add(site.layout.footer, "footer", everywhere);
  const byPage = new Map<PageId, Anchors>();
  const read = (pageId: PageId): Anchors => {
    const found = empty();
    const page = site.pages[pageId];
    for (const node of page?.doc.content ?? []) {
      if (!isSharedCopy(node)) {
        add([node], pageId, found);
        continue;
      }
      const { id, sharedSectionId } = node.props;
      // In a copy, ids start with the copy's: the shared section keeps the element by the rest. A
      // copy set to Don't publish is the page's. Only that is asked of a copy itself, whose type is
      // in no list of components.
      const prefix = copiedNodeId(id, "");
      const placeOf = (nodeId: string): KeptElement =>
        isHidden(node) && isOff(node)
          ? { on: pageId, nodeId: id }
          : { on: sharedSectionId, nodeId: nodeId.slice(prefix.length) };
      addAnchors(expandSharedCopies([node], site.sharedSections), isOff, placeOf, found);
    }
    const design = page === undefined ? undefined : collectionOf(site, page);
    if (design !== undefined) {
      add([...design.design.before, ...design.design.after], design.id, found);
    }
    byPage.set(pageId, found);
    return found;
  };
  return (pageId, anchor) => {
    const page = byPage.get(pageId) ?? read(pageId);
    if (page.shown.has(anchor) || everywhere.shown.has(anchor)) return "shown";
    return page.off.get(anchor) ?? everywhere.off.get(anchor);
  };
}

/**
 * The links to pages, sections of pages or documents that don't exist any more (F-ED-18, 1.28):
 * the page was deleted, or the section with that anchor was, or the document was deleted from
 * Media. Site Check lists them (3.6), leaving out those in hidden elements (`skipHidden`), which
 * aren't exported. A section set to Don't publish is still there: links to it are
 * {@link findUnpublishedLinks}'.
 */
export function findBrokenLinks(
  site: SiteDoc,
  options: { readonly skipHidden?: boolean } = {},
): BrokenLink[] {
  const anchorAt = anchorFinder(site);
  const broken: BrokenLink[] = [];
  eachLink(
    site,
    (on, id, link) => {
      if (link.kind === "file") {
        const item = Object.hasOwn(site.media, link.mediaId) ? site.media[link.mediaId] : undefined;
        if (item?.kind !== "file") broken.push({ on, nodeId: id, mediaId: link.mediaId });
      } else if (link.kind === "list") {
        // A Blog's own page (#940): there while the site has the Blog.
        if (collectionById(site, link.collectionId) === undefined) {
          broken.push({ on, nodeId: id, collectionId: link.collectionId });
        }
      } else if (site.pages[link.pageId] === undefined) {
        broken.push({ on, nodeId: id, pageId: link.pageId });
      } else if (link.anchor !== undefined && anchorAt(link.pageId, link.anchor) === undefined) {
        broken.push({ on, nodeId: id, pageId: link.pageId, anchor: link.anchor });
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
  /** The link's place in it: its field, or a place in that, as an element may have two alike. */
  readonly at: string;
  readonly pageId: PageId;
  readonly anchor: string;
  /** The element to publish again: the outermost set to Don't publish that holds the anchor. */
  readonly hidden: KeptElement;
};

/**
 * The links in `site` to a section set to Don't publish, or to something in one (#2872): the page
 * is there, but not the place on it. Not one from an element or a menu item that is itself hidden,
 * nor to an anchor something shown on the page has too.
 */
export function findUnpublishedLinks(site: SiteDoc): UnpublishedLink[] {
  const anchorAt = anchorFinder(site);
  const hiddenItems = new Set<string>(
    site.menu.items.flatMap((item) => [
      ...(item.hidden ? [item.id] : []),
      ...(item.kind === "group"
        ? item.children.filter((child) => item.hidden || child.hidden).map(({ id }) => id)
        : []),
    ]),
  );
  const found: UnpublishedLink[] = [];
  eachLink(
    site,
    (on, nodeId, link, at) => {
      if (link.kind !== "page" || link.anchor === undefined) return;
      if (site.pages[link.pageId] === undefined) return;
      if (on === "menu" && hiddenItems.has(nodeId)) return;
      const { pageId, anchor } = link;
      const target = anchorAt(pageId, anchor);
      if (target === undefined || target === "shown") return;
      found.push({ on, nodeId, at, pageId, anchor, hidden: target });
    },
    { skipHidden: true },
  );
  return found;
}
