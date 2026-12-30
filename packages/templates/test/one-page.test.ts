import {
  anchorsIn,
  DEFAULT_THEME,
  type NodeDoc,
  type PageId,
  RICH_TEXT_PAGE_LINK,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
  siteDocSchema,
} from "@webforge/model";
import { checkSite } from "@webforge/site-check";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { readTemplate, readTemplates } from "../src/node.js";
import { mergeIntoHome } from "../src/one-page.js";
import { recipesFor } from "../src/recipes.js";
import { retargetLinks } from "../src/retarget-links.js";
import { siteFromTemplate } from "../src/template.js";

// One-page sites (GA10, 5.9): the quick start's *One page* makes the pages sections of the home
// page, with a section link in the menu for each.

const templates = readTemplates();

/** Every element's id on `nodes`, slots included. */
function idsIn(nodes: readonly NodeDoc[]): string[] {
  return nodes.flatMap((node) => [
    node.props.id,
    ...Object.values(node.props).flatMap((value) =>
      Array.isArray(value) &&
      value.every((item) => typeof item === "object" && item !== null && "props" in item)
        ? idsIn(value as NodeDoc[])
        : [],
    ),
  ]);
}

/** The links Site Check finds broken in `site`. */
const brokenLinks = (site: SiteDoc) =>
  checkSite({ site, catalogue: CATALOGUE }, "export").results.find(
    (each) => each.rule === "brokenLinks",
  )?.findings;

describe("a one-page site from every template", () => {
  for (const { template, images } of templates) {
    it(`${template.id}: the home page holds every page's sections, linked from the menu`, () => {
      const recipes = template.category === null ? [] : recipesFor(template.category);
      const site = siteFromTemplate(template, images, {
        name: "Rosa's",
        theme: DEFAULT_THEME,
        pages: { leaveOut: [], recipes: recipes.map((recipe) => recipe.id), onePage: true },
      });

      expect(siteDocSchema.parse(site)).toEqual(site);
      // Page not found is left, and a privacy page, which stays a page of its own (#1634).
      const stay = template.site.pageOrder.filter((id) => {
        const page = template.site.pages[id];
        return page?.kind !== "page" || page.settings.privacy === true;
      });
      expect(site.pageOrder).toEqual([site.homePageId, ...stay]);
      const home = site.pages[site.homePageId]?.doc.content ?? [];
      // One Hero at most, and every element with an id of its own.
      expect(home.filter((node) => node.type === "Hero").length).toBeLessThanOrEqual(1);
      // The hours and contact details once at most, too (#1558).
      expect(
        home.filter((node) => node.type === "ContactDetails").length,
        template.id,
      ).toBeLessThanOrEqual(1);
      const ids = idsIn(home);
      expect(new Set(ids).size).toBe(ids.length);
      // A section link for each page that was merged, in page order, to an anchor on the page.
      const merged = template.site.pageOrder.length - 1 - stay.length + recipes.length;
      expect(site.menu.follows).toBe("custom");
      const [first, ...rest] = site.menu.items;
      expect(first).toMatchObject({ kind: "page", pageId: site.homePageId });
      const sections = rest.filter((item) => item.kind === "section");
      expect(sections).toHaveLength(merged);
      const anchors = anchorsIn(home);
      for (const item of sections) {
        expect(item.link.pageId).toBe(site.homePageId);
        expect(anchors.has(item.link.anchor), item.label).toBe(true);
      }
      expect(new Set(sections.map((item) => item.link.anchor)).size).toBe(sections.length);
      // The Header stays in reach, and nothing links anywhere that isn't there.
      expect(site.layout.header.find((node) => node.type === "Header")?.props.sticky).toBe(true);
      expect(brokenLinks(site)).toEqual([]);
    });
  }
});

describe("mergeIntoHome on the Café template (#1558)", () => {
  it("shows the hours and contact details once, where a page that starts with them is linked", () => {
    const { template, images } = readTemplate("cafe");
    const site = siteFromTemplate(template, images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      pages: { leaveOut: [], recipes: [], onePage: true },
    });
    const home = site.pages[site.homePageId]?.doc.content ?? [];
    expect(home.filter((node) => node.type === "ContactDetails")).toHaveLength(1);
    expect(
      site.menu.items.find((item) => item.kind === "section" && item.label === "Visit us"),
    ).toMatchObject({ link: { pageId: site.homePageId, anchor: "find-us" } });
    // The rest of Visit us still comes along.
    expect(home.slice(-2).map((node) => node.type)).toEqual(["Faq", "ContactForm"]);
  });

  it("gives a page with nothing else no menu item, and sends its links to Home's details", () => {
    const { template } = readTemplate("cafe");
    const site = structuredClone(template.site);
    const visit = site.pages["cafe-visit" as PageId];
    if (visit !== undefined) visit.doc.content = visit.doc.content.slice(0, 1);
    const hero = site.pages[site.homePageId]?.doc.content[0];
    if (hero !== undefined) hero.props.buttonLink = { kind: "page", pageId: "cafe-visit" };
    mergeIntoHome(site);
    expect(
      site.menu.items.flatMap((item) => (item.kind === "section" ? [item.label] : [])),
    ).not.toContain("Visit us");
    expect(site.pages[site.homePageId]?.doc.content[0]?.props.buttonLink).toMatchObject({
      pageId: site.homePageId,
      anchor: "find-us",
    });
  });

  it("sends a page's links to Home's details when only its banner came before its own", () => {
    const { template } = readTemplate("cafe");
    const site = structuredClone(template.site);
    const visit = site.pages["cafe-visit" as PageId];
    const hero = site.pages[site.homePageId]?.doc.content[0];
    if (visit === undefined || hero === undefined) throw new Error("Café has changed");
    const banner = structuredClone(hero);
    banner.props.id = "visit-banner";
    visit.doc.content = [banner, ...visit.doc.content.slice(0, 1)];
    hero.props.buttonLink = { kind: "page", pageId: "cafe-visit" };
    mergeIntoHome(site);
    expect(site.pages[site.homePageId]?.doc.content[0]?.props.buttonLink).toMatchObject({
      pageId: site.homePageId,
      anchor: "find-us",
    });
  });

  it("keeps a page's contact details when Home's are hidden", () => {
    const { template } = readTemplate("cafe");
    const site = structuredClone(template.site);
    const details = site.pages[site.homePageId]?.doc.content.find(
      (node) => node.type === "ContactDetails",
    );
    if (details !== undefined) details.props.hidden = true;
    mergeIntoHome(site);
    const shown = (site.pages[site.homePageId]?.doc.content ?? []).filter(
      (node) => node.type === "ContactDetails" && node.props.hidden !== true,
    );
    expect(shown).toHaveLength(1);
    const item = site.menu.items.find(
      (each) => each.kind === "section" && each.label === "Visit us",
    );
    expect(item).toMatchObject({ link: { anchor: shown[0]?.props.advanced?.anchorId } });
  });

  it("keeps a page's contact details when Home's show only the hours", () => {
    const { template } = readTemplate("cafe");
    const site = structuredClone(template.site);
    const details = site.pages[site.homePageId]?.doc.content.find(
      (node) => node.type === "ContactDetails",
    );
    if (details !== undefined) details.props.showContact = false;
    mergeIntoHome(site);
    const home = site.pages[site.homePageId]?.doc.content ?? [];
    expect(home.filter((node) => node.type === "ContactDetails")).toHaveLength(2);
  });
});

describe("mergeIntoHome on the Launch template (#1634)", () => {
  const { template, images } = readTemplate("launch");
  const make = (leaveOut: string[] = []) =>
    siteFromTemplate(template, images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      business: {},
      pages: { leaveOut, recipes: [], onePage: true },
    });
  const PRIVACY = "launch-privacy" as PageId;

  it("keeps the privacy page as it was, linked from the Footer and not the menu", () => {
    const site = make();
    const separate = siteFromTemplate(template, images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      business: {},
    });
    expect(site.pages[PRIVACY]).toEqual(separate.pages[PRIVACY]);
    const footer = site.layout.footer.find((node) => node.type === "Footer");
    expect(footer?.props.links).toEqual([PRIVACY]);
    expect(site.menu.items.map((item) => ("label" in item ? item.label : item.kind))).toEqual([
      "page",
      "Pricing",
      "About us",
      "Contact",
    ]);
    // Site Check finds the page, as it asks of a site that takes sign-ups.
    const { results } = checkSite({ site, catalogue: CATALOGUE }, "export");
    expect(results.find((each) => each.rule === "privacyPage")?.findings).toEqual([]);
  });

  it("loses it, and the link to it, when it's left out", () => {
    const site = make([PRIVACY]);
    expect(site.pages[PRIVACY]).toBeUndefined();
    const footer = site.layout.footer.find((node) => node.type === "Footer");
    expect(footer?.props.links).toEqual([]);
  });
});

describe("mergeIntoHome on the Trades template", () => {
  const trades = readTemplate("trades");
  const make = (leaveOut: string[] = [], recipes: string[] = []) =>
    siteFromTemplate(trades.template, trades.images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      pages: { leaveOut, recipes, onePage: true },
    });

  it("puts each page's sections after the home page's, in order, the first named after its page", () => {
    const site = make([], ["trades-faq"]);
    const home = site.pages[site.homePageId]?.doc.content ?? [];
    const before = trades.template.site.pages[trades.template.site.homePageId]?.doc.content ?? [];

    // The home page's own first, its links now to sections on it.
    const shape = (nodes: readonly NodeDoc[]) => nodes.map((node) => [node.type, node.props.id]);
    expect(shape(home.slice(0, before.length))).toEqual(shape(before));
    const labels = site.menu.items.slice(1).map((item) => item.label);
    const pages = trades.template.site.pageOrder.slice(1, -1);
    expect(labels).toEqual([...pages.map((id) => trades.template.site.pages[id]?.title), "FAQ"]);
    // Contact stays hidden, as the template hides it for its Header's button (HF-2), which goes to its
    // section now.
    expect(site.menu.items.filter((item) => item.hidden).map((item) => item.label)).toEqual([
      "Contact",
    ]);
    expect(site.layout.header[0]?.props.buttonLink).toEqual({
      kind: "page",
      pageId: site.homePageId,
      anchor: "contact",
    });
    const anchors = home
      .map((node) => node.props.advanced?.anchorId)
      .filter((anchor) => anchor !== undefined);
    expect(anchors.at(-1)).toBe("faq");
  });

  it("sends links to a page to its section on the home page", () => {
    const site = make();
    const contact = site.menu.items.find((item) => item.label === "Contact");
    if (contact?.kind !== "section") throw new Error("No Contact section in the menu");

    expect(JSON.stringify(site.pages)).not.toContain('"pageId":"trades-contact"');
    const hero = site.pages[site.homePageId]?.doc.content.find((node) => node.type === "Hero");
    expect(hero?.props.buttonLink).toEqual({
      kind: "page",
      pageId: site.homePageId,
      newTab: false,
      anchor: contact.link.anchor,
    });
  });

  it("leaves out the pages unticked, with the buttons to them (#3089)", () => {
    const site = make(["trades-contact"]);

    expect(site.menu.items.map((item) => item.label)).not.toContain("Contact");
    expect(JSON.stringify(site.pages)).not.toContain("trades-contact");
    const hero = site.pages[site.homePageId]?.doc.content.find((node) => node.type === "Hero");
    expect(hero?.props).toMatchObject({ buttonLabel: "" });
    expect(hero?.props).not.toHaveProperty("buttonLink");
    expect(brokenLinks(site)).toEqual([]);
  });

  it("names a page's first section of its own, not a shared section's copy before it", () => {
    const site = siteFromTemplate(trades.template, trades.images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      pages: { leaveOut: [], recipes: [] },
    });
    const HOURS = "shared-hours" as SharedSectionId;
    site.sharedSections = {
      [HOURS]: {
        id: HOURS,
        name: "Opening hours",
        section: { type: "Section", props: { id: "hours", content: [] } },
      },
    };
    const about = site.pages[site.pageOrder[1] as PageId];
    if (about === undefined) throw new Error("No second page");
    about.doc.content.unshift({
      type: SHARED_COPY_TYPE,
      props: { id: "copy", sharedSectionId: HOURS },
    });

    mergeIntoHome(site);

    const home = site.pages[site.homePageId]?.doc.content ?? [];
    const copy = home.findIndex((node) => node.type === SHARED_COPY_TYPE);
    expect(home[copy]?.props.advanced).toBeUndefined();
    const named = home[copy + 1];
    expect(named?.type).toBe(about.doc.content[1]?.type);
    const section = site.menu.items[1];
    expect(section?.kind === "section" && section.link.anchor).toBe(
      named?.props.advanced?.anchorId,
    );
  });

  it("changes nothing without One page", () => {
    const site = siteFromTemplate(trades.template, trades.images, {
      name: "Rosa's",
      theme: DEFAULT_THEME,
      pages: { leaveOut: [], recipes: [] },
    });

    expect(site.pageOrder).toEqual(trades.template.site.pageOrder);
    expect(site.menu.follows).toBe("pages");
  });
});

describe("retargetLinks", () => {
  /** A site whose home page links to `about` in a button and in rich text, with an anchor. */
  function linking(): SiteDoc {
    const site = structuredClone(readTemplate("blank").template.site);
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    home.doc.content = [
      {
        type: "Button",
        props: {
          id: "button",
          label: "Go",
          link: { kind: "page", pageId: "about", anchor: "team" },
        },
      },
      {
        type: "Text",
        props: { id: "text", text: `<p><a href="${RICH_TEXT_PAGE_LINK}about#team">Team</a></p>` },
      },
    ];
    return site;
  }

  it("sends a page's links to its section, or to a section of it that came along", () => {
    const moved = linking();
    retargetLinks(moved, new Map([["about", "about-us"]]), (_page, anchor) => anchor === "team");
    const kept = moved.pages[moved.homePageId]?.doc.content;
    expect(kept?.[0]?.props.link).toEqual({
      kind: "page",
      pageId: moved.homePageId,
      anchor: "team",
    });
    expect(kept?.[1]?.props.text).toContain(`${RICH_TEXT_PAGE_LINK}${moved.homePageId}#team"`);

    const lost = linking();
    retargetLinks(lost, new Map([["about", "about-us"]]));
    const content = lost.pages[lost.homePageId]?.doc.content;
    expect(content?.[0]?.props.link).toEqual({
      kind: "page",
      pageId: lost.homePageId,
      anchor: "about-us",
    });
    expect(content?.[1]?.props.text).toContain(
      `${RICH_TEXT_PAGE_LINK}${lost.homePageId}#about-us"`,
    );

    // A page it has no section for keeps its links: they never go to the top of the home page.
    const other = linking();
    retargetLinks(other, new Map([["contact", "contact"]]));
    expect(other).toEqual(linking());
  });
});
