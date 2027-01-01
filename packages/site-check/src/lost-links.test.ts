import {
  type CollectionId,
  type PageEntry,
  type PageId,
  pageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE, catalogueWith } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { checkSite } from "./check.js";
import { type LinkRule, type LostLink, linksLeftBehind, stillLost } from "./lost-links.js";

const ABOUT = pageId("about");
const WINTER = pageId("winter");
const HOURS = "hours" as SharedSectionId;
const BLOG = "blog" as CollectionId;
const LINK_RULES: ReadonlySet<string> = new Set<LinkRule>([
  "brokenLinks",
  "leftOutLinks",
  "draftLinks",
  "unpublishedLinks",
]);

const section = (id: string, anchorId?: string, props: Record<string, unknown> = {}) =>
  testNode("Section", id, {
    content: [],
    ...(anchorId === undefined ? {} : { advanced: { anchorId } }),
    ...props,
  });
const button = (id: string, link: object, props: Record<string, unknown> = {}) =>
  testNode("Button", id, { label: "More", link, ...props });
const to = (page: PageId, anchor?: string) => ({
  kind: "page",
  pageId: page,
  ...(anchor === undefined ? {} : { anchor }),
});
const textTo = (...hrefs: string[]) =>
  `<p>${hrefs.map((href) => `<a href="webforge:page/${href}">See</a>`).join(" and ")}</p>`;

/**
 * A site whose About page has a section, *Prices*, that the menu, the Header, the home page (twice
 * in one text), a shared section the home page shows, and a Blog's design link to; and a page,
 * *Winter*, that the menu and a button link to whole.
 */
function bakery(): SiteDoc {
  const site = testSite([
    section("intro"),
    testNode("Text", "words", {
      text: textTo(`${ABOUT}#prices`, `${ABOUT}#prices`),
    }),
    button("winter-button", to(WINTER)),
    testNode(SHARED_COPY_TYPE, "copy", { sharedSectionId: HOURS }),
  ]);
  const home = pageIn(site, site.homePageId);
  const page = (id: PageId, title: string, content: PageEntry["doc"]["content"]): PageEntry => ({
    ...home,
    id,
    slug: id,
    title,
    doc: { root: { props: {} }, content },
  });
  const post = page(pageId("post"), "Post", []);
  return {
    ...site,
    layout: {
      header: [testNode("Header", "header", { button: true, buttonLink: to(ABOUT, "prices") })],
      footer: [testNode("Footer", "footer", {})],
    },
    pages: {
      ...site.pages,
      [ABOUT]: page(ABOUT, "About", [
        section("prices", "prices", { content: [button("inside", to(ABOUT, "prices"))] }),
        section("team", "team"),
      ]),
      [WINTER]: page(WINTER, "Winter menu", []),
      [post.id]: { ...post, folder: "blog", collection: BLOG },
    },
    pageOrder: [...site.pageOrder, ABOUT, WINTER, post.id],
    menu: {
      follows: "custom",
      items: [
        { id: "m-about" as never, hidden: false, kind: "page", pageId: ABOUT },
        { id: "m-winter" as never, hidden: false, kind: "page", pageId: WINTER },
        {
          id: "m-prices" as never,
          hidden: false,
          kind: "section",
          label: "Prices",
          link: to(ABOUT, "prices"),
        } as never,
      ],
    },
    sharedSections: {
      [HOURS]: {
        id: HOURS,
        name: "Hours",
        section: section("shared", "hours", {
          content: [button("in-shared", to(ABOUT, "prices"))],
        }),
      },
    },
    collections: {
      [BLOG]: {
        id: BLOG,
        preset: "blog",
        name: "News",
        folder: "blog",
        fields: [],
        design: { before: [button("in-design", to(ABOUT, "prices"))], after: [] },
      },
    },
  };
}

function pageIn(site: SiteDoc, id: PageId): PageEntry {
  const page = site.pages[id];
  if (page === undefined) throw new Error(`no page ${id}`);
  return page;
}

/** `site` with `change` made to a copy of it. */
function changed(site: SiteDoc, change: (draft: SiteDoc) => void): SiteDoc {
  const copy = JSON.parse(JSON.stringify(site)) as SiteDoc;
  change(copy);
  return copy;
}

const seen = (site: SiteDoc, catalogue = CATALOGUE) => ({ site, catalogue });

/** How many more findings each rule of links has after a step, for those with any. */
function rise(before: SiteDoc, after: SiteDoc, catalogue = CATALOGUE) {
  const counts = (site: SiteDoc) =>
    new Map(
      checkSite({ site, catalogue }, "publish").results.map(({ rule, findings }) => [
        rule,
        findings.length,
      ]),
    );
  const was = counts(before);
  return Object.fromEntries(
    [...counts(after)].flatMap(([rule, count]) => {
      const more = count - (was.get(rule) ?? 0);
      return LINK_RULES.has(rule) && more > 0 ? [[rule, more]] : [];
    }),
  );
}

const byRule = (links: readonly LostLink[]) =>
  Object.fromEntries(
    [...Map.groupBy(links, ({ rule }) => rule)].map(([rule, of]) => [rule, of.length]),
  );

const places = (links: readonly LostLink[]) => links.map(({ on, nodeId }) => `${on}/${nodeId}`);

const content = (site: SiteDoc, id: PageId = ABOUT) => pageIn(site, id).doc.content;
const first = (site: SiteDoc) => {
  const [node] = content(site);
  if (node === undefined) throw new Error("no section");
  return node;
};
const deletePrices = (site: SiteDoc) => void content(site).shift();
const hidePrices = (site: SiteDoc) => {
  first(site).props.hidden = true;
};

describe("linksLeftBehind (#2873)", () => {
  const site = bakery();
  const EVERYWHERE = [
    "menu/m-prices",
    "header/header",
    `${site.homePageId}/words`,
    `${site.homePageId}/words`,
    `${HOURS}/in-shared`,
    `${BLOG}/in-design`,
  ];

  it("starts from a site with no link lost", () => {
    expect(rise(testSite(), site)).toEqual({});
  });

  it("finds every link to a section that was deleted, but not one inside it", () => {
    const after = changed(site, deletePrices);
    const lost = linksLeftBehind(seen(site), seen(after));
    expect(places(lost)).toEqual(EVERYWHERE);
    expect(byRule(lost)).toEqual({ brokenLinks: 6 });
  });

  it("finds them for one set to Don't publish, under that rule", () => {
    const lost = linksLeftBehind(seen(site), seen(changed(site, hidePrices)));
    expect(places(lost)).toEqual(EVERYWHERE);
    expect(byRule(lost)).toEqual({ unpublishedLinks: 6 });
  });

  type Case = readonly [string, (site: SiteDoc) => void, Record<string, number>];
  const CASES: readonly Case[] = [
    ["a section deleted", deletePrices, { brokenLinks: 6 }],
    ["a section set to Don't publish", hidePrices, { unpublishedLinks: 6 }],
    [
      "a section's anchor cleared, the page left as it is",
      (draft) => {
        delete first(draft).props.advanced;
      },
      // The link inside the section is one too: it's still there.
      { brokenLinks: 7 },
    ],
    [
      "a page deleted",
      (draft) => {
        delete draft.pages[WINTER];
        draft.pageOrder = draft.pageOrder.filter((id) => id !== WINTER);
        draft.menu.items = draft.menu.items.filter(({ id }) => id !== ("m-winter" as never));
      },
      { brokenLinks: 1 },
    ],
    [
      "a page made a draft, whose menu item goes with it",
      (draft) => {
        pageIn(draft, WINTER).settings.draft = true;
      },
      { draftLinks: 1 },
    ],
    [
      "a page with a linked section made a draft, and its own links with it",
      (draft) => {
        pageIn(draft, ABOUT).settings.draft = true;
      },
      { draftLinks: 5 },
    ],
    [
      "a section nobody links to deleted",
      (draft) => {
        content(draft).pop();
      },
      {},
    ],
    [
      "a section moved to a place of its own, its anchor still on the page",
      (draft) => {
        content(draft).reverse();
      },
      {},
    ],
    [
      "a linked section deleted with another that has its anchor left",
      (draft) => {
        deletePrices(draft);
        content(draft).push(section("prices-again", "prices"));
      },
      {},
    ],
    [
      "the page holding a link deleted with the section it goes to",
      (draft) => {
        deletePrices(draft);
        content(draft, draft.homePageId).splice(1, 1);
      },
      { brokenLinks: 4 },
    ],
    [
      "the last copy of a shared section deleted: its own links are on no page",
      (draft) => {
        content(draft, draft.homePageId).pop();
      },
      {},
    ],
  ];

  it.each(CASES)("counts what Site Check's rules rise by: %s", (_what, change, expected) => {
    const after = changed(site, change);
    expect(byRule(linksLeftBehind(seen(site), seen(after)))).toEqual(expected);
    expect(rise(site, after)).toEqual(expected);
  });

  /** {@link bakery} with a button to the shared section's copy on the home page. */
  const withLinkToCopy = changed(site, (draft) => {
    content(draft).push(button("to-copy", to(draft.homePageId, "hours")));
  });
  it.each<Case>([
    [
      "the copy deleted",
      (draft) => {
        content(draft, draft.homePageId).pop();
      },
      { brokenLinks: 1 },
    ],
    [
      "the copy set to Don't publish",
      (draft) => {
        const copy = content(draft, draft.homePageId).at(-1);
        if (copy !== undefined) copy.props.hidden = true;
      },
      { unpublishedLinks: 1 },
    ],
    [
      "the shared section's own anchor gone",
      (draft) => {
        delete draft.sharedSections[HOURS]?.section.props.advanced;
      },
      { brokenLinks: 1 },
    ],
  ])("follows a link to a shared section's copy: %s", (_what, change, expected) => {
    const after = changed(withLinkToCopy, change);
    expect(byRule(linksLeftBehind(seen(withLinkToCopy), seen(after)))).toEqual(expected);
    expect(rise(withLinkToCopy, after)).toEqual(expected);
  });

  it("finds a link to a section that wasn't published, once it's deleted: it now stops a publish", () => {
    const before = changed(site, hidePrices);
    const lost = linksLeftBehind(seen(before), seen(changed(before, deletePrices)));
    expect(byRule(lost)).toEqual({ brokenLinks: 6 });
  });

  it("finds none that was lost before the step, as it's no news", () => {
    const before = changed(site, deletePrices);
    const after = changed(before, (draft) => void content(draft).shift());
    expect(linksLeftBehind(seen(before), seen(after))).toEqual([]);
  });

  it("finds none that was lost before to another page's anchor of the same name", () => {
    const before = changed(site, (draft) => {
      content(draft, draft.homePageId).push(button("lost-before", to(WINTER, "prices")));
    });
    const lost = linksLeftBehind(seen(before), seen(changed(before, deletePrices)));
    expect(places(lost)).toEqual(EVERYWHERE);
  });

  it("finds a link to a shared section whose anchor goes while every page stays the same object, as an edit leaves them", () => {
    const { sharedSections } = changed(withLinkToCopy, (draft) => {
      delete draft.sharedSections[HOURS]?.section.props.advanced;
    });
    const lost = linksLeftBehind(seen(withLinkToCopy), seen({ ...withLinkToCopy, sharedSections }));
    expect(places(lost)).toEqual([`${ABOUT}/to-copy`]);
  });

  it("finds a link to an element a build leaves out, once its component is gone", () => {
    const own = testComponent("lunchmenu0000000");
    const before = changed(site, (draft) => {
      first(draft).type = own.type;
    });
    const has = catalogueWith([own]);
    const lost = linksLeftBehind(seen(before, has), seen(before, CATALOGUE));
    expect(byRule(lost)).toEqual({ leftOutLinks: 6 });
  });

  it("finds a link to a Blog's page once the Blog is deleted", () => {
    const before = changed(site, (draft) => {
      content(draft).push(button("to-blog", { kind: "list", collectionId: BLOG }));
    });
    const after = changed(before, (draft) => {
      delete draft.collections[BLOG];
    });
    expect(places(linksLeftBehind(seen(before), seen(after)))).toEqual([`${ABOUT}/to-blog`]);
  });
});

describe("stillLost (#2873)", () => {
  const site = bakery();
  const after = changed(site, deletePrices);
  const lost = linksLeftBehind(seen(site), seen(after));
  const words = (html: string) =>
    changed(after, (draft) => {
      const text = content(draft, draft.homePageId)[1];
      if (text !== undefined) text.props.text = html;
    });
  /** How many of the links in the home page's text are lost in `now`, by rule. */
  const inWords = (now: SiteDoc) =>
    byRule(stillLost(lost, seen(now)).filter(({ nodeId }) => nodeId === "words"));

  it("finds them all again while nothing has changed", () => {
    expect(stillLost(lost, seen(after))).toEqual(lost);
  });

  it("finds none once what they went to is back, by whatever way", () => {
    expect(stillLost(lost, seen(site))).toEqual([]);
    const pasted = changed(after, (draft) => void content(draft).push(section("new", "prices")));
    expect(stillLost(lost, seen(pasted))).toEqual([]);
  });

  it("drops one pointed at a section that's shown, and keeps the one beside it", () => {
    expect(inWords(words(textTo(`${ABOUT}#team`, `${ABOUT}#prices`)))).toEqual({ brokenLinks: 1 });
    expect(inWords(words(textTo(`${ABOUT}#team`, `${ABOUT}`)))).toEqual({});
  });

  it("drops one deleted from a text, whichever it was", () => {
    expect(inWords(words(textTo(`${ABOUT}#prices`)))).toEqual({ brokenLinks: 1 });
    expect(inWords(words("<p>See</p>"))).toEqual({});
  });

  it("keeps one pointed at another section that's gone", () => {
    expect(inWords(words(textTo(`${ABOUT}#gone`, `${ABOUT}#gone`)))).toEqual({ brokenLinks: 2 });
  });

  it("keeps one pointed at a section set to Don't publish, or at a draft page, by its rule now", () => {
    const hidden = changed(words(textTo(`${ABOUT}#team`, `${WINTER}`)), (draft) => {
      const team = content(draft)[0];
      if (team !== undefined) team.props.hidden = true;
      pageIn(draft, WINTER).settings.draft = true;
    });
    expect(inWords(hidden)).toEqual({ unpublishedLinks: 1, draftLinks: 1 });
  });

  it("keeps those to a hidden section whose anchor changes and takes its links with it (#3225)", () => {
    const hidden = changed(site, hidePrices);
    const left = linksLeftBehind(seen(site), seen(hidden));
    const renamed = JSON.parse(JSON.stringify(hidden).replaceAll("#prices", "#costs")) as SiteDoc;
    first(renamed).props.advanced = { anchorId: "costs" };
    const now = stillLost(left, seen(renamed)).filter(({ nodeId }) => nodeId === "words");
    expect(byRule(now)).toEqual({ unpublishedLinks: 2 });
  });

  it("drops one whose own element, or page, is off the website: Site Check lists nothing", () => {
    const hidden = changed(after, (draft) => {
      const text = content(draft, draft.homePageId)[1];
      if (text !== undefined) text.props.hidden = true;
      draft.menu.items = draft.menu.items.map((item) => ({ ...item, hidden: true }));
      const header = draft.layout.header[0];
      if (header !== undefined) header.props.button = false;
      // The one copy of the shared section, and the one post of the Blog.
      content(draft, draft.homePageId).pop();
      pageIn(draft, pageId("post")).settings.draft = true;
    });
    expect(stillLost(lost, seen(hidden))).toEqual([]);
  });

  it("drops one whose element was deleted", () => {
    const gone = changed(after, (draft) => void content(draft, draft.homePageId).splice(1, 1));
    expect(places(stillLost(lost, seen(gone)))).not.toContain(`${site.homePageId}/words`);
  });

  describe("an element that isn't where it was", () => {
    const TEXT = 1;
    const shared = (draft: SiteDoc, id: string, element: PageEntry["doc"]["content"][number]) => {
      const key = id as SharedSectionId;
      draft.sharedSections[key] = {
        id: key,
        name: "Saved",
        section: section(`${id}-section`, undefined, { content: [element] }),
      };
    };
    const copyOf = (id: string, sharedSectionId: string) =>
      testNode(SHARED_COPY_TYPE, id, { sharedSectionId });
    /** The links of `links` to *prices* that `now` has, as Site Check lists them too. */
    const agreed = (links: readonly LostLink[], now: SiteDoc) => {
      const still = stillLost(links, seen(now));
      const listed = checkSite(seen(now), "publish")
        .results.filter(({ rule }) => LINK_RULES.has(rule))
        .reduce((sum, { findings }) => sum + findings.length, 0);
      expect(still).toHaveLength(listed);
      return places(still);
    };

    it("is followed into a shared section by its id, with both its links", () => {
      const saved = changed(after, (draft) => {
        const [text] = content(draft, draft.homePageId).splice(TEXT, 1, copyOf("new", "saved"));
        if (text !== undefined) shared(draft, "saved", text);
      });
      const now = agreed(lost, saved);
      expect(now.filter((place) => place === "saved/words")).toHaveLength(2);
      expect(now).toHaveLength(lost.length);
    });

    it("is dropped there once its links are mended, or it's off the website", () => {
      const saved = (html: string, hidden = false) =>
        changed(words(html), (draft) => {
          const [text] = content(draft, draft.homePageId).splice(TEXT, 1, copyOf("new", "saved"));
          if (text === undefined) return;
          text.props.hidden = hidden;
          shared(draft, "saved", text);
        });
      const mended = agreed(lost, saved(textTo(`${ABOUT}#team`, `${ABOUT}#prices`)));
      expect(mended.filter((place) => place === "saved/words")).toHaveLength(1);
      const off = agreed(lost, saved(textTo(`${ABOUT}#prices`, `${ABOUT}#prices`), true));
      expect(off).not.toContain("saved/words");
    });

    it("is followed from two pages whose elements have one id, as a duplicated page's do", () => {
      const twice = changed(site, (draft) => {
        content(draft, WINTER).push(button("same", to(ABOUT, "prices")));
        content(draft, pageId("post")).push(button("same", to(ABOUT, "prices")));
      });
      const gone = changed(twice, deletePrices);
      const links = linksLeftBehind(seen(twice), seen(gone));
      const saved = changed(gone, (draft) => {
        for (const [id, page] of [
          ["one", WINTER],
          ["two", pageId("post")],
        ] as const) {
          const [element] = content(draft, page).splice(-1, 1, copyOf(`copy-${id}`, id));
          if (element !== undefined) shared(draft, id, element);
        }
      });
      const now = agreed(links, saved);
      expect(now).toHaveLength(links.length);
      expect(now).toEqual(expect.arrayContaining(["one/same", "two/same"]));
    });

    it("is followed by what its links went to where each copy has a new id, in every copy", () => {
      const inHours = lost.filter(({ on }) => on === HOURS);
      expect(inHours).toHaveLength(1);
      const detached = (...ids: string[]) =>
        changed(after, (draft) => {
          const home = content(draft, draft.homePageId);
          home.pop();
          home.push(...ids.map((id) => button(id, to(ABOUT, "prices"))));
        });
      // The shared section stays in the site, with no copy left.
      expect(agreed(lost, detached("fresh"))).toContain(`${site.homePageId}/fresh`);
      const without = changed(detached("one", "two"), (draft) => {
        delete draft.sharedSections[HOURS];
      });
      const now = agreed(lost, without);
      expect(now).toContain(`${site.homePageId}/one`);
      expect(now).toContain(`${site.homePageId}/two`);
    });
  });

  it("follows a link in a list's item by the item, wherever it's moved", () => {
    const item = (id: string, anchor: string) => ({ id, text: textTo(`${ABOUT}#${anchor}`) });
    const own = testComponent("teamcards0000000", {
      label: "Cards",
      fields: {
        cards: {
          kind: "list",
          label: "Cards",
          itemLabel: "Card",
          fields: { text: { kind: "richtext", label: "Words" } },
          defaults: {},
        },
      },
      defaults: {},
    });
    const catalogue = catalogueWith([own]);
    const before = changed(site, (draft) => {
      content(draft, WINTER).push(
        testNode(own.type, "cards", { cards: [item("a", "prices"), item("b", "team")] }),
      );
    });
    const now = changed(before, deletePrices);
    const left = linksLeftBehind(seen(before, catalogue), seen(now, catalogue)).filter(
      ({ nodeId }) => nodeId === "cards",
    );
    expect(left.map((each) => each.item?.id)).toEqual(["a"]);
    const moved = changed(now, (draft) => {
      const cards = content(draft, WINTER)[0];
      if (cards !== undefined) cards.props.cards = [item("b", "team"), item("a", "prices")];
    });
    expect(stillLost(left, seen(moved, catalogue)).map((each) => each.item?.index)).toEqual([1]);
  });
});
