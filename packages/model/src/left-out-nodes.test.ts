import { describe, expect, it } from "vitest";
import type { NodeDoc } from "./documents.js";
import type { CollectionId, SharedSectionId } from "./ids.js";
import { siteWithout, snapshotWithout, withoutNodes } from "./left-out-nodes.js";
import { SHARED_COPY_TYPE } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import { eachElement } from "./site-elements.js";
import { testNode, testSite } from "./testing.js";
import { siteToSnapshot } from "./to-snapshot.js";

// Taking elements out of a site before a build or Site Check reads it (#2791).

const HOURS = "shared-hours" as SharedSectionId;
const BLOG = "blog" as CollectionId;

const section = (id: string, content: NodeDoc[] = [], props: Record<string, unknown> = {}) =>
  testNode("Section", id, { content, ...props });
const gone = (id: string, props: Record<string, unknown> = {}) => testNode("Gone", id, props);
const copy = (id: string, props: Record<string, unknown> = {}) =>
  testNode(SHARED_COPY_TYPE, id, { sharedSectionId: HOURS, ...props });

/** Whether an element is taken out here: a linked copy isn't one to be asked about. */
const leaves = (node: NodeDoc) => {
  if (node.type === SHARED_COPY_TYPE) throw new Error("Asked about a linked copy");
  return node.type === "Gone";
};

/** A site whose every place holds a section with `inside` in it, and `shared` as its shared section. */
function siteHolding(inside: (at: string) => NodeDoc[], shared: NodeDoc, copies = [copy("copy")]) {
  const site = testSite([section("home", inside("home")), ...copies], {
    layout: {
      header: [section("header", inside("header"))],
      footer: [section("footer", inside("footer"))],
    },
    sharedSections: { [HOURS]: { id: HOURS, name: "Hours", section: shared } },
    collections: {
      [BLOG]: {
        id: BLOG,
        preset: "blog",
        name: "Blog",
        folder: "blog",
        fields: [],
        design: {
          before: [section("above", inside("above"))],
          after: [section("below", inside("below"))],
        },
      },
    },
  });
  return site;
}

const idsOf = (site: SiteDoc) => {
  const ids: string[] = [];
  eachElement(site, (node) => ids.push(node.props.id));
  return ids;
};

describe("withoutNodes", () => {
  it("takes an element out with everything in it, at any depth, telling of the outermost", () => {
    const told: string[] = [];
    const nodes = [
      gone("top", { content: [gone("in-top"), section("in-top-too")] }),
      section("kept", [gone("deep"), section("deeper", [gone("deepest")])]),
    ];

    const left = withoutNodes(nodes, leaves, (node) => told.push(node.props.id));

    expect(left).toEqual([section("kept", [section("deeper")])]);
    expect(told).toEqual(["top", "deep", "deepest"]);
  });

  it("keeps an element set to Don't publish as it is, with what's in it", () => {
    const nodes = [
      gone("a", { hidden: true }),
      section("b", [gone("in-b")], { hidden: true }),
      section("c"),
    ];

    expect(withoutNodes(nodes, leaves)).toBe(nodes);
  });

  it("gives back what nothing goes from as it was, and never changes what it's given", () => {
    const kept = section("kept", [section("in-kept")]);
    const nodes = [kept, section("changed", [gone("out")])];
    const before = JSON.stringify(nodes);

    const left = withoutNodes(nodes, leaves);

    expect(left[0]).toBe(kept);
    expect(JSON.stringify(nodes)).toBe(before);
    expect(withoutNodes([kept], () => false)).toEqual([kept]);
  });
});

describe("siteWithout", () => {
  it("takes elements out everywhere they're kept", () => {
    const site = siteHolding((at) => [gone(`${at}-gone`)], section("shared", [gone("s-gone")]));

    expect(idsOf(siteWithout(site, leaves))).toEqual([
      "header",
      "footer",
      "home",
      "copy",
      "shared",
      "above",
      "below",
    ]);
  });

  it("is the site itself with nothing to take out, its linked copies left alone", () => {
    const site = siteHolding(() => [], section("shared"));

    expect(siteWithout(site, leaves)).toBe(site);
  });

  it("takes the copies of a shared section that goes, but not one set to Don't publish", () => {
    const site = siteHolding(() => [], gone("shared"), [
      copy("shown"),
      copy("hidden", { hidden: true, anchorSuffix: "2" }),
    ]);

    const without = siteWithout(site, leaves);

    expect(without.pages[site.homePageId]?.doc.content.map(({ props }) => props.id)).toEqual([
      "home",
      "hidden",
    ]);
    // It stays as one that isn't published, so nothing in it counts.
    expect(without.sharedSections[HOURS]?.section.props.hidden).toBe(true);
    expect(site.sharedSections[HOURS]?.section.props.hidden).toBeUndefined();
  });
});

describe("snapshotWithout", () => {
  it("takes elements out of the Header, the Footer and each page, saying which and where", () => {
    const site = siteToSnapshot(
      siteHolding((at) => [gone(`${at}-gone`)], section("shared", [gone("s-gone")])),
      new Map(),
    );

    const { site: without, leftOut } = snapshotWithout(site, leaves);

    const ids = (nodes: readonly NodeDoc[] = []) => nodes.map(({ props }) => props.id);
    expect(ids(leftOut.header)).toEqual(["header-gone"]);
    expect(ids(leftOut.footer)).toEqual(["footer-gone"]);
    expect([...leftOut.pages.keys()]).toEqual(["index"]);
    expect(ids(leftOut.pages.get("index"))).toEqual(["home-gone", "copy~s-gone"]);
    expect(JSON.stringify(without)).not.toContain("gone");
    // A page nothing went from is the same one, for the page cache.
    expect(without.pages[1]).toBe(site.pages[1]);
  });

  it("is the site itself with nothing to take out", () => {
    const site = siteToSnapshot(
      siteHolding(() => [], section("shared")),
      new Map(),
    );

    expect(snapshotWithout(site, leaves).site).toBe(site);
  });
});
