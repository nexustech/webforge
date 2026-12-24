import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { siteDocArbitrary } from "../test/arbitraries.js";
import v26Site from "../test/fixtures/v26/site.json" with { type: "json" };
import { componentsDocSchema } from "./components.js";
import type { MediaId, PageId, SharedSectionId } from "./ids.js";
import type { MediaMeta } from "./media.js";
import { copiedNodeId, SHARED_COPY_TYPE } from "./shared-sections.js";
import { createSite, type SiteDoc } from "./site-doc.js";
import { siteSnapshotSchema } from "./site-snapshot.js";
import { testHash } from "./testing.js";
import { DEFAULT_THEME } from "./theme.js";
import { siteToSnapshot } from "./to-snapshot.js";

// Timeouts (#1052): fast-check makes and checks a hundred whole sites here, seconds alone and
// several times that on a busy machine, so the property tests set their own timeouts.

const HASH = testHash("c");

function bakery(): SiteDoc {
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en-GB",
    homeTitle: "Home",
    notFoundTitle: "Page not found",
    theme: { ...DEFAULT_THEME, preset: "cupcake" },
  });
  site.settings.general.description = "Fresh bread in Hightown";
  site.settings.contact.openingHours = [{ days: ["tue", "wed"], opens: "07:00", closes: "15:00" }];
  site.settings.social.profiles = [
    { network: "instagram", url: "https://instagram.com/ourbakery" },
  ];
  site.settings.forms.service = { kind: "formspree", formId: "xyzAbc12" };
  const cakes = "cakes" as PageId;
  site.pages[cakes] = {
    id: cakes,
    kind: "page",
    slug: "cakes",
    folder: "menu",
    title: "Our cakes",
    navLabel: "Cakes",
    settings: {
      description: "Birthday and wedding cakes",
      hideHeader: true,
      hideFooter: false,
      hideFromNavigation: false,
    },
    doc: { root: { props: {} }, content: [] },
  };
  site.pageOrder.splice(1, 0, cakes);
  const image = (id: string, hash: string): MediaMeta => ({
    id: id as MediaId,
    kind: "image",
    hash,
    name: id,
    fileName: `${id}.jpg`,
    mimeType: "image/jpeg",
    width: 10,
    height: 10,
    alt: "",
  });
  const file: MediaMeta = {
    id: "menu" as MediaId,
    kind: "file",
    hash: testHash("d"),
    name: "menu",
    fileName: "menu.pdf",
    mimeType: "application/pdf",
  };
  // "gone" has no bytes in the blob map.
  site.media = Object.fromEntries(
    [image("hero", HASH), file, image("gone", testHash("e"))].map((item) => [item.id, item]),
  );
  return site;
}

describe("siteToSnapshot", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const site = bakery();
  const snapshot = siteToSnapshot(site, new Map([[HASH, bytes]]));

  it("makes a valid snapshot with the site's name, language, theme and layout", () => {
    expect(siteSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(snapshot).toMatchObject({
      name: "Rosa's Bakery",
      language: "en-GB",
      theme: { ...DEFAULT_THEME, preset: "cupcake" },
      layout: site.layout,
    });
  });

  it("passes the site's own components on without whether each is kept or its source, none for a site without (C1)", () => {
    expect(snapshot.components).toBeUndefined();
    const stored = componentsDocSchema.parse(v26Site.components);
    const own = siteToSnapshot({ ...site, components: stored }, new Map([[HASH, bytes]]));

    expect(siteSnapshotSchema.parse(own)).toEqual(own);
    const { kept: _kept, source: _source, ...component } = Object.values(stored)[0] ?? {};
    expect(own.components).toEqual({ pricecard0000000: component });
  });

  it("lists pages in Pages panel order with their paths, labels and flags", () => {
    expect(snapshot.pages.map((page) => [page.path, page.title, page.navLabel])).toEqual([
      ["index", "Home", undefined],
      ["menu/cakes", "Our cakes", "Cakes"],
      ["404", "Page not found", undefined],
    ]);
    expect(snapshot.pages[1]).toMatchObject({
      id: "cakes",
      description: "Birthday and wedding cakes",
      hideHeader: true,
      hideFooter: false,
      hideFromNavigation: false,
    });
  });

  it("passes the back-to-top button on: the site's, and a page that leaves it out (2.9)", () => {
    const withButton = bakery();
    withButton.settings.general.backToTop = true;
    const page = withButton.pages["cakes" as PageId];
    if (page === undefined) throw new Error("no page");
    page.settings.hideBackToTop = true;

    const shown = siteToSnapshot(withButton, new Map([[HASH, bytes]]));

    expect(shown.backToTop).toBe(true);
    expect(shown.pages[1]?.hideBackToTop).toBe(true);
    expect(shown.pages[0]?.hideBackToTop).toBeUndefined();
    // A site from before it has neither.
    expect(snapshot.backToTop).toBeUndefined();
  });

  it("passes a page hidden from search engines on, its date, and the verification codes (3.15)", () => {
    const found = bakery();
    const page = found.pages["cakes" as PageId];
    if (page === undefined) throw new Error("no page");
    page.settings.hideFromSearch = true;
    page.updated = "2026-10-28";
    found.settings.search.verification = { google: "abcDEF123_-xyz" };

    const shown = siteToSnapshot(found, new Map([[HASH, bytes]]));

    expect(shown.pages[1]?.hideFromSearch).toBe(true);
    expect(shown.pages[1]?.updated).toBe("2026-10-28");
    expect(shown.pages[0]).not.toHaveProperty("hideFromSearch");
    expect(shown.pages[0]).not.toHaveProperty("updated");
    expect(shown.search?.verification).toEqual({ google: "abcDEF123_-xyz" });
    expect(snapshot.search).not.toHaveProperty("verification");
  });

  it("passes the kind of business, its price range and place on, for its structured data (3.15)", () => {
    const placed = bakery();
    placed.settings.general.businessType = "food";
    placed.settings.general.businessKind = "Bakery";
    placed.settings.contact.priceRange = " ££ ";
    placed.settings.contact.geo = { latitude: 54.3, longitude: -2.7 };

    expect(siteToSnapshot(placed, new Map()).business).toEqual({
      type: "food",
      kind: "Bakery",
      priceRange: "££",
      geo: { latitude: 54.3, longitude: -2.7 },
    });
    expect(snapshot).not.toHaveProperty("business");
  });

  it("passes Google Analytics on once there is a Measurement ID, its banner's text as a label (3.8, 6.12)", () => {
    const counted = bakery();
    counted.settings.analytics = {
      measurementId: "G-ABC123DEF4",
      consentBanner: true,
      consentMessage: "Cookies?",
    };

    const counting = siteToSnapshot(counted, new Map([[HASH, bytes]]));
    expect(counting.analytics).toEqual({ measurementId: "G-ABC123DEF4", consentBanner: true });
    expect(counting.labels).toEqual({ "siteText.consent.message": "Cookies?" });
    // The banner switched on with no ID counts nothing: no analytics at all.
    expect(snapshot.analytics).toBeUndefined();
  });

  it("passes the search and sharing settings on, AI files off for a site from before them (3.5)", () => {
    const shared = bakery();
    shared.settings.social.xHandle = "@rosasbakery";
    shared.settings.search = { allowIndexing: false, includeSitemap: true, readableByAi: true };

    expect(siteToSnapshot(shared, new Map()).search).toEqual({
      allowIndexing: false,
      includeSitemap: true,
      readableByAi: true,
      description: "Fresh bread in Hightown",
      xHandle: "@rosasbakery",
    });
    // A site from before the setting: no llms.txt until the person turns it on.
    const older = bakery();
    older.settings.search = { allowIndexing: true, includeSitemap: true };
    expect(siteToSnapshot(older, new Map()).search?.readableByAi).toBe(false);
    expect(siteToSnapshot(older, new Map()).search).not.toHaveProperty("askNoAiTraining");
  });

  it("passes on asking AI companies not to train on the site, when ticked (6.15, CC-9)", () => {
    const asking = bakery();
    asking.settings.search = { allowIndexing: true, includeSitemap: true, askNoAiTraining: true };
    expect(siteToSnapshot(asking, new Map()).search?.askNoAiTraining).toBe(true);
  });

  it("never passes the style brief on: it's the person's, for AIs, never the site's (AS-1, 5.54)", () => {
    const briefed = bakery();
    const marker = "STYLE-BRIEF-MARKER-5c1e";
    briefed.settings.general.styleBrief = `Warm and calm. ${marker}`;
    expect(JSON.stringify(siteToSnapshot(briefed, new Map()))).not.toContain(marker);
  });

  it("falls back to the site description and keeps the 'Page not found' page out of navigation", () => {
    expect(snapshot.pages[0]?.description).toBe("Fresh bread in Hightown");
    expect(snapshot.pages[2]?.hideFromNavigation).toBe(true);
  });

  it("passes on the old addresses that still work, each to its page's path now (#862)", () => {
    const kept = bakery();
    const notFound = kept.pageOrder.find((id) => kept.pages[id]?.kind === "not-found");
    kept.settings.search.keptAddresses = [
      { from: "cakes.html", page: "cakes" as PageId },
      { from: "old-home.html", page: kept.homePageId },
      // A page is there now, the page is gone, or it's "Page not found": left out.
      { from: "menu/cakes.html", page: kept.homePageId },
      { from: "gone.html", page: "gone" as PageId },
      { from: "lost.html", page: notFound as PageId },
      // A page is there in another case, or another entry has it in another case: left out.
      { from: "Menu/Cakes.html", page: kept.homePageId },
      { from: "OLD-HOME.html", page: "cakes" as PageId },
      { from: "old-home.html", page: kept.homePageId },
    ];

    const redirected = siteToSnapshot(kept, new Map());
    expect(redirected.redirects).toEqual([
      { from: "cakes.html", to: "menu/cakes" },
      { from: "old-home.html", to: "index" },
    ]);
    expect(siteSnapshotSchema.parse(redirected)).toEqual(redirected);
    expect(snapshot).not.toHaveProperty("redirects");
  });

  it("includes images whose bytes are available, and no files", () => {
    expect(snapshot.media).toEqual([
      { id: "hero", name: "hero", mimeType: "image/jpeg", data: bytes, alt: expect.any(String) },
    ]);
  });

  it("carries the opening hours, for the Opening hours and contact section (2.8)", () => {
    expect(snapshot.openingHours).toEqual([
      { days: ["tue", "wed"], opens: "07:00", closes: "15:00" },
    ]);
  });

  it("carries the social profiles, for Social links (2.9b)", () => {
    expect(snapshot.socialProfiles).toEqual([
      { network: "instagram", url: "https://instagram.com/ourbakery" },
    ]);
  });

  it("carries the form service, for the Contact form (2.8)", () => {
    expect(snapshot.formService).toEqual({ kind: "formspree", formId: "xyzAbc12" });
  });

  it("carries the menu, for the Header's navigation (F-ED-17)", () => {
    const site = bakery();

    expect(siteToSnapshot(site, new Map()).menu).toBe(site.menu);
  });

  it("carries the Site Settings values elements can be bound to", () => {
    const site = bakery();
    site.settings.contact.phone = "+44 1234 567890";

    expect(siteToSnapshot(site, new Map()).settings).toEqual({
      "general.name": "Rosa's Bakery",
      "contact.phone": "+44 1234 567890",
    });
  });

  it("carries an image's alt text, focal point and crop for the export", () => {
    const site = bakery();
    const hero = site.media["hero" as MediaId];
    if (hero?.kind !== "image") throw new Error("no hero image");
    site.media[hero.id] = {
      ...hero,
      alt: "Fresh loaves",
      focal: { x: 0.3, y: 0.6 },
      crop: { x: 0, y: 0.1, width: 1, height: 0.8 },
    };

    expect(siteToSnapshot(site, new Map([[HASH, bytes]])).media).toEqual([
      {
        id: "hero",
        name: "hero",
        mimeType: "image/jpeg",
        data: bytes,
        alt: "Fresh loaves",
        focal: { x: 0.3, y: 0.6 },
        crop: { x: 0, y: 0.1, width: 1, height: 0.8 },
      },
    ]);
  });

  it("exports copies of shared sections inline, as their section (F-ED-23)", () => {
    const HOURS = "shared-hours" as SharedSectionId;
    const withCopy: SiteDoc = {
      ...site,
      sharedSections: {
        [HOURS]: {
          id: HOURS,
          name: "Opening hours",
          section: { type: "Section", props: { id: "s", content: [] } },
        },
      },
      pages: {
        ...site.pages,
        [site.homePageId]: {
          ...(site.pages[site.homePageId] as SiteDoc["pages"][PageId]),
          doc: {
            root: { props: {} },
            content: [{ type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: HOURS } }],
          },
        },
      },
    };

    const [home] = siteToSnapshot(withCopy, new Map()).pages;

    expect(home?.doc.content).toEqual([
      { type: "Section", props: { id: copiedNodeId("c1", "s"), content: [] } },
    ]);
  });

  it("carries the site's own code, and leaves it out while it's all empty (3.9)", () => {
    const site = bakery();
    expect(siteToSnapshot(site, new Map())).not.toHaveProperty("code");

    site.code = { css: ".sale { color: red; }", js: "", head: "  ", bodyEnd: "<p>Bye</p>" };
    const snapshot = siteToSnapshot(site, new Map());

    expect(snapshot.code).toEqual(site.code);
    expect(siteSnapshotSchema.parse(snapshot).code).toEqual(site.code);
  });

  it("skips ids in the page order that have no page", () => {
    const broken = { ...site, pageOrder: [...site.pageOrder, "ghost" as PageId] };

    expect(siteToSnapshot(broken, new Map()).pages).toHaveLength(3);
  });

  it("gives every valid site a valid snapshot", () => {
    fc.assert(
      fc.property(siteDocArbitrary, (doc) => {
        const result = siteSnapshotSchema.safeParse(siteToSnapshot(doc, new Map()));
        expect(result.error).toBeUndefined();
      }),
      { numRuns: 100 },
    );
  }, 30_000);
});
