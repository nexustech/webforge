import {
  type CollectionId,
  createSite,
  type MediaId,
  type MediaMeta,
  type PageId,
  siteToSnapshot,
} from "@webforge/model";
import { settingsWithPictures, testImage } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { siteContentFor, siteSnapshotFor } from "./site-content.js";

const icon: MediaMeta = {
  id: "logo" as MediaId,
  kind: "image",
  hash: "a".repeat(64),
  name: "logo",
  fileName: "logo.png",
  mimeType: "image/png",
  width: 512,
  height: 512,
  alt: "Rosa's Bakery",
};
const unused: MediaMeta = { ...icon, id: "spare" as MediaId, hash: "b".repeat(64), name: "spare" };

/** A new site whose Site Settings' icon is `icon`, with an image nothing uses beside it. */
function site() {
  const doc = createSite({
    name: "Rosa's",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Oops",
  });
  doc.media = { [icon.id]: icon, [unused.id]: unused };
  doc.settings.general.icon = icon.id;
  return doc;
}

describe("siteContentFor (ADR 0018 §3)", () => {
  it("names the images the site uses by hash, without their bytes, and no others", () => {
    const content = siteContentFor(site(), siteLibrary);

    expect(content.media).toEqual([
      {
        id: "logo",
        name: "logo",
        fileName: "logo.png",
        mimeType: "image/png",
        hash: "a".repeat(64),
        alt: "Rosa's Bakery",
      },
    ]);
    expect(content.documents).toEqual([]);
    // A build's snapshot has no names from Media.
    expect(siteSnapshotFor(site(), siteLibrary).media[0]).not.toHaveProperty("fileName");
  });
});

describe("siteContentFor's logo (HF-1)", () => {
  it("names the Header's logo from Site Settings among the images the site uses", () => {
    const doc = site();
    doc.settings.general.logo = unused.id;

    expect(siteContentFor(doc, siteLibrary).media.map((image) => image.id)).toEqual([
      icon.id,
      unused.id,
    ]);
  });

  it("names its logo for dark backgrounds too (HH-2)", () => {
    const doc = site();
    doc.settings.general.logoOnDark = unused.id;

    expect(siteContentFor(doc, siteLibrary).media.map((image) => image.id)).toEqual([
      icon.id,
      unused.id,
    ]);
  });
});

describe("siteContentFor's pictures from Site Settings (#2948)", () => {
  it("names every picture Site Settings can hold", () => {
    const doc = site();
    const { settings, pictures } = settingsWithPictures(doc.settings);
    const ids = Object.values(pictures);
    doc.settings = settings;
    doc.media = Object.fromEntries([...ids, unused.id].map((id) => [id, testImage(id)]));

    expect(siteContentFor(doc, siteLibrary).media.map((image) => image.id)).toEqual(ids);
  });
});

describe("siteContentFor's draft pages (G37, #864)", () => {
  it("leaves them out, or for Preview keeps them out of the navigation only", () => {
    const doc = site();
    const home = doc.pages[doc.homePageId];
    if (home === undefined) throw new Error("no home page");
    const winter = "winter" as PageId;
    doc.pages[winter] = {
      ...home,
      id: winter,
      slug: "winter",
      settings: { ...home.settings, draft: true },
    };
    doc.pageOrder.push(winter);

    const paths = (drafts: boolean) =>
      siteContentFor(doc, siteLibrary, { drafts }).snapshot.pages.map((page) => [
        page.path,
        page.hideFromNavigation,
      ]);

    expect(paths(false).map(([path]) => path)).not.toContain("winter");
    expect(paths(true)).toContainEqual(["winter", true]);
  });
});

describe("siteSnapshotFor", () => {
  it("is the site's snapshot with those images and documents, as the worker builds it", () => {
    const doc = site();
    const { media, documents } = siteContentFor(doc, siteLibrary);

    expect(siteSnapshotFor(doc, siteLibrary)).toEqual({
      ...siteToSnapshot(doc, new Map()),
      media: media.map(({ fileName: _fileName, ...image }) => image),
      documents,
    });
  });
});

describe("siteContentFor's posts (6.10b, #939 review)", () => {
  it("names each published post's picture, which Latest posts' cards show, whatever its design", () => {
    const doc = site();
    const blog = "blog" as CollectionId;
    doc.collections[blog] = {
      id: blog,
      preset: "blog",
      name: "Blog",
      folder: "blog",
      fields: [{ name: "picture", label: "Picture", kind: "image" }],
      // A design that shows no picture.
      design: { before: [], after: [] },
    };
    const post = "post" as PageId;
    doc.pages[post] = {
      id: post,
      kind: "page",
      slug: "spring",
      folder: "blog",
      title: "Spring",
      collection: blog,
      entry: { picture: unused.id },
      // Shared with another picture, so only the cards show this one.
      settings: {
        hideHeader: false,
        hideFooter: false,
        hideFromNavigation: false,
        shareImage: icon.id,
      },
      doc: { root: { props: {} }, content: [] },
    };
    doc.pageOrder.splice(1, 0, post);

    expect(siteContentFor(doc, siteLibrary).media.map((item) => item.id)).toContain("spare");
    // A draft's picture isn't on the website.
    const page = doc.pages[post];
    if (page !== undefined) page.settings.draft = true;
    expect(siteContentFor(doc, siteLibrary).media.map((item) => item.id)).not.toContain("spare");
  });
});
