import { type NodeDoc, pageId, type SharedSectionId, type SiteDoc } from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE, catalogueWith, drawnForBuild } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { blockingCount, checkSite, ignoreKey } from "./check.js";
import { publishGate } from "./publish-gate.js";

/** `site` with a web address in Site Settings. */
const addressed = (site: SiteDoc): SiteDoc => ({
  ...site,
  settings: { ...site.settings, address: { url: "https://rosas.example" } },
});

/** A site, with a web address, whose home page has a button to its own `prices` and `sections`. */
function linkingToPrices(sections: readonly NodeDoc[]): SiteDoc {
  const site = addressed(testSite());
  const link = { kind: "page", pageId: site.homePageId, anchor: "prices" };
  const button = testNode("Button", "to-prices", { label: "Prices", link });
  site.pages[site.homePageId]?.doc.content.push(button, ...sections);
  return site;
}

describe("publishGate (ADR 0018 §4)", () => {
  it("counts what must be fixed to publish: stricter than an export", () => {
    const site = testSite();
    const exportBlocks = blockingCount(checkSite({ site, catalogue: CATALOGUE }, "export"));

    // No web address: only a tip for an export, a Must fix to publish.
    expect(publishGate(site, CATALOGUE)).toBeGreaterThan(exportBlocks);
    expect(publishGate(site, CATALOGUE) - publishGate(addressed(site), CATALOGUE)).toBe(1);
  });

  it("allows an allowed external address only once the owner confirmed the list (#649)", () => {
    const widget = testNode("CustomCode", "widget", {
      code: '<script src="https://cdn.example.com/widget.js"></script>',
    });
    const base = addressed(testSite([widget]));
    const site: SiteDoc = {
      ...base,
      settings: { ...base.settings, allowedExternalUrls: ["https://cdn.example.com/"] },
    };

    expect(
      publishGate(site, CATALOGUE) - publishGate(site, CATALOGUE, { allowListConfirmed: true }),
    ).toBe(1);
  });

  it("checks the site's own components with the catalogue it's given (#2158)", () => {
    // A component of the site's own that draws its code as Custom Code does (ADR 0028).
    const own = CATALOGUE.CustomCode;
    if (own === undefined) throw new Error("No Custom Code");
    const widget = testNode("OwnWidget", "widget", {
      code: '<script src="https://cdn.example.com/widget.js"></script>',
    });
    const site = addressed(testSite([widget]));

    // Webforge's own list doesn't know it, so it finds nothing; the site's finds its address.
    expect(publishGate(site, { ...CATALOGUE, OwnWidget: own }) - publishGate(site, CATALOGUE)).toBe(
      1,
    );
  });

  describe("an item the export leaves out (#2791)", () => {
    const own = testComponent("pricecard0000000", { place: "section" });
    const catalogue = catalogueWith([own], drawnForBuild({}));
    /** What a section would stop a publish for: in it, and as its own text and link. */
    const held: NodeDoc[] = [
      testNode("Form", "form", { label: "Contact" }),
      testNode("BuyButton", "buy", { label: "Buy" }),
      testNode("Button", "dead", { label: "Go", link: { kind: "page", pageId: pageId("gone") } }),
      testNode("Text", "sample", { text: "<p>Lorem ipsum dolor sit amet</p>" }),
      testNode("CustomCode", "code", {
        code: '<script src="https://cdn.example.com/a.js"></script>',
      }),
    ];
    const gateOf = (nodes: readonly NodeDoc[]) =>
      publishGate(addressed(testSite(nodes)), catalogue);
    const clear = gateOf([]);

    it("counts each of those in a section that is exported", () => {
      expect(gateOf([testNode("Section", "s", { content: held })])).toBe(clear + held.length);
    });

    it.each([
      ["a component this version lacks", "NoSuchComponent"],
      ["one of the site's own components", own.type],
    ])("stops no publish for what's in it: %s", (_kind, type) => {
      const text = "Lorem ipsum dolor sit amet";
      const link = { kind: "page", pageId: pageId("gone") };

      expect(gateOf([testNode(type, "s", { content: held, text, link })])).toBe(clear);
      // In a slot of a section that is exported too.
      const inside = testNode(type, "in", { content: held, text, link });
      expect(gateOf([testNode("Section", "s", { content: [inside] })])).toBe(clear);
    });

    it("stops no publish for a link to one that is set to Don't publish too (#2872)", () => {
      const item = (more: object) =>
        testNode(own.type, "own", { content: held, advanced: { anchorId: "prices" }, ...more });

      expect(publishGate(linkingToPrices([item({ hidden: true })]), catalogue)).toBe(clear);
      // Not hidden, the website leaves it out all the same, so the link does stop one.
      expect(publishGate(linkingToPrices([item({})]), catalogue)).toBe(clear + 1);
    });
  });

  it("stops no publish for a link that is itself off the website (#2872)", () => {
    const own = testComponent("pricecard0000000", { place: "section" });
    const catalogue = catalogueWith([own], drawnForBuild({}));
    const target = testNode(own.type, "own", { advanced: { anchorId: "prices" } });
    const hours = "hours" as SharedSectionId;

    /** The target on the home page, with a link to it in a shared section and one in the menu. */
    const gateWith = (copyHidden: boolean, itemHidden: boolean) => {
      const copy = { sharedSectionId: hours, hidden: copyHidden };
      const site = addressed(testSite([target, testNode("SharedSectionCopy", "copy", copy)]));
      const link = { kind: "page" as const, pageId: site.homePageId, anchor: "prices" };
      const section = testNode("Section", "s", {
        content: [testNode("Button", "in", { label: "Prices", link })],
      });
      site.sharedSections = { [hours]: { id: hours, name: "Hours", section } };
      site.menu.items = [
        { kind: "section", id: "item", label: "Prices", link, hidden: itemHidden },
      ] as unknown as SiteDoc["menu"]["items"];
      return publishGate(site, catalogue);
    };

    const clear = gateWith(true, true);
    expect(clear).toBe(publishGate(addressed(testSite()), catalogue));
    expect(gateWith(false, true)).toBe(clear + 1);
    expect(gateWith(true, false)).toBe(clear + 1);
  });

  it("stops no publish for a link to a section set to Don't publish, which can be ignored (#2872)", () => {
    const hidden = testNode("Section", "s", {
      hidden: true,
      advanced: { anchorId: "prices" },
      content: [],
    });
    const site = linkingToPrices([hidden]);
    const rule = "unpublishedLinks";
    const resultOf = (ignored?: ReadonlySet<string>) =>
      checkSite({ site, catalogue: CATALOGUE }, "publish", ignored).results.find(
        (result) => result.rule === rule,
      );

    // The same link, its section deleted, stops one.
    expect(publishGate(linkingToPrices([]), CATALOGUE) - publishGate(site, CATALOGUE)).toBe(1);
    const [finding] = resultOf()?.findings ?? [];
    expect(resultOf()?.level).toBe("should");
    expect(resultOf(new Set([ignoreKey(rule, finding?.key ?? "")]))).toMatchObject({
      findings: [],
      ignored: 1,
    });
  });
});
