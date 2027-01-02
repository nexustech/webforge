import {
  type MovePageLink,
  mapMenuItemLinks,
  mapPageLinks,
  mapSiteElements,
  type NodeDoc,
  type SiteDoc,
} from "@webforge/model";

/**
 * Points every link to a page in `targets` at the home page: in props, menus and rich text. Each
 * page goes to its section's anchor, never to the top of the home page, which wouldn't be what the
 * link says (#3089). A link that named a section of the page keeps it when `keeps` says that
 * section came along with it.
 */
export function retargetLinks(
  site: SiteDoc,
  targets: ReadonlyMap<string, string>,
  keeps: (pageId: string, anchor: string) => boolean = () => false,
): void {
  if (targets.size === 0) return;
  const move: MovePageLink = ({ pageId, anchor }) => {
    const section = targets.get(pageId);
    if (section === undefined) return undefined;
    const kept = anchor !== undefined && keeps(pageId, anchor);
    return { pageId: site.homePageId, anchor: kept ? anchor : section };
  };
  const next = mapSiteElements(site, (node) => {
    const props = mapPageLinks(node.props, move) as NodeDoc["props"];
    return props === node.props ? node : { ...node, props };
  });
  const items = site.menu.items.map((item) => mapMenuItemLinks(item, move));
  Object.assign(site, next, { menu: { ...site.menu, items } });
}
