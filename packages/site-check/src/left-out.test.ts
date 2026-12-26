import type { NodeDoc, PageId, SharedSectionId, SiteDoc } from "@webforge/model";
import { SHARED_COPY_TYPE } from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE, catalogueWith } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { runRule } from "./check.js";
import { withoutLeftOut } from "./left-out.js";
import { brokenLinksRule, draftLinksRule, placeholdersRule } from "./rules/content.js";
import { unusedCssRulesRule } from "./rules/css.js";
import { notesRule } from "./rules/notes.js";
import { emptyPagesRule } from "./rules/pages.js";
import { siteCollects, siteEmbeds } from "./rules/privacy.js";
import { unpublishedRule } from "./rules/unpublished.js";
import type { CheckRule } from "./types.js";

// Site Check doesn't count what a build leaves out for want of a component to draw it with (#2791).

const own = testComponent("pricecard0000000");
const catalogue = catalogueWith([own]);
const DRAFT = "page-winter" as PageId;

/** `site` with a draft page. */
function withDraft(site: SiteDoc): SiteDoc {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const draft = {
    ...home,
    id: DRAFT,
    slug: "winter",
    settings: { ...home.settings, draft: true },
    doc: { root: { props: {} }, content: [] },
  };
  return {
    ...site,
    pages: { ...site.pages, [DRAFT]: draft },
    pageOrder: [...site.pageOrder, DRAFT],
  };
}

const button = (id: string, link: Record<string, unknown>) =>
  testNode("Button", id, { label: "Go", link: { kind: "page", ...link } });

describe.each([
  ["a component this version lacks", "NoSuchComponent"],
  ["one of the site's own components", own.type],
])("%s (#2791)", (_kind, type) => {
  const item = (content: NodeDoc[], props: Record<string, unknown> = {}) =>
    testNode(type, "item", { content, ...props });
  const found = (rule: CheckRule, site: SiteDoc) =>
    runRule(rule, { site, catalogue }).map(({ place }) => place);

  it("holds no link to a draft page, or broken one, that visitors get", () => {
    const links = [button("draft", { pageId: DRAFT }), button("dead", { pageId: "page-gone" })];
    const inItem = withDraft(testSite([item(links)]));
    const shown = withDraft(testSite(links));

    expect(found(draftLinksRule, shown)).toHaveLength(1);
    expect(found(brokenLinksRule, shown)).toHaveLength(1);
    expect(found(draftLinksRule, inItem)).toEqual([]);
    expect(found(brokenLinksRule, inItem)).toEqual([]);
  });

  it("leaves a link to it broken, as its anchor isn't on the page", () => {
    const linked = (target: NodeDoc) => {
      const site = testSite([target]);
      site.pages[site.homePageId]?.doc.content.push(
        button("link", { pageId: site.homePageId, anchor: "prices" }),
      );
      return site;
    };
    const advanced = { anchorId: "prices" };

    expect(found(brokenLinksRule, linked(testNode("Section", "s", { advanced })))).toEqual([]);
    expect(found(brokenLinksRule, linked(item([], { advanced })))).toEqual([
      expect.objectContaining({ kind: "element", nodeId: "link" }),
    ]);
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
    expect(runRule(unusedCssRulesRule, { site, catalogue, usedSelectors })).toEqual([]);
  });
});

describe("withoutLeftOut", () => {
  it("goes by the list of components too: another one, with the site the same, is asked again", () => {
    const site = testSite([testNode(own.type, "own", { text: "Lorem ipsum dolor sit amet" })]);
    // The same component as one that can be drawn, as C5 will have it.
    const { stored: _, ...drawable } = catalogue[own.type] ?? {};
    const drawn = { ...catalogue, [own.type]: drawable } as typeof catalogue;
    const count = (list: typeof catalogue) =>
      runRule(placeholdersRule, { site, catalogue: list }).length;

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
