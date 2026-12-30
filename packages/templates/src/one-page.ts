import {
  anchorFrom,
  anchorsIn,
  isSharedCopy,
  type MenuItem,
  type NodeDoc,
  newId,
  type PageEntry,
  type PageId,
  pageAnchors,
  pastedCopies,
  type SiteDoc,
} from "@webforge/model";
import { retargetLinks } from "./retarget-links.js";
import { unlinkPages } from "./unlink-pages.js";

/** The section a page starts with, which a one-page site keeps only once: its first. */
const HERO = "Hero";

/** _Opening hours and contact_, which a one-page site shows only once too (#1558). */
const CONTACT_DETAILS = "ContactDetails";

/**
 * Whether `page` stays a page of its own on a one-page site (#1634): the privacy page, which the
 * Footer links to and Site Check looks for. The quick start says so too, by this.
 */
export const staysPage = (page: PageEntry): boolean =>
  page.kind === "page" && page.settings.privacy === true;

/** Whether `shown`, already on the home page, says all that `node`, a page's own, would repeat. */
const alreadySays = (shown: NodeDoc, node: NodeDoc): boolean =>
  shown.type === CONTACT_DETAILS &&
  shown.props.hidden !== true &&
  (["showHours", "showContact"] as const).every(
    (part) => shown.props[part] !== false || node.props[part] === false,
  );

/**
 * Makes `site`, a new site, a one-page site (GA10, 5.9): every page but the home page, "Page
 * not found" and a privacy page ({@link staysPage}) becomes sections at the end of the home page, in page order, the first of each named
 * after its page with an anchor (`our-menu`). Links to a page go to its section instead, the menu
 * becomes a section link for each (the template's buttons kept after them), and the Header stays
 * at the top when scrolling, so the menu is always at hand. Only the site's first Hero is kept:
 * each page's own would repeat it. So would the hours and contact details of a page whose Home has
 * them already: a page that starts with them has its links go to Home's. A page that leaves nothing
 * there loses the links to it ({@link unlinkPages}). The person deletes any other section they
 * don't want.
 */
export function mergeIntoHome(site: SiteDoc): void {
  const home = site.pages[site.homePageId];
  if (home === undefined) return;
  const merged = site.pageOrder.filter((id) => {
    const page = site.pages[id];
    return id !== site.homePageId && page?.kind === "page" && !staysPage(page);
  });
  const shownInMenu = new Set(
    site.menu.items.flatMap((item) => (item.kind === "page" && !item.hidden ? [item.pageId] : [])),
  );
  const taken = pageAnchors(home.doc.content, site.sharedSections, site.layout);
  let hero = home.doc.content.some((node) => node.type === HERO);
  const targets = new Map<PageId, string>();
  // Each page's anchors that came along with its sections: a link to one of them still goes there.
  const moved = new Map<string, ReadonlySet<string>>();
  const sections: MenuItem[] = [];
  for (const id of merged) {
    const page = site.pages[id];
    if (page === undefined) continue;
    // The home page's own hours and contact details, where this page starts by repeating them.
    let repeated: NodeDoc | undefined;
    let started = false;
    const kept = page.doc.content.filter((node) => {
      if (node.type === CONTACT_DETAILS) {
        const shown = home.doc.content.find((each) => alreadySays(each, node));
        // A banner before it that isn't kept doesn't count: the page still starts with them.
        if (!started) repeated ??= shown;
        if (shown !== undefined) return false;
      } else if (node.type === HERO) {
        if (hero) return false;
        hero = true;
      }
      started = true;
      return true;
    });
    // New ids: two pages of a template may use the same ones.
    const copies = pastedCopies(kept, taken);
    const anchors = anchorsIn(copies);
    for (const anchor of anchors) taken.add(anchor);
    moved.set(id, anchors);
    home.doc.content.push(...copies);
    // A linked copy of a shared section shows its section's anchor, not its own: name the first
    // section of the page's own instead.
    const first = repeated ?? copies.find((node) => !isSharedCopy(node));
    if (first !== undefined) {
      const name = page.navLabel ?? page.title;
      const anchor = first.props.advanced?.anchorId ?? anchorFrom(name, (each) => taken.has(each));
      first.props.advanced = { ...first.props.advanced, anchorId: anchor };
      taken.add(anchor);
      targets.set(id, anchor);
      // A page with nothing left but Home's own section needs no menu item of its own.
      if (copies.length > 0) {
        sections.push({
          id: newId("menuItem"),
          kind: "section",
          link: { kind: "page", pageId: home.id, anchor },
          label: name,
          hidden: !shownInMenu.has(id) || page.settings.hideFromNavigation,
        });
      }
    }
  }
  for (const id of merged) {
    delete site.pages[id];
    site.pageOrder.splice(site.pageOrder.indexOf(id), 1);
  }
  retargetLinks(site, targets, (pageId, anchor) => moved.get(pageId)?.has(anchor) === true);
  const homeItem = site.menu.items.find(
    (item) => item.kind === "page" && item.pageId === home.id,
  ) ?? { id: newId("menuItem"), kind: "page", pageId: home.id, hidden: false };
  site.menu = {
    follows: "custom",
    items: [homeItem, ...sections, ...site.menu.items.filter((item) => item.kind === "button")],
  };
  for (const node of site.layout.header) {
    if (node.type === "Header") node.props.sticky = true;
  }
  // The pages that leave nothing on the home page to link to, such as one with only a banner.
  unlinkPages(site, new Set(merged.filter((id) => !targets.has(id))));
}
