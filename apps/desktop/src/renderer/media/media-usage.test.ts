import {
  type CollectionId,
  type MediaId,
  type MenuItemId,
  type NodeDoc,
  type PageEntry,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { settingsWithPictures, testComponent } from "@webforge/model/testing";
import { siteLibrary, withStoredComponents } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { filesPlacedIn, mediaUsage, unplacedSharedUsage } from "./media-usage.js";

const hero = (id: string, mediaId: string, more: Record<string, unknown> = {}): NodeDoc => ({
  type: "Hero",
  props: { id, title: "Fresh bread", image: { mediaId }, ...more },
});

/** The starter site plus pages "about" and "shop", each with `content`. */
function siteWith(pages: Record<string, NodeDoc[]>): SiteDoc {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  for (const [slug, content] of Object.entries(pages)) {
    const id = `page-${slug}` as PageId;
    const page: PageEntry = {
      ...structuredClone(home),
      id,
      slug,
      title: slug,
      doc: { root: { props: {} }, content },
    };
    site.pages[id] = page;
    site.pageOrder.push(id);
  }
  return site;
}

describe("mediaUsage", () => {
  it("counts each page that places an image once, hidden elements and slots included", () => {
    const site = siteWith({
      about: [hero("a", "shop"), hero("b", "shop")],
      shop: [
        {
          type: "Section",
          props: { id: "s", content: [hero("c", "shop", { hidden: true }), hero("d", "cakes")] },
        },
      ],
    });

    const usage = mediaUsage(site, siteLibrary);

    expect(usage.get("shop")).toBe(2);
    expect(usage.get("cakes")).toBe(1);
    expect(usage.get("unused")).toBeUndefined();
  });

  // Counted as unused, a picture may be removed (#1991).
  it("counts a feature's image kept in a layout that doesn't draw it, so Delete asks (#1635)", () => {
    const items = [{ type: "Feature", props: { id: "one", image: { mediaId: "kept" } } }];
    const site = siteWith({
      about: [{ type: "Features", props: { id: "features", variant: "cards", items } } as NodeDoc],
    });

    expect(mediaUsage(site, siteLibrary).get("kept")).toBe(1);
  });

  it("counts an image in an array that holds other things too", () => {
    const site = siteWith({
      about: [{ type: "Section", props: { id: "m", content: [hero("e", "odd"), "x"] } }],
    });

    expect(mediaUsage(site, siteLibrary).get("odd")).toBe(1);
  });

  it("counts a Header or Footer image on every page that shows it, and share images", () => {
    const site = siteWith({ about: [], shop: [] });
    site.layout.footer = [hero("f", "logo")];
    const shop = site.pages["page-shop" as PageId];
    const about = site.pages["page-about" as PageId];
    if (shop === undefined || about === undefined) throw new Error("missing pages");
    shop.settings.hideFooter = true;
    about.settings.shareImage = "cakes" as MediaId;

    const usage = mediaUsage(site, siteLibrary);

    // The home page, the "Page not found" page and "about"; "shop" hides the Footer.
    expect(usage.get("logo")).toBe(site.pageOrder.length - 1);
    expect(usage.get("cakes")).toBe(1);
  });

  it("counts every picture Site Settings hold, and files the menu links to, on every page", () => {
    const site = siteWith({ about: [] });
    // Found in the schema, so a field added later is covered: the logo for dark backgrounds was
    // missed, and its picture deleted without a question (#2948).
    const { settings, pictures } = settingsWithPictures(site.settings);
    site.settings = settings;
    site.menu.items.push({
      id: "group" as MenuItemId,
      kind: "group",
      hidden: false,
      label: "More",
      children: [
        {
          id: "prices" as MenuItemId,
          kind: "link",
          hidden: true,
          label: "Prices",
          link: { kind: "file", mediaId: "prices" as MediaId },
        },
      ],
    });

    const usage = mediaUsage(site, siteLibrary);

    for (const id of [...Object.values(pictures), "prices"]) {
      expect(usage.get(id), id).toBe(site.pageOrder.length);
    }
  });

  it("counts every file in a list's items, those past the most a page draws too (#2942)", () => {
    const rows = {
      kind: "list",
      label: "Rows",
      itemLabel: "Row",
      fields: {
        photo: { kind: "media", label: "Photo" },
        more: { kind: "link", label: "More" },
        bio: { kind: "richtext", label: "Bio" },
      },
      defaults: {},
    } as const;
    const own = testComponent("teamcards0000000", { fields: { rows }, defaults: {} });
    const library = withStoredComponents(siteLibrary, [own]);
    const items = Array.from({ length: 101 }, (_, id) => ({ id: String(id) }));
    items[100] = {
      id: "last",
      photo: { mediaId: "photo" },
      more: { kind: "file", mediaId: "menu" },
      bio: '<p><a href="webforge:file/prices">Prices</a></p>',
    } as never;
    const team = { type: own.type, props: { id: "team", rows: items as never } };

    // What a copy of it takes to another site with it is these too.
    expect(filesPlacedIn([team], library)).toEqual(new Set(["photo", "menu", "prices"]));
    const usage = mediaUsage(siteWith({ about: [team] }), library);
    for (const file of ["photo", "menu", "prices"]) expect(usage.get(file), file).toBe(1);
  });

  it("ignores values that aren't image placements", () => {
    const site = siteWith({
      about: [{ type: "Hero", props: { id: "x", title: "shop", image: "shop" } }],
    });

    expect(mediaUsage(site, siteLibrary).get("shop")).toBeUndefined();
  });

  it("counts each page that links to a document in a link field or rich text (1.28)", () => {
    const site = siteWith({
      about: [
        { type: "Hero", props: { id: "a", buttonLink: { kind: "file", mediaId: "prices" } } },
      ],
      menu: [
        { type: "Text", props: { id: "t", text: '<p><a href="webforge:file/prices">x</a></p>' } },
      ],
      shop: [
        { type: "Hero", props: { id: "b", buttonLink: { kind: "url", href: "https://a.b" } } },
      ],
    });

    expect(mediaUsage(site, siteLibrary).get("prices")).toBe(2);
  });

  // Kept as it was, its pictures and files may never be removed as unused (#2158).
  it("counts the files of an item of a component the list lacks, whatever its fields are", () => {
    const site = siteWith({
      about: [
        {
          type: "MadeUpGallery",
          props: {
            id: "g",
            cover: { mediaId: "cover" },
            leaflet: { kind: "file", mediaId: "leaflet" },
            caption: '<p><a href="webforge:file/prices">Prices</a></p>',
            photos: [{ mediaId: "one" }, { mediaId: "two" }],
            // A newer version's shapes: a picture in a list item, and one with a key of its own.
            slides: [{ title: "Bread", picture: { mediaId: "slide" } }],
            // An element in a list item, which no slot holds (#2791).
            tabs: [{ title: "Cakes", panel: hero("in-tab", "in-tab") }],
            banner: { mediaId: "banner", focus: "top" },
            content: [hero("inside", "inside")],
          },
        },
      ],
    });

    const usage = mediaUsage(site, siteLibrary);

    for (const id of [
      "cover",
      "leaflet",
      "prices",
      "one",
      "two",
      "slide",
      "banner",
      "in-tab",
      "inside",
    ]) {
      expect(usage.get(id)).toBe(1);
    }
  });

  it("counts a shared section's image and document on each page with a copy of it (F-ED-23)", () => {
    const copy = (id: string): NodeDoc => ({
      type: SHARED_COPY_TYPE,
      props: { id, sharedSectionId: "hours" as SharedSectionId },
    });
    const site = siteWith({ about: [copy("c1")], shop: [copy("c2")] });
    site.sharedSections = {
      ["hours" as SharedSectionId]: {
        id: "hours" as SharedSectionId,
        name: "Opening hours",
        section: hero("hours-hero", "shop-photo", {
          buttonLink: { kind: "file", mediaId: "timetable" },
        }),
      },
    };

    const usage = mediaUsage(site, siteLibrary);

    expect(usage.get("shop-photo")).toBe(2);
    expect(usage.get("timetable")).toBe(2);
  });

  it("names the shared sections no page has a copy of that use an item (F-ED-23)", () => {
    const shared = (id: string, name: string, mediaId: string) => ({
      [id]: { id: id as SharedSectionId, name, section: hero(`${id}-hero`, mediaId) },
    });
    const site = siteWith({
      about: [
        // Hidden in Layers, but still on the page: counted there, not as unplaced.
        { type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: "hours", hidden: true } },
      ],
    });
    site.sharedSections = {
      ...shared("hours", "Opening hours", "shop-photo"),
      ...shared("team", "Team", "team-photo"),
      ...shared("offer", "Weekly offer", "team-photo"),
    };

    const unplaced = unplacedSharedUsage(site, siteLibrary);

    expect(unplaced.get("team-photo")).toEqual(["Team", "Weekly offer"]);
    expect(unplaced.has("shop-photo")).toBe(false);
    expect(mediaUsage(site, siteLibrary).get("shop-photo")).toBe(1);
  });
});

describe("mediaUsage with a Blog (6.10a)", () => {
  it("counts a post's picture, and a picture in its Blog design, on each post", () => {
    const site = starterSite();
    const blog = "blog" as CollectionId;
    site.collections[blog] = {
      id: blog,
      preset: "blog",
      name: "Blog",
      folder: "blog",
      fields: [{ name: "picture", label: "Picture", kind: "image" }],
      design: {
        before: [],
        after: [{ type: "Image", props: { id: "logo", image: { mediaId: "logo" } } }],
      },
    };
    for (const [id, entry] of [
      ["spring", { picture: "photo" }],
      ["summer", {}],
    ] as const) {
      site.pages[id as PageId] = {
        id: id as PageId,
        kind: "page",
        slug: id,
        folder: "blog",
        title: id,
        collection: blog,
        entry,
        settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
        doc: { root: { props: {} }, content: [] },
      };
      site.pageOrder.push(id as PageId);
    }

    const usage = mediaUsage(site, siteLibrary);
    expect(usage.get("photo")).toBe(1);
    expect(usage.get("logo")).toBe(2);
  });
});
