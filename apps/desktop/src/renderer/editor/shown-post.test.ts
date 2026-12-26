import type { PageEntry, SiteDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { addBlog } from "../site/blog-actions.js";
import { sessionWith } from "../testing/fixtures.js";
import { shownPostOf } from "./shown-post.js";

/** A site showing its Blog's first post, with its web address, and ways to edit both. */
function onPost() {
  const session = sessionWith();
  const home = session.ui.getState().pageId;
  const postId = addBlog(session);
  const edit = (change: (draft: SiteDoc) => void) => session.edit("props", "Edited", change);
  const editPost = (change: (post: PageEntry) => void) =>
    edit((draft) => {
      const post = draft.pages[postId];
      if (post !== undefined) change(post);
    });
  edit((draft) => {
    draft.settings.address.url = "https://rosasbakery.co.uk/";
  });
  return { session, home, postId, edit, editPost, now: shownPostOf(session) };
}

describe("shownPostOf (#2904)", () => {
  it("gives the post shown: its fields, their labels and its address on the web", () => {
    const { now } = onPost();
    expect(now()?.values.title).toEqual({ kind: "text", text: "Our first post" });
    expect(now()?.values.tags).toBeUndefined();
    expect(now()?.labels).toMatchObject({ title: "Title", date: "Date", tags: "Tags" });
    expect(now()?.address).toMatch(/^https:\/\/rosasbakery\.co\.uk\/blog\/.+\.html$/);
  });

  it("gives none on a page that isn't a post, and the post again once it is shown", () => {
    const { session, home, postId, now } = onPost();
    session.showPage(home);
    expect(now()).toBeUndefined();
    session.showPage(postId);
    expect(now()?.values.title).toEqual({ kind: "text", text: "Our first post" });
  });

  it("gives the same object for an edit that changes nothing it shows", () => {
    const { home, edit, editPost, now } = onPost();
    const first = now();
    // The post's own text, another page, and another setting.
    editPost((post) => {
      post.doc.content = [];
    });
    edit((draft) => {
      const page = draft.pages[home];
      if (page !== undefined) page.title = "Welcome";
      draft.settings.general.name = "Rosa's Bakery";
    });
    expect(now()).toBe(first);
  });

  it("gives another once its title, tags or address change, or the site's web address", () => {
    const { edit, editPost, now } = onPost();
    const changes: readonly [() => void, () => unknown, unknown][] = [
      [
        () =>
          editPost((post) => {
            post.title = "Spring";
          }),
        () => now()?.values.title,
        { kind: "text", text: "Spring" },
      ],
      [
        () =>
          editPost((post) => {
            post.entry = { ...post.entry, tags: "News" };
          }),
        () => now()?.values.tags,
        { kind: "tags", tags: [{ name: "News", path: "blog/tag/news" }] },
      ],
      [
        () =>
          editPost((post) => {
            post.slug = "spring";
          }),
        () => now()?.address,
        "https://rosasbakery.co.uk/blog/spring.html",
      ],
      [
        () =>
          edit((draft) => {
            draft.settings.address.url = "";
          }),
        () => now()?.address,
        undefined,
      ],
    ];
    for (const [change, read, value] of changes) {
      const before = now();
      change();
      expect(now()).not.toBe(before);
      expect(read()).toEqual(value);
    }
  });
});
