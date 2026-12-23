import { t } from "@webforge/i18n";
import {
  COLLECTION_FORMER_FOLDERS_MAX,
  COLLECTION_NAME_MAX,
  type CollectionDesign,
  type CollectionId,
  collectionById,
  collectionItems,
  freeCollectionFolder,
  newCollection,
  newId,
  type PageId,
  pageSlugFor,
  pageTitle,
  type SiteDoc,
  slugify,
  syncMenuWithPages,
} from "@webforge/model";
import { localDay } from "../../shared/local-day.js";
import { changingAddresses, editShowing, type PagesSession } from "./page-actions.js";

/**
 * The Blog (6.10a, ADR 0025, M2-1): a post is a page that belongs to the Blog, written on the
 * canvas inside the Blog's design. Adding the Blog adds its first post, so the owner sees at once
 * what a post is, and each is one undo step.
 */

/** "post “Spring opening”", for the history's "Added {item}" labels. */
const postItem = (name: string) => t("blog.item", { name });

/**
 * A new Blog's design (ADR 0025, decision 4): above each post, its title, date and picture; below
 * it, its tags, links to share it (6.17b) and a button back to the Home page. Each element is bound to the post's field, so it shows each
 * post's own; the text beside the binding is what shows on a page that isn't a post.
 */
export function blogDesign(
  homeId: PageId,
  id: () => string = () => newId("node"),
): CollectionDesign {
  return {
    before: [
      {
        type: "Section",
        props: {
          id: id(),
          contentWidth: "narrow",
          content: [
            {
              type: "Heading",
              props: {
                id: id(),
                text: t("blog.design.title"),
                size: "large",
                bindings: { text: "item.title" },
              },
            },
            {
              type: "Text",
              props: {
                id: id(),
                // pieces: one message in a paragraph's HTML
                text: `<p>${t("blog.design.date")}</p>`,
                bindings: { text: "item.date" },
              },
            },
            { type: "Image", props: { id: id(), bindings: { image: "item.picture" } } },
          ],
        },
      },
    ],
    after: [
      {
        type: "Section",
        props: {
          id: id(),
          contentWidth: "narrow",
          content: [
            // Its tags, each a link to the page listing its posts (6.10b).
            { type: "PostTags", props: { id: id() } },
            // Links to share it (6.17b): a new Blog's only, so an existing one exports unchanged.
            { type: "ShareButtons", props: { id: id() } },
            {
              type: "Button",
              props: {
                id: id(),
                label: t("blog.design.home"),
                link: { kind: "page", pageId: homeId },
              },
            },
          ],
        },
      },
    ],
  };
}

/**
 * Adds post `id` called `title` to collection `collectionId` in `draft` (an undo step's): in the
 * collection's folder, dated today unless `entry` says, its text `body`, before a "Page not found"
 * page that is last. The menu doesn't
 * take it in: the Blog lists its posts.
 */
export function insertPost(
  draft: SiteDoc,
  collectionId: CollectionId,
  id: PageId,
  title: string,
  entry: Readonly<Record<string, string>> = {},
  today: string = localDay(),
  /** Its text as rich text, imported (6.10b); a line to start from when left out. */
  body: string = t("blog.firstPost.text"),
): void {
  const collection = collectionById(draft, collectionId);
  if (collection === undefined) return;
  draft.pages[id] = {
    id,
    kind: "page",
    slug: pageSlugFor(draft, title, collection.folder),
    folder: collection.folder,
    title,
    collection: collectionId,
    entry: { date: today, ...entry },
    settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
    doc: {
      root: { props: {} },
      content: [
        {
          type: "Section",
          props: {
            id: newId("node"),
            contentWidth: "narrow",
            content: [{ type: "Text", props: { id: newId("node"), text: body } }],
          },
        },
      ],
    },
  };
  const last = draft.pageOrder.at(-1);
  const beforeNotFound = last !== undefined && draft.pages[last]?.kind === "not-found";
  draft.pageOrder.splice(beforeNotFound ? -1 : draft.pageOrder.length, 0, id);
}

/**
 * Adds a Blog to `draft` (an undo step's), as collection `collectionId` from the Blog preset in a
 * folder no other has (`blog`), with a first post `postId` to show it, and to the menu.
 */
export function insertBlog(
  draft: SiteDoc,
  collectionId: CollectionId,
  postId: PageId,
  today: string = localDay(),
): void {
  draft.collections[collectionId] = newCollection({
    id: collectionId,
    preset: "blog",
    name: t("blog.name"),
    folder: freeCollectionFolder(draft, "blog"),
    labels: {
      date: t("blog.field.date"),
      summary: t("blog.field.summary"),
      picture: t("blog.field.picture"),
      tags: t("blog.field.tags"),
    },
    design: blogDesign(draft.homePageId),
  });
  insertPost(
    draft,
    collectionId,
    postId,
    t("blog.firstPost.title"),
    { summary: t("blog.firstPost.summary") },
    today,
  );
  // The Blog in the menu, linking to its own page (#940): after the pages in a menu that follows
  // them, at the end of an edited one.
  draft.menu = syncMenuWithPages(draft, undefined, collectionId);
}

/**
 * *Add Page › Blog*: adds a Blog and its first post, and shows the post. One undo step ("Added a
 * blog"). Returns the post's id.
 */
export function addBlog(session: PagesSession): PageId {
  const collectionId = newId("collection");
  const postId = newId("page");
  editShowing(session, "insert", t("blog.history.addedBlog"), postId, (draft) =>
    insertBlog(draft, collectionId, postId),
  );
  return postId;
}

/**
 * *New Post* in the Blog's group: adds a post to collection `collectionId`, dated today, and shows
 * it. One undo step ("Added post “New post”"). Returns its id, or null for a Blog there isn't or
 * an empty name.
 */
export function addPost(
  session: PagesSession,
  collectionId: CollectionId,
  name: string = t("blog.newPostTitle"),
): PageId | null {
  const title = pageTitle(name);
  if (
    title === "" ||
    collectionById(session.history.document.getState(), collectionId) === undefined
  ) {
    return null;
  }
  const id = newId("page");
  editShowing(session, "insert", t("history.added", { item: postItem(title) }), id, (draft) =>
    insertPost(draft, collectionId, id, title),
  );
  return id;
}

/** A Blog's name as typed: trimmed, and no longer than a name can be. */
const blogName = (name: string) => name.trim().slice(0, COLLECTION_NAME_MAX).trim();

/**
 * The folder Blog `collectionId`'s posts would move to if it were called `name` (#937): its name as
 * a folder (`news`), or the next free one (`news-2`) when another Blog or ordinary pages are there.
 */
export function blogFolderFor(site: SiteDoc, collectionId: CollectionId, name: string): string {
  return freeCollectionFolder(site, slugify(blogName(name)), collectionId);
}

/** Whether calling Blog `collectionId` `name` would give its posts another folder (#937). */
export function renameMovesBlog(site: SiteDoc, collectionId: CollectionId, name: string): boolean {
  const collection = collectionById(site, collectionId);
  return (
    collection !== undefined &&
    blogName(name) !== "" &&
    blogFolderFor(site, collectionId, name) !== collection.folder
  );
}

/**
 * Renames Blog `collectionId` to `name` (#937): its group in the Pages panel, the design's banner
 * and undo labels. With `moveFolder`, its posts move to the folder its new name gives
 * ({@link blogFolderFor}), its posts' old addresses kept working when `keepOldAddresses` (#862), as
 * once the site has been published, and its own pages' too: its list's and its tags' (#942), by the
 * folder it remembers. One undo step ("Renamed blog “News”").
 */
export function renameBlog(
  session: PagesSession,
  collectionId: CollectionId,
  name: string,
  moveFolder: boolean,
  keepOldAddresses: boolean,
): void {
  const site = session.history.document.getState();
  const collection = collectionById(site, collectionId);
  const newName = blogName(name);
  if (collection === undefined || newName === "") return;
  const folder = moveFolder ? blogFolderFor(site, collectionId, newName) : collection.folder;
  if (newName === collection.name && folder === collection.folder) return;
  session.edit("props", t("blog.history.renamed", { name: newName }), (draft) => {
    const blog = collectionById(draft, collectionId);
    if (blog === undefined) return;
    renameListItems(draft, collectionId, blog.name, newName);
    blog.name = newName;
    // A menu that follows the pages shows the Blog by its new name (#940).
    draft.menu = syncMenuWithPages(draft);
    if (folder === blog.folder) return;
    const former = [
      ...(blog.formerFolders ?? []),
      ...(keepOldAddresses ? [blog.folder] : []),
    ].filter((each, at, all) => each !== folder && all.indexOf(each) === at);
    if (former.length === 0) delete blog.formerFolders;
    else blog.formerFolders = former.slice(-COLLECTION_FORMER_FOLDERS_MAX);
    changingAddresses(draft, keepOldAddresses, () => {
      blog.folder = folder;
      for (const page of Object.values(draft.pages)) {
        if (page.collection === collectionId) page.folder = folder;
      }
    });
  });
}

/**
 * The menu items of `draft` linking to Blog `collectionId`'s own page that show its name, `from`,
 * showing `to` instead (#940). An item the person named otherwise keeps its own name.
 */
function renameListItems(draft: SiteDoc, collectionId: CollectionId, from: string, to: string) {
  for (const item of draft.menu.items.flatMap((each) =>
    each.kind === "group" ? [each, ...each.children] : [each],
  )) {
    if (
      item.kind === "link" &&
      item.link.kind === "list" &&
      item.link.collectionId === collectionId &&
      item.label === from
    ) {
      item.label = to;
    }
  }
}

/** Whether Blog `collectionId` can be deleted: it has no posts (#937). */
export function canDeleteBlog(site: SiteDoc, collectionId: CollectionId): boolean {
  return (
    collectionById(site, collectionId) !== undefined &&
    collectionItems(site, collectionId).length === 0
  );
}

/** Deletes Blog `collectionId`, which has no posts, and its design. One undo step (#937). */
export function deleteBlog(session: PagesSession, collectionId: CollectionId): void {
  const site = session.history.document.getState();
  const collection = collectionById(site, collectionId);
  if (collection === undefined || !canDeleteBlog(site, collectionId)) return;
  session.edit(
    "remove",
    t("history.deleted", { item: t("blog.blogItem", { name: collection.name }) }),
    (draft) => {
      delete draft.collections[collectionId];
      // Its item in the menu goes with it, as a deleted page's does (#940).
      draft.menu = syncMenuWithPages(draft);
    },
  );
}
