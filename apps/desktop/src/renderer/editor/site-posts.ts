import { type SiteCollection, type SiteDoc, sameJson, siteCollectionsOf } from "@webforge/model";
import type { RenderContext } from "@webforge/site-components";
import type { EditorSession } from "./editor-session.js";
import { perSession } from "./per-session.js";

/** What of the site its lists of posts are made again for a change to. */
type SiteOfPosts = Pick<SiteDoc, "pages" | "collections">;

/** The site's posts now, as a Latest posts takes them; `undefined` when it has no Blog. */
export type SitePosts = () => RenderContext["posts"];

/**
 * The posts a Latest posts of `siteNow()` shows (6.10b): each Blog's, newest first, drafts too, as
 * they are now. The same function until what the sections list changes (a post's title, date,
 * summary, picture or tags, or a post added or deleted), not for every edit of a post's text, so
 * what is drawn with it is drawn again only then.
 */
export function sitePosts(siteNow: () => SiteDoc): SitePosts {
  let from: SiteOfPosts | undefined;
  let lists: readonly SiteCollection[] | undefined;
  let posts: RenderContext["posts"];
  return () => {
    const site = siteNow();
    // An edit of something else (the theme, Site Settings) leaves the lists as they are.
    if (from?.pages === site.pages && from.collections === site.collections) return posts;
    from = { pages: site.pages, collections: site.collections };
    const next = siteCollectionsOf(site);
    if (lists !== undefined && sameJson(next, lists)) return posts;
    lists = next;
    posts =
      next.length === 0
        ? undefined
        : (id) => (id === undefined ? next[0] : next.find((each) => each.id === id));
    return posts;
  };
}

/**
 * {@link sitePosts} of `session`'s site, one for the session: the canvas, *Style this ‹kind›…* and
 * the Add panel's cards share it (#2856), so a large Blog's lists are made once for each change.
 */
export const sitePostsOf: (session: Pick<EditorSession, "history">) => SitePosts = perSession(
  ({ history }: Pick<EditorSession, "history">) => sitePosts(() => history.document.getState()),
);
