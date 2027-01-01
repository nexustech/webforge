import { type Collection, collectionOf, isCollectionIn } from "./collections.js";
import type { NodeDoc } from "./documents.js";
import type { CollectionId, PageId, SharedSectionId } from "./ids.js";
import { eachNode, findNode, isChildList, mapNodes, nodeAtPath, nodePath } from "./node-tree.js";
import { publishedSite } from "./published-site.js";
import { isKeyOf } from "./records.js";
import { expandSharedCopies, isSharedCopy, type SharedSection } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";

/**
 * Where an element is kept: on a page, in the Header or Footer, in a shared section (F-ED-23),
 * whose elements are on every page with a copy of it, or in a collection's design (6.10a, #936),
 * whose elements are on every one of its items, a Blog's posts.
 */
export type ElementPlace = PageId | "header" | "footer" | SharedSectionId | CollectionId;

/** The collection whose design `on` is (#936), if it is one of `site`'s. */
export const designAt = (site: Pick<SiteDoc, "collections">, on: string): Collection | undefined =>
  isCollectionIn(site.collections, on) ? site.collections[on] : undefined;

/**
 * The top-level elements kept `on` in `site`, or in an Immer draft of it: a page's content, the
 * Header's or Footer's, a shared section, or a collection's design, above then below each item's
 * content (#936). A design's is a list of its own, so change its elements, never the list itself.
 * None for a place the site doesn't have.
 */
export function elementsAt(site: SiteDoc, on: string): readonly NodeDoc[] {
  if (on === "header" || on === "footer") return site.layout[on];
  // Their own entries only, so a place such as `constructor` finds nothing.
  if (isKeyOf(site.pages, on)) return site.pages[on]?.doc.content ?? [];
  if (isKeyOf(site.sharedSections, on)) {
    const shared = site.sharedSections[on];
    return shared === undefined ? [] : [shared.section];
  }
  const design = designAt(site, on)?.design;
  return design === undefined ? [] : [...design.before, ...design.after];
}

/**
 * Element `nodeId` kept `on` in `site` ({@link elementsAt}), after those that hold it, from the top;
 * none if it isn't there.
 */
export function nodesDownTo(site: SiteDoc, on: ElementPlace, nodeId: string): readonly NodeDoc[] {
  for (const { node, ancestors } of eachNode(elementsAt(site, on))) {
    if (node.props.id === nodeId) return [...ancestors, node];
  }
  return [];
}

/**
 * The top-level elements page `pageId` draws between its Header and Footer, in order, each as it's
 * kept: its collection's design's round its own (#936), and a shared section for each copy of it.
 */
export function pageElements(site: SiteDoc, pageId: PageId): readonly NodeDoc[] {
  const page = site.pages[pageId];
  if (page === undefined) return [];
  const own = page.doc.content.flatMap((node) => {
    if (!isSharedCopy(node)) return [node];
    if (node.props.hidden === true) return [];
    const shared = site.sharedSections[node.props.sharedSectionId];
    return shared === undefined ? [] : [shared.section];
  });
  const design = page.collection === undefined ? undefined : designAt(site, page.collection);
  return design === undefined ? own : [...design.design.before, ...own, ...design.design.after];
}

/**
 * Every element page `pageId` shows, at any depth, as the canvas draws it: the Header unless the
 * page hides it, the page with its copies of shared sections inside its collection's design, and the
 * Footer unless it hides that. What's set to Don't Publish is among them, as the canvas draws it.
 */
export function nodesShownOn(site: SiteDoc, pageId: PageId): NodeDoc[] {
  const page = site.pages[pageId];
  const design = page === undefined ? undefined : collectionOf(site, page)?.design;
  const nodes = [
    ...(page?.settings.hideHeader === true ? [] : site.layout.header),
    ...(design?.before ?? []),
    ...expandSharedCopies(page?.doc.content ?? [], site.sharedSections),
    ...(design?.after ?? []),
    ...(page?.settings.hideFooter === true ? [] : site.layout.footer),
  ];
  return Array.from(eachNode(nodes), ({ node }) => node);
}

/** The element `nodeId` kept `on` in `site` ({@link elementsAt}), at any depth, or undefined. */
export function elementAt(site: SiteDoc, on: string, nodeId: string): NodeDoc | undefined {
  return findNode(elementsAt(site, on), (node) => node.props.id === nodeId);
}

/**
 * The element `nodeId` kept `on` in `draft`, an Immer draft of `site`, or undefined. It's looked for
 * in the plain `site`, so only the drafts on the way to it are made ({@link nodePath}).
 */
export function nodeInDraft(
  draft: SiteDoc,
  site: SiteDoc,
  on: ElementPlace,
  nodeId: string,
): NodeDoc | undefined {
  const path = nodePath(elementsAt(site, on), nodeId);
  return path === undefined ? undefined : nodeAtPath(elementsAt(draft, on), path);
}

/**
 * Whether `field` of `node`, held by `ancestors`, isn't drawn where it is: a text whose switch is
 * off (#2966), a layout's unused one (#670), a picture's link in a design (#3032). Only the components know, so a walk of a site's text
 * or links is told: its links and words are then no visitor's. Asked only of a field the walk found
 * something in, as few hold any (ADR 0022).
 */
export type NotDrawn = (
  node: NodeDoc,
  ancestors: readonly NodeDoc[],
  field: string,
  on: ElementPlace,
) => boolean;

/** What {@link eachElement} walks over. */
type EachElementOptions = {
  /** Leaves out elements hidden in Layers, and everything in them: what the export leaves out. */
  readonly skipHidden?: boolean;
};

/**
 * What {@link eachElement} calls with each element: where it's kept, and what holds it, which is
 * only so during the call (copy it to keep it).
 */
type Visit = (node: NodeDoc, on: ElementPlace, ancestors: readonly NodeDoc[]) => void;

/**
 * Calls `visit` for each of `nodes` and the elements in their slots, depth first, with the
 * elements holding each, outermost first: one array, `ancestors`, kept as the walk goes, so no
 * element costs an array of its own (#670). It holds what it says only during the call.
 */
export function walk(
  nodes: readonly NodeDoc[],
  on: ElementPlace,
  visit: Visit,
  skipHidden: boolean,
  ancestors: NodeDoc[] = [],
): void {
  for (const node of nodes) {
    if (skipHidden && node.props.hidden === true) continue;
    visit(node, on, ancestors);
    for (const value of Object.values(node.props)) {
      if (!isChildList(value)) continue;
      ancestors.push(node);
      walk(value, on, visit, skipHidden, ancestors);
      ancestors.pop();
    }
  }
}

/**
 * Calls `visit` for every element of `site`, with where it is kept: the Header, the Footer, each
 * page in the Pages panel's order, each shared section once (not its copies), then each
 * collection's design once (#936), not once for each of its items. Elements in
 * slots are visited after the element holding them; each with the elements holding it, outermost
 * first (what it's drawn on, #670).
 */
export function eachElement(
  site: SiteDoc,
  visit: Visit,
  { skipHidden = false }: EachElementOptions = {},
): void {
  walk(site.layout.header, "header", visit, skipHidden);
  walk(site.layout.footer, "footer", visit, skipHidden);
  for (const id of site.pageOrder) {
    const page = site.pages[id];
    if (page !== undefined) walk(page.doc.content, id, visit, skipHidden);
  }
  for (const entry of Object.values(site.sharedSections)) {
    walk([entry.section], entry.id, visit, skipHidden);
  }
  for (const collection of Object.values(site.collections)) {
    walk(
      [...collection.design.before, ...collection.design.after],
      collection.id,
      visit,
      skipHidden,
    );
  }
}

/**
 * A page of `site` holding a copy of shared section `sharedId`, and the copy's id there: where one
 * of its elements is shown. Page `shown` first, if it holds one (#988).
 */
export function pageWithCopy(
  site: SiteDoc,
  sharedId: string,
  shown: PageId,
): { readonly pageId: PageId; readonly copyId: string } | undefined {
  for (const pageId of [shown, ...site.pageOrder]) {
    const copy = site.pages[pageId]?.doc.content
      .filter(isSharedCopy)
      .find((node) => node.props.sharedSectionId === sharedId);
    if (copy !== undefined) return { pageId, copyId: copy.props.id };
  }
  return undefined;
}

/** An element that isn't on the website, held by none that isn't either, and where it's kept. */
export type NotShownRoot = { readonly node: NodeDoc; readonly on: ElementPlace };

/** Which elements to find, the outermost only: those set to Don't Publish, or others. */
type Sought = {
  readonly is: (node: NodeDoc) => boolean;
  /** Passes over what's set to Don't Publish, and everything in it. */
  readonly skipHidden: boolean;
};

const UNPUBLISHED: Sought = { is: (node) => node.props.hidden === true, skipHidden: false };

/** Adds to `found` each element of `nodes` (kept `on`) that's `sought` with none such holding it. */
function rootsIn(
  nodes: readonly NodeDoc[],
  on: ElementPlace,
  found: NotShownRoot[],
  { is, skipHidden }: Sought = UNPUBLISHED,
): void {
  walk(
    nodes,
    on,
    (node, place, ancestors) => {
      if (is(node) && !ancestors.some(is)) found.push({ node, on: place });
    },
    skipHidden,
  );
}

/**
 * The shared sections in `content`, a page's top level, that a copy shows: one not set to Don't
 * Publish there. A copy that is counts as itself, so what's in it doesn't count again.
 */
export const shownSharedSections = (content: readonly NodeDoc[]): SharedSectionId[] =>
  content
    .filter(isSharedCopy)
    .filter((copy) => copy.props.hidden !== true)
    .map((copy) => copy.props.sharedSectionId);

/** The elements left out of page `pageId` of `site`, in the order it's drawn (#1512). */
function pageRoots(site: SiteDoc, pageId: PageId): NotShownRoot[] {
  const page = site.pages[pageId];
  if (page === undefined) return [];
  const found: NotShownRoot[] = [];
  if (page.settings.hideHeader !== true) rootsIn(site.layout.header, "header", found);
  const design = page.collection === undefined ? undefined : designAt(site, page.collection);
  if (design !== undefined) rootsIn(design.design.before, design.id, found);
  rootsIn(page.doc.content, pageId, found);
  for (const shared of shownSharedSections(page.doc.content)) {
    const entry = site.sharedSections[shared];
    if (entry !== undefined) rootsIn([entry.section], entry.id, found);
  }
  if (design !== undefined) rootsIn(design.design.after, design.id, found);
  if (page.settings.hideFooter !== true) rootsIn(site.layout.footer, "footer", found);
  return found;
}

/**
 * The elements set to **Don't Publish** in `site` (#1512), as the canvas badges them: the outermost
 * only, so a section left out with five elements in it counts once. With `page`, those left out of
 * that page, as Preview draws it: its own, the Header's and Footer's unless it hides them, those of
 * the shared sections it shows and of its collection's design. Without, those of the whole site as
 * it's published: each place once, the Header's and Footer's and a shared section's only while a
 * published page shows them, a design's only while it has a published item, and none on a draft
 * page.
 */
export function unpublishedRoots(
  site: SiteDoc,
  { page }: { readonly page?: PageId } = {},
): NotShownRoot[] {
  return page === undefined ? publishedRoots(site, UNPUBLISHED) : pageRoots(site, page);
}

/**
 * The elements of `site` that a build leaves out for want of a component to draw them with, as
 * `leaves` says (#2937): the outermost only, each once, where {@link unpublishedRoots} of the whole
 * site finds its own. None in an element set to Don't Publish, which isn't there to be left out.
 */
export const leftOutRoots = (site: SiteDoc, leaves: (node: NodeDoc) => boolean): NotShownRoot[] =>
  publishedRoots(site, {
    // A copy isn't an element of its own: what's left out is in its shared section.
    is: (node) => !isSharedCopy(node) && leaves(node),
    skipHidden: true,
  });

/** The outermost elements `sought` in the whole of `site` as it's published, each place once. */
function publishedRoots(site: SiteDoc, sought: Sought): NotShownRoot[] {
  const drawn = drawnSite(site);
  const found: NotShownRoot[] = [];
  rootsIn(drawn.layout.header, "header", found, sought);
  rootsIn(drawn.layout.footer, "footer", found, sought);
  for (const id of drawn.pageOrder) {
    const page = drawn.pages[id];
    if (page !== undefined) rootsIn(page.doc.content, id, found, sought);
  }
  for (const { id, section } of Object.values(drawn.sharedSections)) {
    rootsIn([section], id, found, sought);
  }
  for (const { id, design } of Object.values(drawn.collections)) {
    rootsIn([...design.before, ...design.after], id, found, sought);
  }
  return found;
}

/**
 * `site` with only the elements its published pages draw: no draft pages ({@link publishedSite}),
 * an empty Header or Footer when every page hides it, no shared section that no page shows, and an
 * empty design for a collection with nothing published.
 */
export function drawnSite(site: SiteDoc): SiteDoc {
  const published = publishedSite(site);
  const pages = Object.values(published.pages);
  const shown = new Set(pages.flatMap(({ doc }) => shownSharedSections(doc.content)));
  const designs = new Set(pages.flatMap(({ collection }) => collection ?? []));
  const isShownBy = (hide: "hideHeader" | "hideFooter") =>
    pages.some(({ settings }) => settings[hide] !== true);
  return {
    ...published,
    layout: {
      ...published.layout,
      header: isShownBy("hideHeader") ? published.layout.header : [],
      footer: isShownBy("hideFooter") ? published.layout.footer : [],
    },
    sharedSections: Object.fromEntries(
      Object.entries(published.sharedSections).filter(([, { id }]) => shown.has(id)),
    ) as SiteDoc["sharedSections"],
    collections: Object.fromEntries(
      Object.entries(published.collections).map(([id, collection]) => [
        id,
        designs.has(collection.id)
          ? collection
          : { ...collection, design: { ...collection.design, before: [], after: [] } },
      ]),
    ) as SiteDoc["collections"],
  };
}

/**
 * `site` with every element in it as `change` makes it, wherever it's kept ({@link eachElement}'s
 * places), or left out, with everything in it, where `change` gives `undefined`. A shared section
 * whose section is left out goes, and so does every copy of it. Only what changes is new: `site`
 * itself when nothing does. `change` never alters the node it's given, which may be the stored one.
 */
export function mapSiteElements(
  site: SiteDoc,
  change: (node: NodeDoc) => NodeDoc | undefined,
): SiteDoc {
  const gone = new Set<string>();
  const sharedSection = ({ id, section }: SharedSection) => {
    const [changed] = mapNodes([section], change);
    if (changed === undefined) gone.add(id);
    return changed;
  };
  const everywhere = (node: NodeDoc) =>
    isSharedCopy(node) && gone.has(node.props.sharedSectionId) ? undefined : change(node);
  return withElementLists(site, sharedSection, (nodes) => mapNodes(nodes, everywhere));
}

/**
 * `site` with each shared section's element as `sharedSection` makes it, or without the shared
 * section where that gives `undefined`; then each list of elements outside them, the Header's, the
 * Footer's, each page's and each design's, as `change` makes it, which can go by what became of the
 * shared sections. Each gives back what it was given when nothing in it changes. `site` itself when
 * nothing does.
 */
export function withElementLists(
  site: SiteDoc,
  sharedSection: (entry: SharedSection) => NodeDoc | undefined,
  change: (nodes: readonly NodeDoc[]) => readonly NodeDoc[],
): SiteDoc {
  let changed = false;
  const kept: Record<string, SharedSection> = {};
  for (const [id, entry] of Object.entries(site.sharedSections)) {
    const section = sharedSection(entry);
    if (section !== entry.section) changed = true;
    if (section === undefined) continue;
    kept[id] = section === entry.section ? entry : { ...entry, section };
  }
  const sharedSections = changed ? (kept as SiteDoc["sharedSections"]) : site.sharedSections;
  const list = (nodes: readonly NodeDoc[]): NodeDoc[] => {
    const mapped = change(nodes);
    if (mapped !== nodes) changed = true;
    return mapped as NodeDoc[];
  };
  const next: SiteDoc = {
    ...site,
    layout: { ...site.layout, header: list(site.layout.header), footer: list(site.layout.footer) },
    pages: Object.fromEntries(
      Object.entries(site.pages).map(([id, page]) => {
        const content = list(page.doc.content);
        return [
          id,
          content === page.doc.content ? page : { ...page, doc: { ...page.doc, content } },
        ];
      }),
    ) as SiteDoc["pages"],
    sharedSections,
    collections: Object.fromEntries(
      Object.entries(site.collections).map(([id, collection]) => {
        const before = list(collection.design.before);
        const after = list(collection.design.after);
        return [
          id,
          before === collection.design.before && after === collection.design.after
            ? collection
            : { ...collection, design: { ...collection.design, before, after } },
        ];
      }),
    ) as SiteDoc["collections"],
  };
  return changed ? next : site;
}
