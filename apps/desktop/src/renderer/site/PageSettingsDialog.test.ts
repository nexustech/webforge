import { simpleModeCodes } from "@webforge/editor-ui/simple-mode";
import {
  type CollectionId,
  PAGE_DESCRIPTION_MAX,
  PAGE_SLUG_MAX,
  PAGE_TITLE_MAX,
  type PageId,
} from "@webforge/model";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { insertBlog } from "./blog-actions.js";
import { pageSettingsSpec } from "./PageSettingsDialog.js";

describe("Page Settings checked by the model (2.21, decision 5)", () => {
  it("saves every page the dialog could save before: any title, file name and description", () => {
    const site = starterSite();
    const page = Object.values(site.pages).find((each) => each.id !== site.homePageId);
    if (page === undefined) throw new Error("No page to set");
    const spec = pageSettingsSpec(site, page, true);
    fc.assert(
      fc.property(
        // What the fields let through: a title that isn't blank, within the inputs' limits.
        fc
          .string({ minLength: 1, maxLength: PAGE_TITLE_MAX })
          .filter((title) => title.trim() !== ""),
        fc.string({ maxLength: PAGE_SLUG_MAX }),
        fc.string({ maxLength: PAGE_DESCRIPTION_MAX }),
        fc.boolean(),
        (title, slug, description, hidden) => {
          const result = spec.schema["~standard"].validate(
            spec.toModel({
              title,
              slug,
              description,
              shareImage: undefined,
              hideHeader: hidden,
              hideFooter: !hidden,
              hideFromNavigation: hidden,
              hideBackToTop: hidden,
              hideFromSearch: false,
              privacy: hidden,
              draft: hidden,
            }),
          );
          expect(result).not.toBeInstanceOf(Promise);
          expect("issues" in result ? result.issues : undefined).toBeUndefined();
        },
      ),
    );
  });

  it("says a blank title can't be saved, in the editor's words", () => {
    const site = starterSite();
    const page = Object.values(site.pages).find((each) => each.id !== site.homePageId);
    if (page === undefined) throw new Error("No page to set");
    const spec = pageSettingsSpec(site, page, true);
    const result = spec.schema["~standard"].validate(
      spec.toModel({
        title: "  ",
        slug: "",
        description: "",
        shareImage: undefined,
        hideHeader: false,
        hideFooter: false,
        hideFromNavigation: false,
        hideBackToTop: false,
        hideFromSearch: false,
        privacy: false,
        draft: false,
      }),
    );
    expect("issues" in result ? result.issues : []).toEqual([
      expect.objectContaining({ path: ["title"], message: "Fill in this field." }),
    ]);
  });
});

describe("Page Settings for a post (6.10a)", () => {
  it("shows the post's Date, Summary, Picture and Tags after its title, and saves them as its entry", () => {
    const site = starterSite();
    insertBlog(site, "blog" as CollectionId, "post" as PageId, "2026-11-10");
    const post = site.pages["post" as PageId];
    if (post === undefined) throw new Error("no post");
    const spec = pageSettingsSpec(site, post, true);
    const values = {
      title: "Spring",
      slug: "",
      description: "",
      shareImage: undefined,
      hideHeader: false,
      hideFooter: false,
      hideFromNavigation: false,
      hideBackToTop: false,
      hideFromSearch: false,
      privacy: false,
      draft: false,
      "item.date": "2026-12-01",
      "item.summary": "  Open  ",
      "item.picture": undefined,
      "item.tags": " News, Opening times ",
    };
    const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;

    expect(fields.slice(0, 5).map((field) => [field.name, field.label])).toEqual([
      ["title", "Title"],
      ["item.date", "Date"],
      ["item.summary", "Summary"],
      ["item.picture", "Picture"],
      ["item.tags", "Tags"],
    ]);
    // A post's Blog lists it: it has no navigation toggle of its own.
    expect(fields.some((field) => field.name === "hideFromNavigation")).toBe(false);
    const result = spec.schema["~standard"].validate(spec.toModel(values));
    expect("value" in result ? result.value.entry : undefined).toEqual({
      date: "2026-12-01",
      summary: "Open",
      picture: "",
      tags: "News, Opening times",
    });
  });
});

describe("Page Settings' tabs (#1443)", () => {
  /** Each field's name and tab, in order, for `page` of `site`. */
  const tabsOf = (site: ReturnType<typeof starterSite>, pageId: PageId) => {
    const page = site.pages[pageId];
    if (page === undefined) throw new Error("no page");
    const spec = pageSettingsSpec(site, page, true);
    const values = {
      title: "Spring",
      slug: "",
      description: "",
      shareImage: undefined,
      hideHeader: false,
      hideFooter: false,
      hideFromNavigation: false,
      hideBackToTop: false,
      hideFromSearch: false,
      privacy: false,
      draft: false,
    };
    const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
    return { spec, fields: fields.map((field) => [field.name, field.group]) };
  };

  it("are Settings' own sections: General, Search engines and Social & sharing", () => {
    const site = starterSite();
    const { spec } = tabsOf(site, site.homePageId);
    expect(spec.groups?.map((group) => [group.id, group.label])).toEqual([
      ["general", "General"],
      ["search", "Search engines"],
      ["social", "Social & sharing"],
    ]);
  });

  it("put the page's name, file and what it leaves out on General, in order", () => {
    const site = starterSite();
    // An ordinary page: every toggle (the Home page has no Draft or Hide in menu).
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    const about = {
      ...structuredClone(home),
      id: "about" as PageId,
      slug: "about",
      title: "About",
    };
    site.pages[about.id] = about;
    site.pageOrder.push(about.id);
    expect(tabsOf(site, about.id).fields).toEqual([
      ["title", "general"],
      ["slug", "general"],
      ["description", "search"],
      ["shareImage", "social"],
      ["draft", "general"],
      ["hideHeader", "general"],
      ["hideFooter", "general"],
      ["hideFromNavigation", "general"],
      ["hideFromSearch", "search"],
      ["privacy", "general"],
    ]);
  });

  it("put a post's own fields on General, after its title", () => {
    const site = starterSite();
    insertBlog(site, "blog" as CollectionId, "post" as PageId, "2026-11-10");
    const general = tabsOf(site, "post" as PageId)
      .fields.filter(([, group]) => group === "general")
      .map(([name]) => name);
    expect(general.slice(0, 5)).toEqual([
      "title",
      "item.date",
      "item.summary",
      "item.picture",
      "item.tags",
    ]);
  });
});

describe("Page Settings in Simple mode (#1738)", () => {
  const values = {
    title: "About",
    slug: "about",
    description: "",
    shareImage: undefined,
    hideHeader: false,
    hideFooter: false,
    hideFromNavigation: false,
    hideBackToTop: false,
    hideFromSearch: false,
    privacy: false,
    draft: false,
  };
  /** Every word `page`'s fields show at `advanced`'s level: labels, and help or why it's off. */
  const wordsOf = (site: ReturnType<typeof starterSite>, pageId: PageId, advanced: boolean) => {
    const page = site.pages[pageId];
    if (page === undefined) throw new Error("no page");
    const spec = pageSettingsSpec(site, page, advanced);
    const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
    return {
      names: fields.map((field) => field.name),
      words: fields.flatMap((field) =>
        [field.label, field.disabledReason ?? ("help" in field ? field.help : undefined)].filter(
          (each): each is string => typeof each === "string",
        ),
      ),
    };
  };

  /** The starter site with an ordinary page, About, beside its Home page and "Page not found". */
  const withAbout = () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    const about = {
      ...structuredClone(home),
      id: "about" as PageId,
      slug: "about",
      title: "About",
    };
    site.pages[about.id] = about;
    site.pageOrder.push(about.id);
    return { site, about };
  };

  it("leaves out the file name and the protocols, which Advanced mode shows", () => {
    const { site, about } = withAbout();
    const notFound = Object.values(site.pages).find((each) => each.kind === "not-found");
    if (notFound === undefined) throw new Error("No 'Page not found'");
    for (const pageId of [site.homePageId, about.id, notFound.id]) {
      const simple = wordsOf(site, pageId, false);
      expect(simple.names).not.toContain("slug");
      expect(simpleModeCodes(simple.words)).toEqual([]);
    }
    // Advanced mode shows both: the Home page's fixed file, a page's file and the FTP sentence.
    expect(simpleModeCodes(wordsOf(site, site.homePageId, true).words)).toEqual([
      "The Home page is always index.html.",
      expect.stringContaining("FTP or SFTP"),
    ]);
    expect(simpleModeCodes(wordsOf(site, about.id, true).words)).toEqual([
      `File name: ${about.slug}.html`,
      expect.stringContaining("FTP or SFTP"),
    ]);
  });

  // The page's file then follows its title, as a rename's does (page-actions.test.ts).
  it("sends the page's file as it is when saved", () => {
    const { site, about } = withAbout();
    const spec = pageSettingsSpec(site, about, false);
    const result = spec.schema["~standard"].validate(spec.toModel({ ...values, slug: about.slug }));
    expect("value" in result ? result.value.slug : undefined).toBe(about.slug);
  });
});
