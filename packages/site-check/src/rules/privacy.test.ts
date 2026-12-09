import type { PageId, SiteDoc } from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { levelIn } from "../check.js";
import { findIn } from "../test-site.test-helper.js";
import { hasPrivacyPage, privacyPageRule, siteCollects, siteEmbeds } from "./privacy.js";

/** `site` with Google Analytics' Measurement ID. */
const withAnalytics = (site: SiteDoc): SiteDoc => ({
  ...site,
  settings: {
    ...site.settings,
    analytics: { ...site.settings.analytics, measurementId: "G-ABC123DEF4" },
  },
});

/** `site` with its home page marked as the privacy page, or `privacy` as given. */
const markHome = (site: SiteDoc, privacy = true): SiteDoc => {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  return {
    ...site,
    pages: {
      ...site.pages,
      [site.homePageId]: { ...home, settings: { ...home.settings, privacy } },
    },
  };
};

const MISSING = [{ key: "privacyPage", place: { kind: "pages" } }];

describe("privacy page (#855, PH5-1)", () => {
  it("asks for one when a form collects visitors' details, as Should fix", () => {
    for (const form of ["ContactForm", "Form", "Newsletter"]) {
      expect(findIn(privacyPageRule, testSite([testNode(form, "ask")]))).toEqual(MISSING);
    }
    expect(levelIn(privacyPageRule, "export")).toBe("should");
    expect(levelIn(privacyPageRule, "publish")).toBe("should");
  });

  it("asks for one when Google Analytics counts visits", () => {
    expect(findIn(privacyPageRule, withAnalytics(testSite()))).toEqual(MISSING);
  });

  it("asks for nothing on a site that collects nothing", () => {
    expect(findIn(privacyPageRule, testSite([testNode("TextSection", "about")]))).toEqual([]);
  });

  it("is content with a page marked as the privacy page, and only a marked one", () => {
    const site = withAnalytics(testSite([testNode("ContactForm", "write")]));

    expect(findIn(privacyPageRule, markHome(site))).toEqual([]);
    expect(hasPrivacyPage(markHome(site))).toBe(true);
    expect(findIn(privacyPageRule, markHome(site, false))).toEqual(MISSING);
  });

  it("doesn't count a hidden form, or 'Page not found' marked as the privacy page", () => {
    const hidden = testNode("ContactForm", "write", { hidden: true });
    expect(findIn(privacyPageRule, testSite([hidden]))).toEqual([]);

    const site = withAnalytics(testSite());
    const notFound = site.pageOrder.find((id) => site.pages[id]?.kind === "not-found") as PageId;
    const page = site.pages[notFound];
    if (page === undefined) throw new Error("no 'Page not found'");
    const marked = {
      ...site,
      pages: {
        ...site.pages,
        [notFound]: { ...page, settings: { ...page.settings, privacy: true } },
      },
    };
    expect(hasPrivacyPage(marked)).toBe(false);
  });

  it("says what a site collects, for its privacy page to say", () => {
    expect(siteCollects(testSite([testNode("ContactForm", "write")]), CATALOGUE)).toEqual({
      messages: true,
      signups: false,
      visits: false,
    });
    expect(
      siteCollects(withAnalytics(testSite([testNode("Newsletter", "news")])), CATALOGUE),
    ).toEqual({
      messages: false,
      signups: true,
      visits: true,
    });
  });

  it("says whether the site has a video or a map, for its cookie policy to say (#866)", () => {
    for (const embed of ["Video", "Map", "EmbedVideo", "EmbedMap"]) {
      expect(siteEmbeds(testSite([testNode(embed, "watch")]), CATALOGUE), embed).toBe(true);
    }
    expect(siteEmbeds(testSite([testNode("Video", "watch", { hidden: true })]), CATALOGUE)).toBe(
      false,
    );
    expect(siteEmbeds(testSite([testNode("ContactForm", "write")]), CATALOGUE)).toBe(false);
  });

  it("finds an embed by what its kind declares, not its name (#1995)", () => {
    const video = CATALOGUE.Video;
    if (video === undefined) throw new Error("The catalogue has no Video.");
    const { embedsThirdParty: _, ...plain } = video;
    // A Video whose kind doesn't declare it isn't an embed; a kind of another name that does is.
    expect(siteEmbeds(testSite([testNode("Video", "watch")]), { ...CATALOGUE, Video: plain })).toBe(
      false,
    );
    const clip = { ...plain, embedsThirdParty: true as const };
    expect(
      siteEmbeds(testSite([testNode("OurClip", "watch")]), { ...CATALOGUE, OurClip: clip }),
    ).toBe(true);
  });
});
