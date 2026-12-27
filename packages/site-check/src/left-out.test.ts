import type { NodeDoc, SharedSectionId, SiteDoc } from "@webforge/model";
import { ownDrawingKey, SHARED_COPY_TYPE } from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE, catalogueWith, drawnForBuild } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { withoutLeftOut } from "./left-out.js";
import {
  brokenLinksRule,
  draftLinksRule,
  leftOutLinksRule,
  missingImagesRule,
  placeholdersRule,
  unpublishedLinksRule,
} from "./rules/content.js";
import { unusedCssRulesRule } from "./rules/css.js";
import { notesRule } from "./rules/notes.js";
import { emptyPagesRule } from "./rules/pages.js";
import { siteCollects, siteEmbeds } from "./rules/privacy.js";
import { unpublishedRule } from "./rules/unpublished.js";
import { DRAFT, findIn, withDraft } from "./test-site.test-helper.js";
import type { CheckRule } from "./types.js";

// Site Check doesn't count what a build leaves out for want of a component to draw it with (#2791).

const own = testComponent("pricecard0000000");
// It draws nothing, so a build leaves it out (C5, #2163).
const catalogue = catalogueWith([own], drawnForBuild({}));

const button = (id: string, link: Record<string, unknown>) =>
  testNode("Button", id, { label: "Go", link: { kind: "page", ...link } });

describe.each([
  ["a component this version lacks", "NoSuchComponent"],
  ["one of the site's own components", own.type],
])("%s (#2791)", (_kind, type) => {
  const item = (content: NodeDoc[], props: Record<string, unknown> = {}) =>
    testNode(type, "item", { content, ...props });
  const found = (rule: CheckRule, site: SiteDoc) =>
    findIn(rule, site, { catalogue }).map(({ place }) => place);

  it("holds no link to a draft page, or broken one, that visitors get", () => {
    const links = [button("draft", { pageId: DRAFT }), button("dead", { pageId: "page-gone" })];
    const inItem = withDraft(testSite([item(links)]));
    const shown = withDraft(testSite(links));

    expect(found(draftLinksRule, shown)).toHaveLength(1);
    expect(found(brokenLinksRule, shown)).toHaveLength(1);
    expect(found(draftLinksRule, inItem)).toEqual([]);
    expect(found(brokenLinksRule, inItem)).toEqual([]);
  });

  describe("a link to it, or to something in it", () => {
    const advanced = { anchorId: "prices" };
    /** The home page linking to its own `prices`, with `target` on it. */
    const linked = (target: NodeDoc, more: Partial<SiteDoc> = {}) => {
      const site = testSite([target], more);
      site.pages[site.homePageId]?.doc.content.push(
        button("link", { pageId: site.homePageId, anchor: "prices" }),
      );
      return site;
    };
    const targetOf = (site: SiteDoc) =>
      findIn(leftOutLinksRule, site, { catalogue }).map(({ values }) => values);

    it("is listed as one to something that can't be in your website, not as a broken one", () => {
      const site = linked(item([], { advanced }));
      const inside = linked(item([testNode("Text", "in", { advanced })]));
      const values = { pageId: site.homePageId, leftOutOn: site.homePageId, leftOutId: "item" };

      expect(found(leftOutLinksRule, site)).toEqual([
        expect.objectContaining({ kind: "element", nodeId: "link" }),
      ]);
      expect(targetOf(site)).toEqual([values]);
      expect(targetOf(inside)).toEqual([
        { pageId: inside.homePageId, leftOutOn: inside.homePageId, leftOutId: "item" },
      ]);
      expect(found(brokenLinksRule, site)).toEqual([]);
    });

    it("is listed for one kept in a shared section, by where that keeps it", () => {
      const hours = "hours" as SharedSectionId;
      const copy = testNode("SharedSectionCopy", "copy", { sharedSectionId: hours });
      const section = testNode("Section", "s", { content: [item([], { advanced })] });
      const site = linked(copy, { sharedSections: { [hours]: { id: hours, name: "H", section } } });

      expect(targetOf(site)).toEqual([
        { pageId: site.homePageId, leftOutOn: hours, leftOutId: "item" },
      ]);
    });

    it("is one to something not published where the copy holding it is set to Don't publish", () => {
      const hours = "hours" as SharedSectionId;
      const copy = testNode("SharedSectionCopy", "copy", { sharedSectionId: hours, hidden: true });
      const section = testNode("Section", "s", { content: [item([], { advanced })] });
      const site = linked(copy, { sharedSections: { [hours]: { id: hours, name: "H", section } } });

      expect(findIn(unpublishedLinksRule, site, { catalogue }).map(({ values }) => values)).toEqual(
        [{ pageId: site.homePageId, hiddenOn: site.homePageId, hiddenId: "copy" }],
      );
      expect(found(leftOutLinksRule, site)).toEqual([]);
      expect(found(brokenLinksRule, site)).toEqual([]);
    });

    it("is a finding of its own for each of two in one text", () => {
      const site = linked(item([], { advanced }));
      const href = `webforge:page/${site.homePageId}#prices`;
      const text = `<p><a href="${href}">One</a> and <a href="${href}">two</a></p>`;
      site.pages[site.homePageId]?.doc.content.push(testNode("Text", "both", { text }));

      const keys = findIn(leftOutLinksRule, site, { catalogue }).map(({ key }) => key);
      expect(keys).toHaveLength(3);
      expect(new Set(keys).size).toBe(3);
    });

    it("is one to something not published where that has the same anchor", () => {
      const hidden = testNode("Section", "off", { hidden: true, advanced, content: [] });
      const site = linked(hidden);
      site.layout.footer = [item([], { advanced })];

      expect(found(unpublishedLinksRule, site)).toHaveLength(1);
      expect(found(leftOutLinksRule, site)).toEqual([]);
    });

    it("is neither where the target is published, or the link is in the item too", () => {
      const published = linked(testNode("Section", "s", { advanced }));
      const own = testSite([]);
      const link = button("link", { pageId: own.homePageId, anchor: "prices" });
      own.pages[own.homePageId]?.doc.content.push(item([link], { advanced }));

      for (const site of [published, own]) {
        expect(found(leftOutLinksRule, site)).toEqual([]);
        expect(found(brokenLinksRule, site)).toEqual([]);
      }
    });

    it("gives way to the rule for Don't publish, and to the one for draft pages", () => {
      const hidden = linked(item([], { advanced, hidden: true }));
      const toDraft = withDraft(testSite([button("link", { pageId: DRAFT, anchor: "prices" })]));
      toDraft.pages[DRAFT]?.doc.content.push(item([], { advanced }));

      for (const [site, rule] of [
        [hidden, unpublishedLinksRule],
        [toDraft, draftLinksRule],
      ] as const) {
        expect(found(rule, site)).toHaveLength(1);
        expect(found(leftOutLinksRule, site)).toEqual([]);
        expect(found(brokenLinksRule, site)).toEqual([]);
      }
    });
  });

  it("leaves a page with nothing else empty", () => {
    const site = testSite([item([])]);

    expect(found(emptyPagesRule, site)).toContainEqual({ kind: "page", pageId: site.homePageId });
  });

  it("collects nothing, and shows no video, for the site's policy pages to say", () => {
    const site = testSite([item([testNode("ContactForm", "form"), testNode("Video", "video")])]);

    expect(siteCollects(site, catalogue).messages).toBe(false);
    expect(siteEmbeds(site, catalogue)).toBe(false);
  });

  it("is still there for what's about the person's site: notes, Don't publish, the stylesheet", () => {
    const code = testNode("CustomCode", "code", { code: '<p class="promo">Sale</p>' });
    const noted = item([code], { note: "Swap this" });
    const hidden = testNode(type, "hidden", { hidden: true });
    const inside = item([testNode("Text", "in", { hidden: true })]);
    const site = testSite([noted, hidden]);
    site.code = { ...site.code, css: ".promo { color: red }" };

    expect(found(notesRule, site)).toHaveLength(1);
    expect(found(unpublishedRule, site)).toHaveLength(1);
    expect(found(unpublishedRule, testSite([inside]))).toHaveLength(1);
    const usedSelectors = { classes: new Set<string>(), ids: new Set<string>() };
    expect(findIn(unusedCssRulesRule, site, { catalogue, usedSelectors })).toEqual([]);
  });
});

describe("a picture deleted from Media (#2163)", () => {
  it("is named in a component of the site's own that's left out for want of it, not in what one holds", () => {
    const framed = testComponent("framed0000000000", {
      fields: { photo: { kind: "media", label: "Photo" } },
      defaults: {},
    });
    const kinds = catalogueWith([framed], drawnForBuild({}));
    const gone = { mediaId: "gone" };
    const site = testSite([
      testNode(framed.type, "card", { photo: gone }),
      testNode("NoSuchComponent", "newer", { content: [testNode("Image", "in", { image: gone })] }),
    ]);

    const found = findIn(missingImagesRule, site, { catalogue: kinds });
    expect(found.map(({ place }) => place)).toEqual([
      { kind: "element", on: site.homePageId, nodeId: "card" },
    ]);
  });
});

describe("withoutLeftOut", () => {
  it("goes by the list of components too: another one, with the site the same, is asked again", () => {
    const site = testSite([testNode(own.type, "own", { text: "Lorem ipsum dolor sit amet" })]);
    const drawn = catalogueWith(
      [own],
      drawnForBuild({
        [ownDrawingKey(own, { text: "Lorem ipsum dolor sit amet" })]: { html: "<p>Hi</p>" },
      }),
    );
    const count = (list: typeof catalogue) =>
      findIn(placeholdersRule, site, { catalogue: list }).length;

    expect([count(catalogue), count(drawn), count(catalogue)]).toEqual([0, 1, 0]);
  });

  it("gives every rule the same site, itself with nothing left out", () => {
    const plain = testSite([testNode("Section", "s")]);
    const site = testSite([testNode("NoSuchComponent", "gone")]);

    expect(withoutLeftOut(plain, CATALOGUE)).toBe(plain);
    const without = withoutLeftOut(site, CATALOGUE);
    expect(without).not.toBe(site);
    expect(withoutLeftOut(site, CATALOGUE)).toBe(without);
    expect(withoutLeftOut(without, CATALOGUE)).toBe(without);
  });

  it("doesn't take a linked copy for an item of a component the list lacks", () => {
    const hours = "shared-hours" as SharedSectionId;
    const site = testSite([testNode(SHARED_COPY_TYPE, "copy", { sharedSectionId: hours })], {
      sharedSections: { [hours]: { id: hours, name: "Hours", section: testNode("Section", "s") } },
    });

    expect(withoutLeftOut(site, CATALOGUE)).toBe(site);
  });
});
