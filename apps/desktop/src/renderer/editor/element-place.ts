import { t } from "@webforge/i18n/components";
import {
  designAt,
  type ElementPlace,
  elementAt,
  firstTextOf,
  isPageIn,
  isRecord,
  type NodeDoc,
  pageEntryOf,
  pagePath,
  type SiteDoc,
  sharedSectionOf,
  shortened,
} from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { elementKind, givenElementName } from "./labels.js";

// Where an element is, in a few words (Site Check's places, #1170; Theme Studio's colours outside
// the theme, TC-4): "Heading on “About”", "Logo in the Header", "Image in the design of “Blog”".

/** `"header"` or `"footer"` when that is where `on` is. */
const layoutRegion = (on: ElementPlace): "header" | "footer" | undefined =>
  on === "header" ? "header" : on === "footer" ? "footer" : undefined;

/** The component type a Puck id starts with: `FaqItem` of `FaqItem-1777…`. */
const PUCK_ID = /^([A-Z][A-Za-z0-9]*)-/;

/**
 * An element `site` doesn't have, as Site Check names it: what it is, when its id says so, else
 * "An element"; never its id (#1170).
 */
function missingElement(nodeId: string, library: ComponentLibrary): string {
  const type = PUCK_ID.exec(nodeId)?.[1];
  const label = type === undefined ? undefined : library.components[type]?.label;
  return label ?? t("siteCheck.place.someElement");
}

/** A page as Site Check names it: its title, or its file while it has none. */
export function pageName(site: SiteDoc, pageId: string): string {
  const name = quotablePageName(site, pageId);
  const page = pageEntryOf(site.pages, pageId);
  return page === undefined || page.title.trim() !== ""
    ? name
    : t("siteCheck.place.untitled", { file: name });
}

/**
 * A page as a message names it in quotes (T7): its title, or its file while it has none, so
 * "Heading on “about.html”", never "on “Untitled page (about.html)”".
 */
export function quotablePageName(site: SiteDoc, pageId: string): string {
  const page = pageEntryOf(site.pages, pageId);
  if (page === undefined) return pageId;
  return page.title.trim() === "" ? `${pagePath(page, site.homePageId)}.html` : page.title;
}

/** How an element on a page is named: Site Check's "Heading on “About”". */
export const ON_PAGE = (element: string, page: string) =>
  t("siteCheck.place.page", { element, page });

/** `kind`, with `text` the element is known by when there is some: Testimonial “Margaret”. */
const knownBy = (kind: string, text: string | undefined) =>
  text === undefined || text.trim() === ""
    ? kind
    : t("siteCheck.place.named", { element: kind, text });

/** The item of an element's list a place is in: the list's field, and its place and id there. */
type ItemAt = { readonly list: string; readonly index: number; readonly id?: string };

/** The most characters of an item's text its name shows, as an example's in Site Check. */
const ITEM_TEXT_SHOWN = 40;

/**
 * What an item of `node`'s list is called (#2942), as its row in the Edit panel is: "Member “Rosa”",
 * or its number, "Member 2", when it has no text. Undefined for one that has gone.
 */
function itemName(
  node: NodeDoc,
  library: ComponentLibrary,
  { list, index, id }: ItemAt,
): string | undefined {
  const field = library.components[node.type]?.fields[list];
  const items = node.props[list];
  if (field?.kind !== "list" || !Array.isArray(items)) return undefined;
  const at = id === undefined ? index : items.findIndex((each) => isRecord(each) && each.id === id);
  const item: unknown = items[at];
  if (!isRecord(item)) return undefined;
  const fields = Object.entries(field.fields).map(([name, { kind }]) => ({ name, kind }));
  const text = firstTextOf(item, fields);
  return text === undefined
    ? t("siteCheck.place.itemNumber", { item: field.itemLabel, number: at + 1 })
    : knownBy(field.itemLabel, shortened(text, ITEM_TEXT_SHOWN));
}

/**
 * Where element `nodeId`, kept `on`, is: its name, and its page, the Header or Footer, a shared
 * section or a collection's design. `onPage` words an element on a page, for a caller with words
 * of its own (the code trust prompt). With no name given in Layers, `text` tells it apart from
 * others of its kind (#1449): "Testimonial “Margaret” on “Home”". `item` is the item of its list
 * it's about: "Member “Rosa” in Team cards on “Home”".
 */
export function elementPlaceName(
  site: SiteDoc,
  library: ComponentLibrary,
  on: ElementPlace,
  nodeId: string,
  onPage: (element: string, page: string) => string = ON_PAGE,
  { text, item }: { readonly text?: string | undefined; readonly item?: ItemAt | undefined } = {},
): string {
  const node = elementAt(site, on, nodeId);
  const whole =
    node === undefined
      ? missingElement(nodeId, library)
      : (givenElementName(node, site.sharedSections) ??
        knownBy(elementKind(node, library, site.sharedSections), text));
  const inList =
    node === undefined || item === undefined ? undefined : itemName(node, library, item);
  const element =
    inList === undefined ? whole : t("siteCheck.place.item", { item: inList, element: whole });
  const region = layoutRegion(on);
  if (region !== undefined) return t(`siteCheck.place.${region}`, { element });
  if (isPageIn(site.pages, on)) return onPage(element, quotablePageName(site, on));
  // A Blog's design (#936), on every post: "Image in the design of “Blog”".
  const design = designAt(site, on);
  if (design !== undefined) {
    return t("siteCheck.place.design", {
      element,
      name: design.name,
    });
  }
  // A shared section without a name, or not in `site`, by what it is, never its id (#1170).
  const name = sharedSectionOf(site.sharedSections, on)?.name.trim() ?? "";
  return name === ""
    ? t("siteCheck.place.sharedUnnamed", { element })
    : t("siteCheck.place.shared", { element, name });
}
