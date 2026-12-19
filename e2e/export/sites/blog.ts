import { expect } from "@playwright/test";
import type { CollectionId, MediaId, MenuItemId, NodeDoc } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * The fixture's pages with a Blog's post (6.10a).
 */
export const BLOG_SITE: FixtureSite = {
  title: "export a site with a Blog's post, its own pages and its feed (6.10a, 6.10b)",
  dir: siteDir("blog"),
  async build() {
    const sample = sampleSite();
    // A post as siteToSnapshot gives it: the Blog's design around its own text, its fields'
    // values, in the Blog's folder; the sample's menu doesn't list it. With a web address, so the
    // Blog's feed is written, and the Blog's posts, so its own pages are (6.10b).
    const values = {
      title: { kind: "text", text: "Spring opening" },
      date: { kind: "date", date: "2026-11-10" },
      summary: { kind: "text", text: "Doors open at nine." },
      picture: { kind: "image", mediaId: "hero-photo" as MediaId },
      tags: { kind: "tags", tags: [{ name: "Opening times", path: "blog/tag/opening-times" }] },
    } as const;
    const element = (type: string, id: string, props: Record<string, unknown>): NodeDoc => ({
      type,
      props: { id, ...props },
    });
    const section = (id: string, content: NodeDoc[]) =>
      element("Section", id, { contentWidth: "narrow", content });
    const pages = await exportThroughPipeline(
      {
        ...sample,
        documents: [],
        settings: { ...sample.settings, "address.url": "https://rosas.example" },
        // The menu links to the Blog's own page (#940).
        menu: {
          follows: "custom",
          items: [
            ...(sample.menu?.items ?? []),
            {
              id: "menu-blog" as MenuItemId,
              kind: "link",
              label: "News",
              link: { kind: "list", collectionId: "blog" as CollectionId },
              hidden: false,
            },
          ],
        },
        collections: [
          {
            id: "blog",
            name: "Blog",
            folder: "blog",
            items: [{ pageId: "spring", path: "blog/spring-opening", values }],
          },
        ],
        pages: [
          ...sample.pages,
          {
            id: "spring",
            path: "blog/spring-opening",
            title: "Spring opening",
            shareImage: "hero-photo",
            item: { values },
            doc: {
              root: { props: {} },
              content: [
                section("post-top", [
                  element("Heading", "post-title", {
                    text: "Post title",
                    size: "large",
                    bindings: { text: "item.title" },
                  }),
                  element("Text", "post-date", {
                    text: "<p>Date</p>",
                    bindings: { text: "item.date" },
                  }),
                  element("Image", "post-picture", { bindings: { image: "item.picture" } }),
                ]),
                section("post-body", [
                  element("Text", "post-text", { text: "<p>We open on Saturday.</p>" }),
                ]),
                section("post-end", [
                  element("PostTags", "post-tags", {}),
                  element("ShareButtons", "post-share", {}),
                  element("Button", "post-home", {
                    label: "Back to Home",
                    link: { kind: "page", pageId: sample.pages[0]?.id ?? "" },
                  }),
                ]),
              ],
            },
          },
        ],
      },
      BLOG_SITE.dir,
    );
    expect(pages).toEqual(
      expect.arrayContaining([
        "blog/spring-opening.html",
        "blog/index.html",
        "blog/tag/opening-times.html",
      ]),
    );
  },
};
