import {
  collectionOf,
  expandSharedCopies,
  imageValueSchema,
  isNodeDoc,
  isSharedCopy,
  itemValues,
  linkValueSchema,
  mediaIdSchema,
  menuFileLinks,
  type NodeDoc,
  richTextFileLinks,
  type SiteDoc,
} from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { kindIn } from "@webforge/site-components/catalogue-data";

/**
 * The files `value` holds where its field is unknown, in an item of a component the list lacks
 * (#2158): at any depth, whatever else beside them, any value's Media id (a picture's or a file
 * link's) and rich text linking to files. The item is kept as it was, so none of its files may be
 * counted as unused and removed without a question. An element in it is read the same way, as one in
 * a list's items is met nowhere else (#2791): one in a slot is counted again as an element.
 */
function anyFileIn(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    for (const each of richTextFileLinks(value)) into.add(each.mediaId);
  } else if (Array.isArray(value)) {
    for (const each of value) anyFileIn(each, into);
  } else if (typeof value === "object" && value !== null) {
    const mediaId = mediaIdSchema.safeParse((value as { mediaId?: unknown }).mediaId);
    if (mediaId.success) into.add(mediaId.data);
    for (const each of Object.values(value)) anyFileIn(each, into);
  }
}

/**
 * The Media ids that `nodes` place in `media` fields or link to (documents, 1.28) in `link`
 * fields or rich text,
 * at any depth, hidden elements included: they are still placements, which show the image again
 * once they are shown.
 */
function placedIn(nodes: readonly NodeDoc[], library: ComponentLibrary, into: Set<string>): void {
  for (const node of nodes) {
    const def = kindIn(library.components, node.type);
    const fields = def?.fields ?? {};
    for (const [name, value] of Object.entries(node.props)) {
      const kind = fields[name]?.kind;
      if (def === undefined) anyFileIn(value, into);
      if (kind === "media") {
        const placed = imageValueSchema.safeParse(value);
        if (placed.success) into.add(placed.data.mediaId);
      } else if (kind === "link") {
        const link = linkValueSchema.safeParse(value);
        if (link.success && link.data.kind === "file") into.add(link.data.mediaId);
      } else if (kind === "richtext" && typeof value === "string") {
        for (const link of richTextFileLinks(value)) into.add(link.mediaId);
      } else if (Array.isArray(value)) {
        // Slots, and anything else that holds elements: item by item, whatever the array holds,
        // not by the model's rule for child nodes (#1991). A picture counted as unused may be
        // removed, so a node in an array that also holds something else counts too.
        placedIn(value.filter(isNodeDoc), library, into);
      }
    }
  }
}

/**
 * The Media files `nodes` hold, at any depth (#979): images in `media` fields, and documents
 * linked to from `link` fields and rich text. Media counts them as placed, and copying the elements
 * carries them to the site they are pasted in. A new kind of field that holds a file is handled in
 * {@link placedIn}, which `field-kind-files.test.ts` checks for every kind.
 */
export function filesPlacedIn(nodes: readonly NodeDoc[], library: ComponentLibrary): Set<string> {
  const files = new Set<string>();
  placedIn(nodes, library, files);
  return files;
}

/**
 * Media used by the whole site, so on every page: the site icon, the logo, the site's share image, and files
 * the navigation menu links to (menu items hidden in the menu editor included).
 */
function usedSiteWide(site: SiteDoc): Set<string> {
  const used = new Set<string>();
  const { icon, logo } = site.settings.general;
  const { shareImage } = site.settings.social;
  if (icon !== undefined) used.add(icon);
  if (logo !== undefined) used.add(logo);
  if (shareImage !== undefined) used.add(shareImage);
  for (const id of menuFileLinks(site.menu)) used.add(id);
  return used;
}

/**
 * How many pages use each Media item (1.16): in their content (placed, or linked to as a document),
 * copies of shared sections included, in the Header or Footer they show, in a post's Blog design
 * or as its picture (6.10a),
 * as the image shown when they are shared, or site-wide (the site icon, the logo, the site's share image, a
 * file the menu links to). Deleting an item that is used warns with this count.
 */
export function mediaUsage(site: SiteDoc, library: ComponentLibrary): ReadonlyMap<string, number> {
  const siteWide = usedSiteWide(site);
  const header = new Set<string>();
  const footer = new Set<string>();
  placedIn(site.layout.header, library, header);
  placedIn(site.layout.footer, library, footer);
  const counts = new Map<string, number>();
  for (const id of site.pageOrder) {
    const page = site.pages[id];
    if (page === undefined) continue;
    const used = new Set(siteWide);
    // A shared section's images and documents are used on each page with a copy of it (F-ED-23).
    placedIn(expandSharedCopies(page.doc.content, site.sharedSections), library, used);
    // A post's Blog design, and its own picture (6.10a).
    const collection = collectionOf(site, page);
    if (collection !== undefined) {
      placedIn([...collection.design.before, ...collection.design.after], library, used);
      for (const value of Object.values(itemValues(collection, page))) {
        if (value.kind === "image") used.add(value.mediaId);
      }
    }
    if (!page.settings.hideHeader) for (const mediaId of header) used.add(mediaId);
    if (!page.settings.hideFooter) for (const mediaId of footer) used.add(mediaId);
    if (page.settings.shareImage !== undefined) used.add(page.settings.shareImage);
    for (const mediaId of used) counts.set(mediaId, (counts.get(mediaId) ?? 0) + 1);
  }
  return counts;
}

/**
 * The shared sections no page has a copy of that use each Media item, by name (F-ED-23): no page
 * counts them, but placing the section later shows the item, so deleting it still warns.
 */
export function unplacedSharedUsage(
  site: SiteDoc,
  library: ComponentLibrary,
): ReadonlyMap<string, readonly string[]> {
  const placed = new Set(
    Object.values(site.pages).flatMap((page) =>
      page.doc.content.filter(isSharedCopy).map((copy) => copy.props.sharedSectionId),
    ),
  );
  const names = new Map<string, string[]>();
  for (const shared of Object.values(site.sharedSections)) {
    if (placed.has(shared.id)) continue;
    const used = new Set<string>();
    placedIn([shared.section], library, used);
    for (const mediaId of used) names.set(mediaId, [...(names.get(mediaId) ?? []), shared.name]);
  }
  return names;
}
