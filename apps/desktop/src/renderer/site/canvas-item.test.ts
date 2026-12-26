import { createFakeEngine } from "@webforge/test-utils/renderer";
import { isValidElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { addBlog } from "./blog-actions.js";
import { connectCanvasItem } from "./canvas-item.js";

describe("connectCanvasItem (6.10a)", () => {
  it("gives the canvas the post shown, again only when what it shows changes", () => {
    const session = sessionWith();
    const engine = createFakeEngine();
    const home = session.ui.getState().pageId;
    connectCanvasItem(engine, session);
    // Not a post: bound elements show their own text.
    expect(engine.setItem).toHaveBeenLastCalledWith({});

    const postId = addBlog(session);
    const shown = vi.mocked(engine.setItem).mock.lastCall?.[0];
    expect(shown?.item?.("title")).toEqual({ kind: "text", text: "Our first post" });
    expect(shown?.item?.("picture")).toBeUndefined();
    expect(shown?.item?.("toString")).toBeUndefined();
    expect(isValidElement(shown?.emptyItem?.("picture"))).toBe(true);
    const calls = vi.mocked(engine.setItem).mock.calls.length;

    // An edit that leaves the post's fields as they were draws nothing again.
    session.edit("props", "Edited", (draft) => {
      const post = draft.pages[postId];
      if (post !== undefined) post.doc.content = [];
    });
    expect(vi.mocked(engine.setItem).mock.calls.length).toBe(calls);

    session.edit("props", "Renamed", (draft) => {
      const post = draft.pages[postId];
      if (post !== undefined) post.title = "Spring";
    });
    expect(vi.mocked(engine.setItem).mock.lastCall?.[0].item?.("title")).toEqual({
      kind: "text",
      text: "Spring",
    });

    session.showPage(home);
    expect(engine.setItem).toHaveBeenLastCalledWith({});
  });

  it("tells the canvas once that the page shown isn't a post, and not at each edit there (#2904)", () => {
    const session = sessionWith();
    const engine = createFakeEngine();
    connectCanvasItem(engine, session);
    expect(vi.mocked(engine.setItem).mock.calls).toEqual([[{}]]);

    session.edit("props", "Renamed", (draft) => {
      const page = draft.pages[draft.homePageId];
      if (page !== undefined) page.title = "Welcome";
    });
    expect(engine.setItem).toHaveBeenCalledOnce();
  });

  it("gives the post's address on the web once the site has its web address (6.17b)", () => {
    const session = sessionWith();
    const engine = createFakeEngine();
    connectCanvasItem(engine, session);
    const postId = addBlog(session);
    const last = () => vi.mocked(engine.setItem).mock.lastCall?.[0];
    // No web address, so none to share.
    expect(last()?.pageAddress).toBeUndefined();

    session.edit("props", "Web address", (draft) => {
      draft.settings.address.url = "https://rosasbakery.co.uk/";
    });
    const slug = session.history.document.getState().pages[postId]?.slug;
    expect(last()?.pageAddress).toBe(`https://rosasbakery.co.uk/blog/${slug}.html`);
    expect(last()?.item?.("title")).toEqual({ kind: "text", text: "Our first post" });

    // Its address follows its name.
    session.edit("props", "Moved", (draft) => {
      const post = draft.pages[postId];
      if (post !== undefined) post.slug = "spring";
    });
    expect(last()?.pageAddress).toBe("https://rosasbakery.co.uk/blog/spring.html");
  });
});
