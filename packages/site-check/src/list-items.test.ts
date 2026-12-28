import type { FieldData, MediaId, NodeDoc, PageId, SiteDoc } from "@webforge/model";
import { testComponent, testImage, testNode, testSite } from "@webforge/model/testing";
import { catalogueWith, drawnForBuild } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import {
  altTextRule,
  brokenLinksRule,
  draftLinksRule,
  leftOutLinksRule,
  missingImagesRule,
  placeholdersRule,
  sampleDetailsRule,
  unpublishedLinksRule,
} from "./rules/content.js";
import { DRAFT, findIn, withDraft } from "./test-site.test-helper.js";
import type { CheckRule } from "./types.js";

// What Site Check finds in the items of a list of the site's own component (#2942).

const TEAM = testComponent("teamcards0000000", {
  place: "section",
  fields: {
    members: {
      kind: "list",
      label: "Members",
      itemLabel: "Member",
      fields: {
        name: { kind: "text", label: "Name" },
        photo: { kind: "media", label: "Photo" },
        more: { kind: "link", label: "More" },
        bio: { kind: "richtext", label: "Bio" },
      } satisfies Record<string, FieldData>,
      defaults: {},
    },
  },
  defaults: {},
});

const team = (members: readonly unknown[], more: object = {}): NodeDoc =>
  testNode(TEAM.type, "team", { members, ...more });

const SHOP = testImage("shop", { alt: "" });

function siteOf(nodes: NodeDoc[]): SiteDoc {
  const site = testSite(nodes, { components: { [TEAM.id]: TEAM } as SiteDoc["components"] });
  return { ...site, media: { [SHOP.id as MediaId]: SHOP } };
}

const find = (rule: CheckRule, site: SiteDoc) =>
  findIn(rule, site, { catalogue: catalogueWith([TEAM]) }).map(({ key, place }) => ({
    key: key.replace(`${site.homePageId}/team/`, ""),
    item: place.kind === "element" ? place.item : undefined,
  }));

const gone = { kind: "page", pageId: "page-gone" };
const at = (id: string, field: string) => ({ list: "members", id, field });

describe("findings in a list's items (#2942)", () => {
  it("are each item's own, two cards' links to one page told apart", () => {
    const bio = `<p><a href="webforge:page/page-gone">a</a> <a href="webforge:page/page-gone">b</a></p>`;
    const site = siteOf([
      team([
        { id: "a", more: gone },
        { id: "b", more: gone, bio },
      ]),
    ]);
    expect(find(brokenLinksRule, site)).toEqual([
      { key: "members/a/more#0/page-gone#", item: at("a", "more") },
      { key: "members/b/more#0/page-gone#", item: at("b", "more") },
      { key: "members/b/bio#0/page-gone#", item: at("b", "bio") },
      { key: "members/b/bio#1/page-gone#", item: at("b", "bio") },
    ]);
  });

  it("keep their keys as the items are moved, so what's ignored stays so", () => {
    const rosa = { id: "a", more: gone, photo: { mediaId: "x" }, bio: "<p>Lorem ipsum</p>" };
    const tom = { id: "b", more: gone, photo: { mediaId: "x" }, bio: "<p>Lorem ipsum</p>" };
    for (const rule of [brokenLinksRule, missingImagesRule, placeholdersRule]) {
      const [before, after] = [
        [rosa, tom],
        [tom, rosa],
      ].map((members) => find(rule, siteOf([team(members)])).map(({ key }) => key));
      expect(before, rule.id).toHaveLength(2);
      expect(after?.sort(), rule.id).toEqual(before?.sort());
    }
  });

  it.each([
    ["a picture without alt text", altTextRule, { photo: { mediaId: "shop" } }, "photo"],
    ["a picture gone from Media", missingImagesRule, { photo: { mediaId: "gone" } }, "photo"],
    ["a dummy text", placeholdersRule, { bio: "<p>Lorem ipsum dolor</p>" }, "bio"],
    [
      "a link to an example address",
      placeholdersRule,
      { more: { kind: "url", href: "https://example.com/rosa" } },
      "more",
    ],
    [
      "a made-up phone number",
      sampleDetailsRule,
      { more: { kind: "phone", number: "020 7946 0123" } },
      "more",
    ],
  ] as const)("name the item: %s", (_what, rule, values, field) => {
    const site = siteOf([team([{ id: "a" }, { id: "b", ...values }])]);
    expect(find(rule, site)).toEqual([{ key: `members/b/${field}`, item: at("b", field) }]);
  });

  it("name the item of a link to a draft page, and of one to a section not published", () => {
    const draft = withDraft(siteOf([team([{ id: "a", more: { kind: "page", pageId: DRAFT } }])]));
    expect(find(draftLinksRule, draft)).toEqual([
      { key: `members/a/more#0/${DRAFT}#`, item: at("a", "more") },
    ]);

    const site = siteOf([]);
    const hours = testNode("Section", "hours", {
      content: [],
      hidden: true,
      advanced: { anchorId: "hours" },
    });
    const more = { kind: "page", pageId: site.homePageId as PageId, anchor: "hours" };
    const home = site.pages[site.homePageId];
    home?.doc.content.push(team([{ id: "x" }, { id: "a", more }]), hours);
    expect(find(unpublishedLinksRule, site)).toEqual([
      { key: `members/a/more#0/${site.homePageId}#hours`, item: at("a", "more") },
    ]);
  });

  it("name the item of a link to an element a build leaves out", () => {
    // It draws nothing, so a build leaves it out (#2163).
    const blank = testComponent("blankcard0000000", { place: "section" });
    const teamAlone = catalogueWith([TEAM])[TEAM.type];
    if (teamAlone === undefined) throw new Error("No team");
    const site = siteOf([]);
    const more = { kind: "page", pageId: site.homePageId, anchor: "prices" };
    site.pages[site.homePageId]?.doc.content.push(
      testNode(blank.type, "blank", { advanced: { anchorId: "prices" } }),
      team([{ id: "a", more }]),
    );
    const [found] = findIn(leftOutLinksRule, site, {
      catalogue: { ...catalogueWith([blank], drawnForBuild({})), [TEAM.type]: teamAlone },
    });
    expect(found?.key).toBe(`${site.homePageId}/team/members/a/more#0/${site.homePageId}#prices`);
    expect(found?.place).toMatchObject({ item: at("a", "more") });
  });

  it("go by its place for an item with no id of its own, and open no other's", () => {
    const photo = { mediaId: "gone" };
    const site = siteOf([team([{ id: "a", photo }, { photo }, { id: "a", photo }])]);
    expect(find(missingImagesRule, site)).toEqual([
      { key: "members/a/photo", item: at("a", "photo") },
      { key: "members/#1/photo", item: undefined },
      { key: "members/#2/photo", item: undefined },
    ]);
  });

  it("keep a text's key as it was before items had anything else: a site stores those ignored", () => {
    const site = siteOf([team([{ id: "a" }, { id: "b", name: "Lorem ipsum" }])]);
    expect(find(placeholdersRule, site)).toEqual([
      { key: "members.1.name", item: at("b", "name") },
    ]);
    const marked = siteOf([
      team([{ id: "a", name: "Rosa" }], { examples: { "members.a.name": true } }),
    ]);
    expect(find(sampleDetailsRule, marked)).toEqual([
      { key: "members.0.name", item: at("a", "name") },
    ]);
  });
});
