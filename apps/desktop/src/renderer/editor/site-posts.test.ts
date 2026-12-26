import type { PageEntry, SiteDoc } from "@webforge/model";
import { siteCollectionsOf } from "@webforge/model";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addBlog, addPost } from "../site/index.js";
import { editPage, sessionWith } from "../testing/fixtures.js";
import { sitePosts, sitePostsOf } from "./site-posts.js";

// Counted, to hold that readers share one list.
vi.mock("@webforge/model", async (importOriginal) => {
  const model = await importOriginal<typeof import("@webforge/model")>();
  return { ...model, siteCollectionsOf: vi.fn(model.siteCollectionsOf) };
});

beforeEach(() => {
  vi.mocked(siteCollectionsOf).mockClear();
});

/** A site with a Blog, and an edit of its first post. */
function withBlog() {
  const session = sessionWith();
  const postId = addBlog(session);
  const editPost = (change: (post: PageEntry) => void) => editPage(session, postId, change);
  return { session, postId, editPost };
}

const titles = (posts: ReturnType<ReturnType<typeof sitePosts>>) =>
  posts?.()?.items.map((item) => item.values.title);

describe("sitePosts (#2856)", () => {
  it("gives none for a site with no Blog, and the posts once it has one", () => {
    const session = sessionWith();
    const now = sitePostsOf(session);
    expect(now()).toBeUndefined();

    addBlog(session);
    expect(titles(now())).toEqual([{ kind: "text", text: "Our first post" }]);
    session.history.undo();
    expect(now()).toBeUndefined();
  });

  it("gives the same function until what a list shows changes", () => {
    const { session, editPost } = withBlog();
    const now = sitePostsOf(session);
    const first = now();
    editPost((post) => {
      post.doc.content = [];
    });
    session.edit("props", "Edited", (draft) => {
      draft.settings.general.name = "Rosa's Bakery";
    });
    expect(now()).toBe(first);

    editPost((post) => {
      post.title = "Spring";
    });
    const renamed = now();
    expect(renamed).not.toBe(first);
    expect(titles(renamed)).toEqual([{ kind: "text", text: "Spring" }]);

    const [blog] = Object.values(session.history.document.getState().collections);
    if (blog === undefined) throw new Error("no blog");
    const added = addPost(session, blog.id);
    const two = now();
    expect(two?.(blog.id)?.items).toHaveLength(2);
    expect(two?.("nothing")).toBeUndefined();

    session.edit("props", "Deleted", (draft) => {
      if (added === null) return;
      delete draft.pages[added];
      draft.pageOrder = draft.pageOrder.filter((id) => id !== added);
    });
    expect(now()).not.toBe(two);
    expect(now()?.()?.items).toHaveLength(1);
  });

  it("follows two posts of one day that swap places in the Pages panel's order", () => {
    const { session, postId } = withBlog();
    const now = sitePostsOf(session);
    const [blog] = Object.values(session.history.document.getState().collections);
    if (blog === undefined) throw new Error("no blog");
    const added = addPost(session, blog.id);
    const ids = () => now()?.()?.items.map((item) => item.pageId);
    expect(ids()).toEqual([postId, added]);

    session.edit("props", "Moved", (draft) => {
      draft.pageOrder.reverse();
    });
    expect(ids()).toEqual([added, postId]);
  });

  it("works the lists out once for everything that reads a session's posts", () => {
    const { session, editPost } = withBlog();
    const canvas = sitePostsOf(session);
    const preview = sitePostsOf(session);
    canvas();
    vi.mocked(siteCollectionsOf).mockClear();

    editPost((post) => {
      post.title = "Spring";
    });
    expect(preview()).toBe(canvas());
    expect(siteCollectionsOf).toHaveBeenCalledOnce();

    // Another session's are its own.
    expect(sitePostsOf(sessionWith())()).toBeUndefined();
  });

  it("reads the site it is given", () => {
    const { session } = withBlog();
    const site: SiteDoc = session.history.document.getState();
    expect(titles(sitePosts(() => site)())).toHaveLength(1);
  });
});
