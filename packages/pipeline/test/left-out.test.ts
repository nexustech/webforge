import type {
  CollectionId,
  NodeDoc,
  SharedSectionId,
  SitePage,
  SiteSnapshot,
} from "@webforge/model";
import { pageId, siteToSnapshot } from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import {
  drawnForBuild,
  leftOutBy,
  siteLibrary,
  withStoredComponents,
} from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildWarning } from "../src/export-context.js";
import { itemHtml } from "../src/item-html.js";
import { loadNodeResources } from "../src/node-resources.js";
import { createPipeline } from "../src/pipeline.js";
import type { PipelineResources } from "../src/resources.js";
import { buildEvents, buildSite } from "../src/site-build/run.js";
import type { BuiltSite } from "../src/site-build/types.js";

// What a build leaves out for want of a component to draw it with is out of the site before
// anything reads it (#2791): the page is as it would be without the item.

/** Every list of elements the builds of a test drew. */
const drawn = vi.hoisted(() => ({ regions: [] as unknown[] }));

vi.mock("@webforge/site-components", async (original) => {
  const actual = await original<typeof import("@webforge/site-components")>();
  return {
    ...actual,
    renderPage: (...args: Parameters<typeof actual.renderPage>) => {
      drawn.regions.push(args[0].header, args[0].content, args[0].footer);
      return actual.renderPage(...args);
    },
  };
});

const OWN = testComponent("pricecard0000000", { label: "Price card", place: "section" });
// Nothing drawn for it, as one that shows nothing with its values.
const library = withStoredComponents(siteLibrary, [OWN], drawnForBuild({}));

/** An item of each kind a build leaves out. */
const KINDS = [
  ["a component the list lacks", "NoSuchComponent"],
  ["one of the site's own components", OWN.type],
] as const;

let resources: PipelineResources;
beforeAll(async () => {
  resources = await loadNodeResources();
}, scaledTestTimeout(60_000));
beforeEach(() => {
  drawn.regions = [];
});

const text = (site: BuiltSite, path: string) => new TextDecoder().decode(site.files.get(path));

/** The sample site with its home page, and its Header, changed. */
function siteWith(
  home: readonly NodeDoc[],
  header: (nodes: readonly NodeDoc[]) => NodeDoc[] = (nodes) => [...nodes],
): SiteSnapshot {
  const site = sampleSite();
  return {
    ...site,
    layout: { ...site.layout, header: header(site.layout.header) },
    pages: site.pages.map((page) =>
      page.path === "index" ? { ...page, doc: { ...page.doc, content: [...home] } } : page,
    ),
  };
}

const hero = testNode("Hero", "hero", {
  title: "Fresh bread",
  variant: "background",
  image: { mediaId: "hero-photo" },
});

describe.each(KINDS)("a build of a site with %s (#2791)", (_kind, type) => {
  it(
    "draws the section after it as the page's first, the Header joined to it",
    async () => {
      const joined = (nodes: readonly NodeDoc[]) =>
        nodes.map((node) =>
          node.type === "Header"
            ? { ...node, props: { ...node.props, background: "section" } }
            : node,
        );
      const first = testNode(type, "gone", { content: [testNode("Heading", "h", { text: "Hi" })] });

      const without = await buildSite(siteWith([hero], joined), library, resources);
      const withIt = await buildSite(siteWith([first, hero], joined), library, resources);

      expect(text(withIt, "index.html")).toBe(text(without, "index.html"));
      expect(text(withIt, "index.html")).toContain('fetchPriority="high"');
      expect([...withIt.files.keys()]).toEqual([...without.files.keys()]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "makes no thank-you page for a form in it, nor gives the form a name in Netlify Forms",
    async () => {
      const form = (id: string) => testNode("Form", id, { label: "Contact" });
      const site = (home: readonly NodeDoc[]): SiteSnapshot => {
        const base = siteWith(home);
        return {
          ...base,
          formService: { kind: "netlify" },
          pages: base.pages.filter(({ path }) => path === "index"),
          layout: { header: [], footer: [] },
          menu: undefined,
        };
      };
      const held = testNode(type, "gone", { content: [form("held")] });
      const netlify = { host: "netlify" } as const;

      const none = await buildSite(site([held]), library, resources, netlify);
      const real = await buildSite(site([held, form("real")]), library, resources, netlify);

      expect([...none.files.keys()]).not.toContain("thank-you.html");
      expect([...real.files.keys()]).toContain("thank-you.html");
      expect(text(real, "index.html")).toContain(' name="Contact"');
      expect(text(real, "index.html")).not.toContain("Contact 2");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes and reports nothing of one set to Don't publish as well (#2872)",
    async () => {
      const held = [
        testNode("Form", "form", { label: "Contact" }),
        testNode("Button", "dead", { label: "Go", link: { kind: "page", pageId: "gone" } }),
        testNode("Image", "picture", { image: { mediaId: "deleted" } }),
      ];
      const both = testNode(type, "both", { hidden: true, content: held });

      const without = await buildSite(siteWith([hero]), library, resources);
      const withIt = await buildSite(siteWith([both, hero]), library, resources);

      expect(withIt.report.warnings).toEqual(without.report.warnings);
      expect([...withIt.files.keys()]).toEqual([...without.files.keys()]);
      expect(text(withIt, "index.html")).toBe(text(without, "index.html"));
    },
    scaledTestTimeout(60_000),
  );

  it("shows nothing of it, or of what's in it, in the CSS tab", () => {
    const site = siteWith([
      testNode(type, "gone", { content: [testNode("Heading", "held", { text: "Hi" })] }),
      hero,
    ]);

    expect(itemHtml(site, library, new Map(), "home", "gone")).toBe("");
    expect(itemHtml(site, library, new Map(), "home", "held")).toBe("");
    expect(itemHtml(site, library, new Map(), "home", "nothing")).toBeUndefined();
    expect(itemHtml(site, library, new Map(), "home", "hero")).toBe(
      itemHtml(siteWith([hero]), library, new Map(), "home", "hero"),
    );
  });
});

const HOURS = "shared-hours" as SharedSectionId;
const BLOG = "blog" as CollectionId;
const POST = pageId("post-1");

/** A site with an item of each kind in every place, at the top and in a slot. */
function siteWithThemEverywhere(): SiteSnapshot {
  const items = (at: string): NodeDoc[] => [
    ...KINDS.map(([, type], index) => testNode(type, `${at}-${index}`)),
    testNode("Section", `${at}-section`, {
      content: KINDS.map(([, type], index) => testNode(type, `${at}-in-${index}`)),
    }),
  ];
  const site = testSite(
    [
      ...items("home"),
      { type: "SharedSectionCopy", props: { id: "copy", sharedSectionId: HOURS } },
    ],
    {
      layout: { header: items("header"), footer: items("footer") },
      sharedSections: {
        [HOURS]: {
          id: HOURS,
          name: "Hours",
          section: testNode("Section", "shared", {
            content: KINDS.map(([, type], index) => testNode(type, `shared-${index}`)),
          }),
        },
      },
      collections: {
        [BLOG]: {
          id: BLOG,
          preset: "blog",
          name: "Blog",
          folder: "blog",
          fields: [{ name: "date", label: "Date", kind: "date" }],
          design: { before: items("above"), after: items("below") },
        },
      },
      components: { [OWN.id]: OWN },
    },
  );
  site.pages[POST] = {
    id: POST,
    kind: "page",
    slug: POST,
    folder: "blog",
    title: "A post",
    collection: BLOG,
    entry: { date: "2026-01-01" },
    settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
    doc: { root: { props: {} }, content: items("post") },
  };
  site.pageOrder.push(POST);
  return siteToSnapshot(site, new Map());
}

/** The elements of `value`, at any depth, that a build leaves out: item by item, missing none. */
function leftOutIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(leftOutIn);
  if (typeof value !== "object" || value === null) return [];
  const { type, props } = value as Partial<NodeDoc>;
  const own =
    typeof type === "string" &&
    props !== undefined &&
    leftOutBy(library.components, value as NodeDoc) !== undefined
      ? [props.id]
      : [];
  return [...own, ...Object.values(value).flatMap(leftOutIn)];
}

describe("what a build draws (#2791)", () => {
  it.each(["export", "preview"] as const)(
    "is never an item it leaves out, wherever the item is kept, in a build for %s",
    async (mode) => {
      const site = siteWithThemEverywhere();
      // The renderer drops one it's given without a word, so this is what tells of a missed place.
      expect(leftOutIn([site.layout, site.pages]).length).toBeGreaterThan(20);

      const events = buildEvents(site, library, resources, { mode });
      while ((await events.next()).done !== true);

      expect(drawn.regions.length).toBeGreaterThanOrEqual(9);
      expect(leftOutIn(drawn.regions)).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );
});

describe("a build's report (#2791)", () => {
  const [gone, own] = KINDS.map(([, type]) => type) as [string, string];
  const placing = (at: string): NodeDoc[] => [
    testNode(gone, `${at}-gone`),
    testNode(own, `${at}-own`),
    testNode("Image", `${at}-image`, { image: { mediaId: "deleted" } }),
  ];
  const reported = new Set(["item-left-out", "item-nothing-shown", "missing-image"]);
  const linesOf = (built: BuiltSite) =>
    built.report.warnings.filter(({ code }) => reported.has(code));
  const pageOf = (path: string, more: Partial<SitePage> = {}) => ({
    id: path,
    path,
    title: path,
    doc: { root: { props: {} }, content: [] },
    ...more,
  });
  const siteOf = (pages: readonly SitePage[]): SiteSnapshot => ({
    ...sampleSite(),
    media: [],
    layout: { header: placing("header"), footer: placing("footer") },
    pages,
  });
  const inPlace = (place: BuildWarning["place"]) => [
    { code: "item-left-out", page: "", place, detail: "" },
    { code: "item-nothing-shown", page: "", place, detail: "Price card" },
    { code: "missing-image", page: "", place, detail: "deleted" },
  ];

  it(
    "says once what the Header and Footer lack, however many pages show them, built again too",
    async () => {
      const site = siteOf([
        pageOf("index"),
        pageOf("about", { hideHeader: true }),
        pageOf("contact", { doc: { root: { props: {} }, content: placing("page") } }),
      ]);
      // Two builds of one site, whose second takes its pages from the first's cache.
      const pipeline = createPipeline();
      const build = async () => {
        for await (const event of pipeline.build(site, library, resources, { mode: "export" })) {
          if (event.stage === "done") return event.site;
        }
        throw new Error("The build gave no site");
      };
      const expected = [
        ...inPlace("header"),
        ...inPlace("footer"),
        { code: "item-left-out", page: "contact", detail: "" },
        { code: "item-nothing-shown", page: "contact", detail: "Price card" },
        { code: "missing-image", page: "contact", detail: "deleted" },
      ];

      const first = await build();
      const again = await build();

      for (const built of [first, again]) {
        expect(linesOf(built)).toHaveLength(expected.length);
        expect(linesOf(built)).toEqual(expect.arrayContaining(expected));
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "says nothing of a Header or Footer no page shows",
    async () => {
      const site = siteOf([pageOf("index", { hideHeader: true, hideFooter: true })]);

      expect(linesOf(await buildSite(site, library, resources))).toEqual([]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "says once that a page's share picture is gone, though the page places it too",
    async () => {
      const content = [testNode("Image", "i", { image: { mediaId: "deleted" } })];
      const site = {
        ...siteOf([
          pageOf("index", { shareImage: "deleted", doc: { root: { props: {} }, content } }),
        ]),
        layout: { header: [], footer: [] },
      };

      expect(linesOf(await buildSite(site, library, resources))).toEqual([
        { code: "missing-image", page: "index", detail: "deleted" },
      ]);
    },
    scaledTestTimeout(60_000),
  );
});
