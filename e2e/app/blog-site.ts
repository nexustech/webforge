import { type CollectionId, newCollection, type PageId } from "@webforge/model";
import { addShopPicture, SHOP } from "./shop-front.js";
import type { SiteFile } from "./test.js";

const BLOG = "blog" as CollectionId;
const POST = "spring-menu" as PageId;

/**
 * A site with a Blog: a home page holding only a Latest posts titled "News", and one post, "Our
 * spring menu", with the shop's picture and two tags. Its design is only what follows a post: its
 * tags and the links to share it.
 */
export const blogSite: SiteFile["build"] = (site, store) => {
  addShopPicture(site, store);
  site.settings.address.url = "https://rosasbakery.co.uk/";
  const home = site.pages[site.homePageId];
  if (home !== undefined) {
    home.doc.content = [{ type: "LatestPosts", props: { id: "latest", title: "News" } }];
  }
  site.collections[BLOG] = newCollection({
    id: BLOG,
    preset: "blog",
    name: "Blog",
    folder: "blog",
    labels: { date: "Date", summary: "Summary", picture: "Picture", tags: "Tags" },
    // As Add Page › Blog's own design ends: the post's tags and the links to share it.
    design: {
      before: [],
      after: [
        {
          type: "Section",
          props: {
            id: "after",
            content: [
              { type: "PostTags", props: { id: "tags" } },
              { type: "ShareButtons", props: { id: "share" } },
            ],
          },
        },
      ],
    },
  });
  site.pages[POST] = {
    id: POST,
    kind: "page",
    slug: "spring-menu",
    folder: "blog",
    title: "Our spring menu",
    collection: BLOG,
    entry: { date: "2026-03-01", picture: SHOP, tags: "Menus, News" },
    settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
    doc: { root: { props: {} }, content: [] },
  };
  site.pageOrder.push(POST);
};
