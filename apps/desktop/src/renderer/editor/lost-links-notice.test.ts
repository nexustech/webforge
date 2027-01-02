import { changeAnchor, ownDrawingKey, type PageEntry, type SiteDoc } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { checkSite } from "@webforge/site-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  changePageSettings,
  deleteBlog,
  deletePage,
  type PageSettingsChange,
  setDraftPage,
} from "../site/index.js";
import { ownDrawingsForTest, sessionWith } from "../testing/fixtures.js";
import { LINKED, linkedButton, linkedSite } from "../testing/linked-site.js";
import { skippedAnnouncement } from "./ask-first.js";
import { deleteSelected, toggleSelectedHidden } from "./bulk-layers.js";
import type { EditorSession } from "./editor-session.js";
import { setLayerHidden } from "./layers.js";
import { installStepNotices, LOOK_AGAIN_MS, linksLeftBy } from "./lost-links-notice.js";
import { deleteSharedSection, detachCopy, saveAsSharedSection } from "./shared-sections.js";
import type { ToastId, Toasts } from "./undo-toasts.js";

type Shown = { readonly title: string } & Parameters<Toasts["show"]>[1];

/** `session`'s notices as the window shows them: those open now, by id, as last said. */
function notices(
  session: EditorSession,
  flush: () => void = () => undefined,
  drawings: Parameters<typeof installStepNotices>[1] = ownDrawingsForTest(session),
) {
  const open = new Map<ToastId, Shown>();
  let next = 0;
  const show = vi.fn<Toasts["show"]>((title, options) => {
    const id = options.id ?? ++next;
    open.set(id, { title, ...options });
    return id;
  });
  const stop = installStepNotices(
    session,
    drawings,
    {
      show,
      dismiss(id) {
        const shown = open.get(id);
        open.delete(id);
        shown?.onDismiss();
      },
      whenOff: (listener) => {
        listener();
        return () => undefined;
      },
    },
    flush,
  );
  const texts = () => [...open.values()].map(({ title, description }) => [title, description]);
  const only = () => {
    const [first, ...others] = open.values();
    if (first === undefined || others.length > 0) throw new Error(`${open.size} notices`);
    return first;
  };
  return { open, show, stop, texts, only };
}

const homeOf = (site: SiteDoc): PageEntry => {
  const page = site.pages[site.homePageId];
  if (page === undefined) throw new Error("no home page");
  return page;
};
const site = (session: EditorSession) => session.history.document.getState();
/** Changes the site as an ordinary edit. */
const change = (session: EditorSession, recipe: (draft: SiteDoc) => void) =>
  session.edit("props", "Changed", recipe);
const remove = (session: EditorSession, id: string) => {
  session.select(id);
  deleteSelected(session);
};
/** Every link to *prices* in `draft`, going to `link` instead. */
const point = (draft: SiteDoc, link: object) => {
  const item = draft.menu.items[0];
  if (item !== undefined && "link" in item) Object.assign(item, { link });
  const header = draft.layout.header[0];
  if (header !== undefined) header.props.buttonLink = link;
  for (const { doc } of Object.values(draft.pages)) {
    for (const node of doc.content) {
      const at = node.props.link as { anchor?: string } | undefined;
      if (at?.anchor === "prices") node.props.link = link;
    }
  }
};
const settle = () => vi.advanceTimersByTime(LOOK_AGAIN_MS);

const LINK_RULES = ["brokenLinks", "leftOutLinks", "draftLinks", "unpublishedLinks"];
/** How many links Site Check lists. */
const listed = (session: EditorSession) =>
  checkSite({ site: site(session), catalogue: session.catalogue() }, "publish")
    .results.filter(({ rule }) => LINK_RULES.includes(rule))
    .reduce((sum, { findings }) => sum + findings.length, 0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const settingsOf = (page: PageEntry): PageSettingsChange => ({
  title: page.title,
  slug: page.slug,
  description: "",
  shareImage: undefined,
  hideHeader: false,
  hideFooter: false,
  hideFromNavigation: false,
  hideBackToTop: false,
});

const EVERYWHERE = "from the menu, the Header, “Home” and 3 more";

describe("the notice of the links a step leaves behind (#2873)", () => {
  type Path = readonly [string, (session: EditorSession) => void, string, string];
  const PATHS: readonly Path[] = [
    [
      "a section deleted",
      (session) => remove(session, "prices"),
      "Deleted Section",
      `6 links no longer go to the right place, ${EVERYWHERE}. Site Check lists them under Broken links.`,
    ],
    [
      "one set to Don't publish",
      (session) => setLayerHidden(session, "prices", true),
      "Kept Section off your website",
      `6 links no longer go to the right place, ${EVERYWHERE}. Site Check lists them under Links to sections that aren't published.`,
    ],
    [
      "several set to Don't publish",
      (session) => {
        session.selectElements(["prices", "team"]);
        toggleSelectedHidden(session);
      },
      "Kept 2 elements off your website",
      `6 links no longer go to the right place, ${EVERYWHERE}. Site Check lists them under Links to sections that aren't published.`,
    ],
    [
      "a page deleted",
      (session) => deletePage(session, LINKED.winter),
      "Deleted page “Winter menu”",
      "1 link no longer goes to the right place, from “About”. Site Check lists it under Broken links.",
    ],
    [
      "a page made a draft",
      (session) => setDraftPage(session, LINKED.winter, true),
      "Made “Winter menu” a draft",
      "1 link no longer goes to the right place, from “About”. Site Check lists it under Links to draft pages.",
    ],
    [
      "a page made a draft in Page Settings",
      (session) => {
        const page = site(session).pages[LINKED.winter];
        if (page === undefined) throw new Error("no page");
        changePageSettings(session, page.id, { ...settingsOf(page), draft: true });
      },
      "Changed page settings",
      "1 link no longer goes to the right place, from “About”. Site Check lists it under Links to draft pages.",
    ],
    [
      "a Blog deleted",
      (session) => deleteBlog(session, LINKED.blog),
      "Deleted blog “News”",
      "1 link no longer goes to the right place, from “About”. Site Check lists it under Broken links.",
    ],
    [
      "an anchor cleared by a step that says so, its section left where it is (#3225)",
      (session) =>
        session.edit(
          "props",
          "Changed Section anchor ID",
          (draft) => {
            const node = homeOf(draft).doc.content[0];
            if (node !== undefined) delete node.props.advanced;
          },
          { takesAway: true },
        ),
      "Changed Section anchor ID",
      `6 links no longer go to the right place, ${EVERYWHERE}. Site Check lists them under Broken links.`,
    ],
  ];

  it.each(PATHS)(
    "says them after %s, as many as Site Check lists more",
    (_what, act, title, said) => {
      const session = sessionWith(linkedSite());
      const { texts, only } = notices(session);
      const before = listed(session);

      act(session);

      expect(texts()).toEqual([[title, said]]);
      expect(listed(session) - before).toBe(Number.parseInt(said, 10));
      expect(only()).toMatchObject({ duration: Number.POSITIVE_INFINITY, closeButton: true });
      // Its Undo takes the step back, and the notice goes with it.
      only().action?.onClick();
      expect(texts()).toEqual([]);
      expect(listed(session)).toBe(before);
    },
  );

  it("stays when the anchor changes of a section set to Don't publish, until it's shown (#3225)", () => {
    const session = sessionWith(linkedSite());
    const { texts } = notices(session);
    setLayerHidden(session, "prices", true);
    const [said] = texts();

    change(session, (draft) => {
      const element = { on: draft.homePageId, nodeId: "prices" };
      expect(changeAnchor(draft, site(session), element, "our-prices")).toBe(true);
    });
    settle();
    // Its links go with it, and still to what the website leaves out.
    expect(said?.[1]).toMatch(/^6 links/);
    expect(texts()).toEqual([said]);

    setLayerHidden(session, "prices", false);
    settle();
    expect(texts()).toEqual([]);
  });

  it("leaves a delete that no link went to its ordinary notice, and any other step none", () => {
    const session = sessionWith(linkedSite());
    const { texts, only } = notices(session);
    setLayerHidden(session, "team", true);
    setLayerHidden(session, "team", false);
    change(session, (draft) => void homeOf(draft).doc.content.shift());
    expect(texts()).toEqual([]);

    remove(session, "team");
    expect(texts()).toEqual([["Deleted Section", undefined]]);
    expect(only().duration).toBeLessThan(Number.POSITIVE_INFINITY);
  });

  it("says nothing for a shared section deleted from the site, whose copies stay as sections", () => {
    const session = sessionWith(linkedSite());
    change(session, (draft) => {
      homeOf(draft).doc.content.push(linkedButton("to-hours", LINKED.contact, "hours"));
    });
    const { texts } = notices(session);
    deleteSharedSection(session, LINKED.hours);
    expect(texts()).toEqual([["Deleted shared section “Hours”", undefined]]);
    expect(listed(session)).toBe(0);
  });

  it("names no rule when Site Check lists them under several", () => {
    const session = sessionWith(linkedSite());
    const { texts } = notices(session);
    change(session, (draft) => {
      const page = draft.pages[LINKED.winter];
      if (page !== undefined) page.doc.content = [];
    });
    session.edit("remove", "Deleted both", (draft) => {
      homeOf(draft).doc.content.shift();
      const page = draft.pages[LINKED.winter];
      if (page !== undefined) page.settings.draft = true;
    });
    expect(texts()).toEqual([
      [
        "Deleted both",
        "6 links no longer go to the right place, from the menu, the Header, “Home” and 2 more. Site Check lists them.",
      ],
    ]);
  });

  it("cuts a long page name, and has the words of a question that wasn't asked as its title", () => {
    const longName = "Everything you could want to know about our seasonal opening hours";
    const session = sessionWith(linkedSite({ longName }));
    change(session, (draft) => {
      for (const id of [LINKED.about, draft.homePageId, LINKED.winter]) {
        const page = draft.pages[id];
        if (page !== undefined)
          page.doc.content = page.doc.content.filter(({ type }) => type !== "Button");
      }
    });
    const { texts } = notices(session);
    session.announceNext((label) => skippedAnnouncement(label, "4 pages of your site changed"));
    remove(session, "prices");
    expect(texts()).toEqual([
      [
        "Deleted Section · 4 pages of your site changed",
        "3 links no longer go to the right place, from the menu, the Header and “Everything you could want to…”. Site Check lists them under Broken links.",
      ],
    ]);
  });

  describe("while it's open", () => {
    const opened = () => {
      const session = sessionWith(linkedSite());
      const shown = notices(session);
      remove(session, "prices");
      return { session, ...shown };
    };

    it("takes its Undo away after another step, and gives it back once that one is undone", () => {
      const { session, only } = opened();
      change(session, (draft) => {
        homeOf(draft).title = "Welcome";
      });
      expect(only().action).toBeUndefined();
      expect(only().description).toContain("6 links");
      settle();
      // Its words follow the page's new name.
      expect(only().description).toContain("“Welcome”");
      session.history.undo();
      expect(only().action).toBeDefined();
    });

    it("undoes nothing once the click's flush has made a later step", () => {
      const session = sessionWith(linkedSite());
      const typed = () =>
        change(session, (draft) => {
          homeOf(draft).title = "Typed";
        });
      const { only } = notices(session, typed);
      remove(session, "prices");
      const preventDefault = vi.fn();
      only().action?.onClick({ preventDefault });
      // The click doesn't close it either: its links are still lost.
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(only().action).toBeUndefined();
      expect(homeOf(site(session)).title).toBe("Typed");
      expect(homeOf(site(session)).doc.content[0]?.props.id).toBe("team");
    });

    it("closes once its step is undone with others, and says nothing when it's redone", () => {
      const { session, texts } = opened();
      change(session, (draft) => {
        homeOf(draft).title = "Welcome";
      });
      session.history.undo();
      session.history.undo();
      expect(texts()).toEqual([]);
      session.history.redo();
      settle();
      expect(texts()).toEqual([]);
    });

    it("counts down as links are mended, once the work pauses, and closes at none", () => {
      const { session, only, texts } = opened();
      change(session, (draft) => {
        draft.menu.items = [];
      });
      expect(only().description).toContain("6 links");
      settle();
      expect(only().description).toContain(
        "5 links no longer go to the right place, from the Header, “Home”, “About” and 2 more",
      );
      change(session, (draft) => point(draft, { kind: "page", pageId: LINKED.about }));
      settle();
      expect(texts()).toEqual([]);
    });

    it("closes once the section is back, pasted or added with its anchor", () => {
      const { session, texts } = opened();
      change(session, (draft) => {
        homeOf(draft).doc.content.push({
          type: "Section",
          props: { id: "again", advanced: { anchorId: "prices" }, content: [] },
        });
      });
      settle();
      expect(texts()).toEqual([]);
    });

    it("stays while its links go to another section that's gone", () => {
      const { session, only } = opened();
      change(session, (draft) =>
        point(draft, { kind: "page", pageId: draft.homePageId, anchor: "gone" }),
      );
      settle();
      expect(only().description).toContain("6 links");
    });

    it("stays, naming the rule, while they go to a section not published or a draft page", () => {
      const { session, only } = opened();
      change(session, (draft) => {
        const team = homeOf(draft).doc.content[0];
        if (team !== undefined) team.props.hidden = true;
        point(draft, { kind: "page", pageId: draft.homePageId, anchor: "team" });
      });
      settle();
      expect(only().description).toContain("under Links to sections that aren't published.");

      change(session, (draft) => {
        const page = draft.pages[LINKED.winter];
        if (page !== undefined) page.settings.draft = true;
        for (const { doc } of Object.values(draft.pages)) {
          for (const node of doc.content) {
            if ((node.props.link as { anchor?: string } | undefined)?.anchor === "team")
              node.props.link = { kind: "page", pageId: LINKED.winter };
          }
        }
        draft.menu.items = [];
        const header = draft.layout.header[0];
        if (header !== undefined) header.props.button = false;
      });
      settle();
      expect(only().description).toContain("under Links to draft pages.");
    });

    it("gives its place to the next such notice only", () => {
      const { session, open, texts } = opened();
      remove(session, "team");
      expect(texts().map(([title]) => title)).toEqual(["Deleted Section", "Deleted Section"]);
      deletePage(session, LINKED.winter);
      const left = texts().filter(([, said]) => said !== undefined);
      expect(left).toEqual([["Deleted page “Winter menu”", expect.stringContaining("1 link ")]]);
      expect([...open.keys()].filter((id) => String(id).startsWith("lost-links"))).toHaveLength(1);
    });

    it("stays when what holds a link moves: saved as a shared section, detached, or that deleted", () => {
      const session = sessionWith(linkedSite());
      change(session, (draft) => {
        const { content } = homeOf(draft).doc;
        const button = content.pop();
        if (button === undefined) throw new Error("no button");
        content.push({ type: "Section", props: { id: "offers", content: [button] } });
      });
      const { texts } = notices(session);
      remove(session, "prices");
      /** What the links' notice says, which has to be as many as Site Check lists. */
      const said = () => {
        settle();
        const [, words] = texts().find(([, description]) => description !== undefined) ?? [];
        expect(listed(session)).toBe(6);
        expect(words).toContain(
          "6 links no longer go to the right place, from the menu, the Header",
        );
        return words;
      };
      const offers = () => {
        const saved = Object.values(site(session).sharedSections).find(
          ({ name }) => name === "Offers",
        );
        if (saved === undefined) throw new Error("not saved");
        return saved.id;
      };

      session.select("offers");
      expect(saveAsSharedSection(session, "Offers")).toBe(true);
      // Home holds only the copy now.
      expect(said()).not.toContain("“Home”");
      expect(detachCopy(session)).toBe(true);
      expect(said()).toBeDefined();
      session.history.undo();
      expect(deleteSharedSection(session, offers())).toBe(true);
      expect(said()).toBeDefined();
    });

    it("isn't shown again once the person has closed it", () => {
      const { session, open, only, show } = opened();
      const [id] = open.keys();
      only().onDismiss();
      if (id !== undefined) open.delete(id);
      const times = show.mock.calls.length;
      change(session, (draft) => {
        draft.menu.items = [];
      });
      settle();
      expect(show).toHaveBeenCalledTimes(times);
    });

    it("goes when the site closes", () => {
      const { texts, stop } = opened();
      stop();
      expect(texts()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("with one of the site's own components left out of the website", () => {
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      place: "section",
      fields: { more: { kind: "link", label: "More" } },
      defaults: {},
    });
    /** {@link linkedSite} with a card on the home page, and what main says can't be drawn of it. */
    const withCard = (propsOf: (home: PageEntry) => Record<string, unknown>) => {
      const start = linkedSite();
      const props = propsOf(homeOf(start));
      start.components = { [card.id]: card };
      homeOf(start).doc.content.push(testNode(card.type, "card", props));
      const session = sessionWith(start);
      const drawings = ownDrawingsForTest(session);
      const leaveOut = () =>
        drawings.told({ [ownDrawingKey(card, props)]: { problem: "untrusted" } });
      const checked = () =>
        checkSite({ site: site(session), catalogue: drawings.catalogue() }, "publish")
          .results.filter(({ rule }) => LINK_RULES.includes(rule))
          .reduce((sum, { findings }) => sum + findings.length, 0);
      return { session, drawings, leaveOut, checked, ...notices(session, undefined, drawings) };
    };
    const toPrices = ({ id }: PageEntry) => ({
      more: linkedButton("any", id, "prices").props.link,
    });

    it("doesn't count its links, as Site Check doesn't", () => {
      const { session, leaveOut, checked, only } = withCard(toPrices);
      leaveOut();
      remove(session, "prices");
      expect(only().description).toContain("6 links");
      expect(checked()).toBe(6);
    });

    it("counts them again as more is known of it", () => {
      const { session, leaveOut, checked, only } = withCard(toPrices);
      remove(session, "prices");
      expect(only().description).toContain("7 links");
      expect(checked()).toBe(7);
      leaveOut();
      settle();
      expect(only().description).toContain("6 links");
      expect(checked()).toBe(6);
    });

    it("stays while the links go to a section of it, which isn't on the website", () => {
      const { session, leaveOut, checked, only } = withCard(() => ({
        advanced: { anchorId: "card" },
      }));
      leaveOut();
      remove(session, "prices");
      change(session, (draft) =>
        point(draft, { kind: "page", pageId: draft.homePageId, anchor: "card" }),
      );
      settle();
      expect(only().description).toContain("6 links");
      expect(only().description).toContain("under Links to sections that can't be in your website");
      expect(checked()).toBe(6);
    });

    it("tells an AI app as many", () => {
      const { session, drawings, leaveOut } = withCard(toPrices);
      const before = site(session);
      const linksLeft = linksLeftBy(drawings);
      remove(session, "prices");
      expect(linksLeft(before, site(session))?.count).toBe(7);
      leaveOut();
      expect(linksLeft(before, site(session))?.count).toBe(6);
    });
  });
});
