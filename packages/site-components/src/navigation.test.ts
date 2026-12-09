import type { MediaId, MenuDoc, MenuItemId, PageId, SitePage } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  highlightsSectionInView,
  menuLinksToSections,
  type NavigationSite,
  navigationFor,
  pageLinksFor,
} from "./navigation.js";

const id = (value: string) => value as MenuItemId;
const page = (pageId: string) => pageId as PageId;
const emptyDoc = { root: { props: {} }, content: [] };

/** The bakery's menu (test-utils' sample site): both pages, a dropdown and a button. */
const BAKERY_MENU: MenuDoc = {
  follows: "custom",
  items: [
    { id: id("home"), kind: "page", pageId: page("home"), hidden: false },
    { id: id("about"), kind: "page", pageId: page("about"), hidden: false },
    {
      id: id("visit"),
      kind: "group",
      label: "Visit us",
      hidden: false,
      children: [
        {
          id: id("questions"),
          kind: "section",
          label: "Questions",
          link: { kind: "page", pageId: page("home"), anchor: "questions" },
          hidden: false,
        },
        {
          id: id("map"),
          kind: "link",
          label: "Find us",
          link: { kind: "url", href: "https://example.com/map", newTab: true },
          hidden: false,
        },
      ],
    },
    {
      id: id("order"),
      kind: "button",
      label: "Order a cake",
      link: { kind: "page", pageId: page("about") },
      hidden: false,
    },
  ],
};

/**
 * The bakery's pages, with a Thank you page hidden from navigation and a Team page in a folder,
 * hidden in its Page Settings.
 */
function site(menu?: MenuDoc): NavigationSite & { readonly pages: readonly SitePage[] } {
  const pages: SitePage[] = [
    { id: page("home"), path: "index", title: "Home", doc: emptyDoc },
    { id: page("about"), path: "about", title: "About us", doc: emptyDoc },
    {
      id: page("thanks"),
      path: "thanks",
      title: "Thank you",
      hideFromNavigation: true,
      doc: emptyDoc,
    },
    {
      id: page("team"),
      path: "company/team",
      title: "Team",
      navLabel: "Our team",
      hideFromNavigation: true,
      doc: emptyDoc,
    },
  ];
  return menu === undefined ? { pages } : { pages, menu };
}

/** The navigation on page `path`, and the broken links reported while making it. */
function navigation(snapshot: ReturnType<typeof site>, path = "index") {
  const shown = snapshot.pages.find((candidate) => candidate.path === path);
  if (shown === undefined) throw new Error(`no page ${path}`);
  const broken: string[] = [];
  const prefix = "../".repeat(path.split("/").length - 1);
  return { items: navigationFor(snapshot, shown, prefix, (detail) => broken.push(detail)), broken };
}

describe("pageLinksFor (HF-8)", () => {
  it("links every page, those the menu hides too, named as the menu names them, but Page not found and posts", () => {
    const snapshot = site();
    const about = snapshot.pages.find((each) => each.path === "about");
    if (about === undefined) throw new Error("no About");
    const links = pageLinksFor(
      {
        pages: [
          ...snapshot.pages,
          {
            ...about,
            id: page("missing"),
            path: "404",
            title: "Page not found",
            kind: "not-found",
          },
          { ...about, id: page("spring"), path: "blog/spring", title: "Spring", kind: "post" },
        ],
      },
      about,
      "",
    );
    expect(links.map((link) => [link.pageId, link.label, link.href, link.current])).toEqual([
      ["home", "Home", "index.html", false],
      ["about", "About us", "about.html", true],
      ["thanks", "Thank you", "thanks.html", false],
      ["team", "Our team", "company/team.html", false],
    ]);
  });
});

describe("navigationFor (F-ED-17)", () => {
  it("lists the pages in order without a menu, leaving hidden ones out", () => {
    expect(navigation(site()).items).toEqual([
      { id: "home", pageId: "home", label: "Home", href: "index.html", current: true },
      { id: "about", pageId: "about", label: "About us", href: "about.html", current: false },
    ]);
  });

  it("follows the menu: names, buttons, new tabs, dropdowns, and URLs from the page shown", () => {
    const { items } = navigation(site(BAKERY_MENU), "about");

    expect(items).toEqual([
      { id: "home", pageId: "home", label: "Home", href: "index.html", current: false },
      { id: "about", pageId: "about", label: "About us", href: "about.html", current: true },
      {
        id: "visit",
        label: "Visit us",
        current: false,
        children: [
          { id: "questions", label: "Questions", href: "index.html#questions", current: false },
          {
            id: "map",
            label: "Find us",
            href: "https://example.com/map",
            current: false,
            newTab: true,
          },
        ],
      },
      // A link to a whole page is that page's (HF-8); one to a section of it isn't.
      {
        id: "order",
        pageId: "about",
        label: "Order a cake",
        href: "about.html",
        current: true,
        button: true,
      },
    ]);
  });

  it("leaves out hidden items, pages hidden in Page Settings, links to deleted pages and empty dropdowns", () => {
    const { items, broken } = navigation(
      site({
        follows: "custom",
        items: [
          { id: id("home"), kind: "page", pageId: page("home"), label: "Start", hidden: false },
          // Hidden in the menu, and hidden in its Page Settings: both left out.
          { id: id("about"), kind: "page", pageId: page("about"), hidden: true },
          { id: id("team"), kind: "page", pageId: page("team"), hidden: false },
          {
            id: id("more"),
            kind: "group",
            label: "More",
            hidden: false,
            children: [
              {
                id: id("gone"),
                kind: "link",
                label: "Old page",
                link: { kind: "page", pageId: page("deleted") },
                hidden: false,
              },
            ],
          },
          {
            id: id("shut"),
            kind: "group",
            label: "Hidden",
            hidden: true,
            children: [{ id: id("home2"), kind: "page", pageId: page("home"), hidden: false }],
          },
        ],
      }),
      "company/team",
    );

    expect(items).toEqual([
      { id: "home", pageId: "home", label: "Start", href: "../index.html", current: false },
    ]);
    expect(broken).toEqual(["deleted"]);
  });

  it("marks a dropdown current when one of its links is the page shown", () => {
    const { items } = navigation(
      site({
        follows: "custom",
        items: [
          {
            id: id("more"),
            kind: "group",
            label: "More",
            hidden: false,
            children: [{ id: id("about"), kind: "page", pageId: page("about"), hidden: false }],
          },
        ],
      }),
      "about",
    );

    expect(items[0]).toMatchObject({ current: true, children: [{ current: true }] });
  });

  it("links to documents at their exported files, saved when so set, and reports deleted ones (1.28)", () => {
    const menu: MenuDoc = {
      follows: "custom",
      items: [
        {
          id: id("prices"),
          kind: "link",
          label: "Price list",
          link: { kind: "file", mediaId: "price-list" as MediaId, download: true },
          hidden: false,
        },
        {
          id: id("old"),
          kind: "button",
          label: "Old menu",
          link: { kind: "file", mediaId: "gone" as MediaId },
          hidden: false,
        },
      ],
    };
    const snapshot = site(menu);
    const shown = snapshot.pages.find((candidate) => candidate.path === "company/team");
    if (shown === undefined) throw new Error("no team page");
    const broken: string[] = [];

    const items = navigationFor(
      snapshot,
      shown,
      "../",
      (detail) => broken.push(detail),
      (mediaId) => (mediaId === "price-list" ? "files/price-list.pdf" : undefined),
    );

    expect(items).toEqual([
      {
        id: "prices",
        label: "Price list",
        href: "../files/price-list.pdf",
        current: false,
        download: true,
      },
    ]);
    expect(broken).toEqual(["gone"]);
  });
});

describe("menuLinksToSections (5.10)", () => {
  const home = "home" as PageId;
  const id = (name: string) => name as MenuItemId;
  const menu = (items: MenuDoc["items"]): MenuDoc => ({ follows: "custom", items });

  it("finds a section item, or a link or button to a page's section, in a dropdown too", () => {
    const toSection = { kind: "page" as const, pageId: home, anchor: "prices" };

    expect(
      menuLinksToSections(
        menu([{ id: id("s"), kind: "section", label: "Prices", link: toSection, hidden: false }]),
      ),
    ).toBe(true);
    expect(
      menuLinksToSections(
        menu([
          {
            id: id("g"),
            kind: "group",
            label: "More",
            hidden: false,
            children: [
              { id: id("b"), kind: "button", label: "Book", link: toSection, hidden: false },
            ],
          },
        ]),
      ),
    ).toBe(true);
  });

  it("finds none in page items, links elsewhere, hidden items or no menu", () => {
    const toSection = { kind: "page" as const, pageId: home, anchor: "prices" };

    expect(menuLinksToSections(undefined)).toBe(false);
    expect(
      menuLinksToSections(
        menu([
          { id: id("p"), kind: "page", pageId: home, hidden: false },
          {
            id: id("l"),
            kind: "link",
            label: "Map",
            link: { kind: "url", href: "https://example.com" },
            hidden: false,
          },
          { id: id("h"), kind: "section", label: "Prices", link: toSection, hidden: true },
          {
            id: id("g"),
            kind: "group",
            label: "More",
            hidden: true,
            children: [
              { id: id("s"), kind: "section", label: "Prices", link: toSection, hidden: false },
            ],
          },
        ]),
      ),
    ).toBe(false);
  });
});

describe("highlightsSectionInView (5.10b)", () => {
  const toSection = { kind: "page" as const, pageId: page("home"), anchor: "prices" };
  const withSection: MenuDoc = {
    follows: "custom",
    items: [{ id: id("s"), kind: "section", label: "Prices", link: toSection, hidden: false }],
  };
  const header = (props: Record<string, unknown>) => [
    { type: "Header", props: { id: "header", ...props } },
  ];

  it("is on for a menu linking to a section, as on a site from before the option", () => {
    expect(highlightsSectionInView(withSection, header({}))).toBe(true);
    expect(highlightsSectionInView(withSection, header({ sectionHighlight: true }))).toBe(true);
    expect(highlightsSectionInView(withSection, [])).toBe(true);
  });

  it("is off when the Header turns it off, or the menu links to no section", () => {
    expect(highlightsSectionInView(withSection, header({ sectionHighlight: false }))).toBe(false);
    const pagesOnly: MenuDoc = {
      follows: "pages",
      items: [{ id: id("p"), kind: "page", pageId: page("home"), hidden: false }],
    };
    expect(highlightsSectionInView(pagesOnly, header({}))).toBe(false);
  });

  it("reads the option from the Header shown, not another node with the field (#1995)", () => {
    const bar = { type: "AnnouncementBar", props: { id: "bar", sectionHighlight: false } };
    expect(highlightsSectionInView(withSection, [bar, ...header({})])).toBe(true);
    const hidden = header({ sectionHighlight: false, hidden: true });
    expect(highlightsSectionInView(withSection, hidden)).toBe(true);
  });
});
