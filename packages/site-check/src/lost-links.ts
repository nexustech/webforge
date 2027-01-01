import {
  type AnchorFinder,
  anchorFinder,
  type BrokenLink,
  eachLink,
  eachNode,
  expandSharedCopies,
  isDraftPage,
  isSharedCopy,
  type LinkItem,
  linkEnd,
  linksOf,
  menuLinks,
  type NodeDoc,
  nodesDownTo,
  type PageId,
  publishedSite,
  type SiteDoc,
  type SiteTarget,
  sharedSectionOf,
} from "@webforge/model";
import { leftOutBy } from "@webforge/site-components/catalogue-data";
import { exportedPlaces, notDrawnIn } from "./fields.js";
import { withoutLeftOut } from "./left-out.js";
import type { CheckInput } from "./types.js";

/** The rules of links to somewhere in the site that isn't there for visitors, by their ids. */
export type LinkRule = "brokenLinks" | "leftOutLinks" | "draftLinks" | "unpublishedLinks";

/** A site, and its components as data: what says where its links go. */
type Seen = Pick<CheckInput, "site" | "catalogue">;

/** A link on the website that doesn't go to the right place, and the rule of Site Check's listing it. */
export type LostLink = {
  /** Where it is, as a {@link BrokenLink}'s. */
  readonly on: BrokenLink["on"];
  readonly nodeId: string;
  /** Which of its element's links it is, as `eachLink` tells them apart. */
  readonly at: string;
  readonly item?: LinkItem;
  /** What it goes to. */
  readonly link: SiteTarget;
  readonly rule: LinkRule;
};

/** Which rules list a link kept `on` and going to `link`, if it's on the website; worst first. */
type Judge = (on: LostLink["on"], link: SiteTarget) => readonly LinkRule[];

/** The {@link Judge} of `seen`: it reads a page only when a link to a section of it is asked about. */
function judgeOf({ site, catalogue }: Seen): Judge {
  // Made when first asked for: many links go to a whole page.
  let finder: AnchorFinder | undefined;
  const anchorAt: AnchorFinder = (pageId, anchor) => {
    finder ??= anchorFinder(site, (node) => leftOutBy(catalogue, node) !== undefined);
    return finder(pageId, anchor);
  };
  return (on, link) => {
    const page = link.kind === "page" ? site.pages[link.pageId] : undefined;
    const draft = page !== undefined && isDraftPage(site, page);
    const end = linkEnd(site, link, anchorAt);
    const rules: LinkRule[] = [];
    if (end === "gone") rules.push("brokenLinks");
    // A link to a draft page is the draft rule's, once, whatever on it is off the website.
    else if (end !== "there" && !end.hidden && !draft) rules.push("leftOutLinks");
    // The menu leaves a draft page's item out until it's published, as it should.
    if (draft && on !== "menu") rules.push("draftLinks");
    if (end !== "there" && end !== "gone" && end.hidden && !draft) rules.push("unpublishedLinks");
    return rules;
  };
}

/** What a step took away that a link can go to. */
type TakenAway = {
  /** The pages deleted, or made drafts. */
  readonly pages: ReadonlySet<PageId>;
  /** The Blogs deleted. */
  readonly lists: ReadonlySet<string>;
  /** The anchors nothing has any more where one had them; `"any"` when that isn't known by name. */
  readonly anchors: ReadonlySet<string> | "any";
};

/** The anchors of a list of elements: those on the website, and with them those off it. */
type AnchorsOf = { readonly shown: ReadonlySet<string>; readonly all: ReadonlySet<string> };

/** Whether an element is off the website by itself: not published, or left out of a build. */
const isOffIn = (catalogue: Seen["catalogue"]) => (node: NodeDoc) =>
  node.props.hidden === true || leftOutBy(catalogue, node) !== undefined;

/** The anchors of `nodes` in `seen`, a linked copy's as they are on its page. */
function anchorsOf(nodes: readonly NodeDoc[], { site, catalogue }: Seen): AnchorsOf {
  const drawn = nodes.some(isSharedCopy) ? expandSharedCopies(nodes, site.sharedSections) : nodes;
  const shown = new Set<string>();
  const all = new Set<string>();
  const isOff = isOffIn(catalogue);
  for (const { node, ancestors } of eachNode(drawn)) {
    const anchor = node.props.advanced?.anchorId;
    if (anchor === undefined || anchor === "") continue;
    all.add(anchor);
    if (!isOff(node) && !ancestors.some(isOff)) shown.add(anchor);
  }
  return { shown, all };
}

/** The anchors `was` had that `is` has no more, or only off the website where `was` showed them. */
const anchorsLost = (was: AnchorsOf, is: AnchorsOf | undefined): string[] =>
  [...was.all].filter(
    (anchor) => is?.all.has(anchor) !== true || (was.shown.has(anchor) && !is.shown.has(anchor)),
  );

/** The lists of elements kept in one place of `site` each, by what names the place. */
function* places({ layout, pages, collections }: SiteDoc): Generator<[string, readonly NodeDoc[]]> {
  yield ["header", layout.header];
  yield ["footer", layout.footer];
  for (const [id, page] of Object.entries(pages)) yield [id, page.doc.content];
  for (const [id, { design }] of Object.entries(collections)) {
    yield [`${id}/before`, design.before];
    yield [`${id}/after`, design.after];
  }
}

/**
 * What of `before` isn't in `after` for a link to go to; `undefined` for nothing, as after most
 * steps. It reads only the places that changed, so a delete costs next to nothing (#2873).
 */
function takenAway(before: Seen, after: Seen): TakenAway | undefined {
  const pages = new Set<PageId>();
  for (const page of Object.values(before.site.pages)) {
    const now = after.site.pages[page.id];
    const isGone = now === undefined || isDraftPage(after.site, now);
    if (isGone && !isDraftPage(before.site, page)) pages.add(page.id);
    // A draft deleted: a link to it goes from one rule to another.
    else if (now === undefined) pages.add(page.id);
  }
  const lists = new Set(
    Object.keys(before.site.collections).filter((id) => !Object.hasOwn(after.site.collections, id)),
  );
  // Another list of components can leave anything out of the website.
  const anyPlace = before.catalogue !== after.catalogue;
  const anchors = new Set<string>();
  let unknown = false;
  const now = new Map(places(after.site));
  for (const [place, nodes] of places(before.site)) {
    const nodesNow = now.get(place);
    if (nodesNow === nodes && !anyPlace) continue;
    const was = anchorsOf(nodes, before);
    for (const anchor of anchorsLost(was, anchorsOf(nodesNow ?? [], after))) anchors.add(anchor);
  }
  for (const [id, entry] of Object.entries(before.site.sharedSections)) {
    const entryNow = sharedSectionOf(after.site.sharedSections, id);
    if (entryNow?.section === entry.section && !anyPlace) continue;
    const is = entryNow === undefined ? undefined : anchorsOf([entryNow.section], after);
    // What a copy of it calls an anchor is the page's, so which are lost isn't known by name.
    unknown ||= anchorsLost(anchorsOf([entry.section], before), is).length > 0;
  }
  if (pages.size === 0 && lists.size === 0 && anchors.size === 0 && !unknown) return undefined;
  return { pages, lists, anchors: unknown ? "any" : anchors };
}

/** Whether `link` goes to some of what was `taken`; a file in Media, whose Delete says so, never. */
const goesTo = (link: SiteTarget, { pages, lists, anchors }: TakenAway): boolean =>
  link.kind === "list"
    ? lists.has(link.collectionId)
    : link.kind === "page" &&
      (pages.has(link.pageId) ||
        (link.anchor !== undefined && (anchors === "any" || anchors.has(link.anchor))));

/** A link as it's found in a site, before its rule is known. */
type FoundLink = Omit<LostLink, "rule">;

/** The links on `seen`'s website going where `wanted` says: every place is read. */
function linksOnWebsite(seen: Seen, wanted: (link: SiteTarget) => boolean): FoundLink[] {
  const kept = withoutLeftOut(seen.site, seen.catalogue);
  const exported = exportedPlaces(publishedSite(kept));
  const found: FoundLink[] = [];
  eachLink(
    kept,
    (on, nodeId, link, at, item) => {
      if (!wanted(link) || !exported(on)) return;
      found.push({ on, nodeId, at, ...(item === undefined ? {} : { item }), link });
    },
    { skipHidden: true, notDrawn: notDrawnIn(seen) },
  );
  return found;
}

/**
 * The links on the website that a step left behind (#2873): those Site Check lists under a rule
 * `after` it that it didn't list them under `before`, as what they go to was deleted, set to Don't
 * publish or made a draft. None for most steps, which cost next to nothing: the site's links are
 * read only when something they can go to has gone.
 */
export function linksLeftBehind(before: Seen, after: Seen): LostLink[] {
  const taken = takenAway(before, after);
  if (taken === undefined) return [];
  const then = judgeOf(before);
  const now = judgeOf(after);
  const lost: LostLink[] = [];
  for (const found of linksOnWebsite(after, (link) => goesTo(link, taken))) {
    const listed = then(found.on, found.link);
    const rule = now(found.on, found.link).find((each) => !listed.includes(each));
    if (rule !== undefined) lost.push({ ...found, rule });
  }
  return lost;
}

/**
 * The links where `lost`, of one menu item or element, was: none where it's off the website, and
 * `undefined` where its element isn't there any more, as it may be somewhere else.
 */
function linksThere(seen: Seen, { on, nodeId }: FoundLink): FoundLink[] | undefined {
  const found: FoundLink[] = [];
  if (on === "menu") {
    const add = (itemId: string, link: SiteTarget) => {
      if (itemId === nodeId) found.push({ on, nodeId, at: "link#0", link });
    };
    menuLinks(seen.site, add, { skipHidden: true });
    return found;
  }
  const chain = nodesDownTo(seen.site, on, nodeId);
  const node = chain.at(-1);
  if (node === undefined) return undefined;
  if (chain.some(isOffIn(seen.catalogue))) return found;
  linksOf(
    { node, on, ancestors: chain.slice(0, -1) },
    (link, at, item) =>
      found.push({ on, nodeId, at, link, ...(item === undefined ? {} : { item }) }),
    notDrawnIn(seen),
  );
  return found;
}

/** The field a link is in, and the item of its list, whichever of the links there it is. */
const fieldOf = ({ at, item }: Pick<LostLink, "at" | "item">): string =>
  item?.id === undefined
    ? `${at.slice(0, at.lastIndexOf("#"))}/${item?.index ?? ""}/${item?.field ?? ""}`
    : `${item.list}/${item.id}/${item.field}`;

const sameTarget = (one: SiteTarget, other: SiteTarget): boolean =>
  one.kind === "page" && other.kind === "page"
    ? one.pageId === other.pageId && one.anchor === other.anchor
    : one.kind === "list" && other.kind === "list"
      ? one.collectionId === other.collectionId
      : one.kind === "file" && other.kind === "file" && one.mediaId === other.mediaId;

/** Those of `there`, the links of `lost`'s element now, that are `lost`, without the ones gone. */
function matched(lost: readonly LostLink[], there: readonly FoundLink[]): FoundLink[] {
  const left = [...there];
  /** Takes the first link there that `is`, so two links alike are each found once. */
  const take = (is: (each: FoundLink) => boolean) => {
    const index = left.findIndex(is);
    return index === -1 ? undefined : left.splice(index, 1)[0];
  };
  // Those going where they did first, wherever they are in the text now; then by their place.
  const same = lost.map((each) =>
    take((now) => fieldOf(now) === fieldOf(each) && sameTarget(now.link, each.link)),
  );
  return lost.flatMap(
    (each, index) =>
      same[index] ?? take((one) => fieldOf(one) === fieldOf(each) && one.at === each.at) ?? [],
  );
}

/**
 * Those of `links` that still don't go to the right place in `seen` (#2873), each with where it is
 * and what it goes to now, and the rule listing it now: by Site Check's own rules, so one pointed
 * somewhere else that's gone, or whose target came back as a draft, is still lost. One that was
 * deleted, or is off the website itself, isn't: Site Check lists nothing for it.
 *
 * Only these links are looked at, never the site, as it's asked while the person works, unless an
 * element isn't where it was. It may have moved: *Save as shared section* keeps its id, while *Detach*
 * and deleting a shared section give each copy's a new one. So it's looked for by its id, then as
 * every other link still going to what was lost.
 */
export function stillLost(links: readonly LostLink[], seen: Seen): LostLink[] {
  const exported = exportedPlaces(publishedSite(seen.site));
  const judge = judgeOf(seen);
  const keyOf = ({ on, nodeId }: FoundLink) => `${on}/${nodeId}`;
  const found: FoundLink[] = [];
  const here = new Set<string>();
  const moved = new Map<string, LostLink[]>();
  for (const [key, lost] of Map.groupBy(links, keyOf)) {
    const [first] = lost;
    if (first === undefined) continue;
    const there = linksThere(seen, first);
    // A shared section no page has a copy of any more keeps its elements: a copy's are on the page.
    const unused = !exported(first.on);
    if (
      there === undefined ||
      (unused && sharedSectionOf(seen.site.sharedSections, first.on) !== undefined)
    ) {
      // Two pages' elements can have one id: Duplicate Page keeps them.
      moved.set(first.nodeId, (moved.get(first.nodeId) ?? []).concat(lost));
      continue;
    }
    here.add(key);
    if (!unused) found.push(...matched(lost, there));
  }
  if (moved.size > 0) {
    const others = linksOnWebsite(seen, () => true).filter((each) => !here.has(keyOf(each)));
    const byId = Map.groupBy(others, ({ nodeId }) => nodeId);
    const gone: LostLink[] = [];
    for (const [nodeId, lost] of moved) {
      const there = byId.get(nodeId);
      if (there === undefined) gone.push(...lost);
      else found.push(...matched(lost, there));
    }
    found.push(
      ...others.filter(
        ({ nodeId, link }) =>
          !moved.has(nodeId) && gone.some((each) => sameTarget(each.link, link)),
      ),
    );
  }
  return found.flatMap((each) => {
    const [rule] = judge(each.on, each.link);
    return rule === undefined ? [] : [{ ...each, rule }];
  });
}
