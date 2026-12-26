import { t } from "@webforge/i18n";
import {
  type Collection,
  collectionOf,
  exportedAddress,
  exportedSiteAddress,
  ITEM_TITLE_FIELD,
  type ItemValue,
  itemValues,
  type PageEntry,
  type PageId,
  pagePath,
  sameJson,
} from "@webforge/model";
import { currentPage, type EditorSession } from "./editor-session.js";
import { perSession } from "./per-session.js";

/** What a post's own page shows of it, in its Blog's design (6.10a, ADR 0025). */
export type ShownPost = {
  /** Its title, date, picture and the other fields it has a value for. */
  readonly values: Readonly<Record<string, ItemValue>>;
  /** Its fields' labels, for the hints of those without one. */
  readonly labels: Readonly<Record<string, string>>;
  /** Its address on the web, if the site has one (6.17b). */
  readonly address: string | undefined;
};

type PostSession = Pick<EditorSession, "history" | "ui">;

/** What a {@link ShownPost} is made from. */
type MadeFrom = {
  readonly page: PageEntry;
  readonly collection: Collection;
  readonly url: string | undefined;
  readonly homePageId: PageId;
};

/** The post `page` is, as its page shows it. */
function postOf({ page, collection, url, homePageId }: MadeFrom): ShownPost {
  const site = exportedSiteAddress(url);
  return {
    values: itemValues(collection, page),
    labels: {
      [ITEM_TITLE_FIELD]: t("blog.binding.title"),
      ...Object.fromEntries(collection.fields.map((field) => [field.name, field.label])),
    },
    address: site === undefined ? undefined : exportedAddress(site, pagePath(page, homePageId)),
  };
}

/** Follows the post `session` shows: see {@link shownPostOf}. */
function followShownPost(session: PostSession): () => ShownPost | undefined {
  let kept: { readonly from: MadeFrom; readonly post: ShownPost } | undefined;
  return () => {
    const site = session.history.document.getState();
    const page = currentPage(session);
    const collection = page === undefined ? undefined : collectionOf(site, page);
    if (page === undefined || collection === undefined) {
      kept = undefined;
      return undefined;
    }
    const { homePageId } = site;
    const { url } = site.settings.address;
    const from = kept?.from;
    // Asked at every change to the site: most leave all four as they were.
    if (
      kept !== undefined &&
      from?.page === page &&
      from.collection === collection &&
      from.url === url &&
      from.homePageId === homePageId
    ) {
      return kept.post;
    }
    const now: MadeFrom = { page, collection, url, homePageId };
    const next = postOf(now);
    kept = { from: now, post: kept !== undefined && sameJson(next, kept.post) ? kept.post : next };
    return kept.post;
  };
}

/**
 * The post on the page `session` shows, or `undefined` on a page that isn't one: the same object
 * until the post's title, fields or address change, or the site's web address, or another page is
 * shown. One for the session: the canvas shows it in the Blog's design, and *Style this ‹kind›…* in
 * its previews (#2904).
 */
export const shownPostOf: (session: PostSession) => () => ShownPost | undefined =
  perSession(followShownPost);
