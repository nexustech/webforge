import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import {
  type CollectionId,
  copiedNodeId,
  isExample,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
} from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { checkSite, type Finding } from "@webforge/site-check";
import { siteLibrary } from "@webforge/site-components";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import type { ItemRequests } from "../editor/window-services.js";
import { insertBlog, insertPost } from "../site/index.js";
import { sessionWith } from "../testing/fixtures.js";
import { confirmFor, fixFor, jumpTo, type SiteCheckActions } from "./actions.js";
import { describePlace } from "./describe.js";

const BLOG = "blog" as CollectionId;

/** A session on a site with a Blog of two posts, its design's first element `title`. */
function setUp() {
  const site = starterSite();
  insertBlog(site, BLOG, "older" as PageId, "2026-01-05");
  insertPost(site, BLOG, "newer" as PageId, "Spring opening", {}, "2026-03-01");
  const session = sessionWith(site);
  const title = site.collections[BLOG]?.design.before[0]?.props.id ?? "";
  const panels = { show: vi.fn() };
  const actions: SiteCheckActions = {
    session,
    panels,
    settings: { show: vi.fn() },
    commands: { run: vi.fn() },
    pageSettings: { show: vi.fn() },
    itemToShow: { setState: vi.fn() },
    openGuide: vi.fn(),
  };
  return { session, title, panels, actions };
}

describe("a finding in a list's item (#2942)", () => {
  /** A site shown, its first element, and what the Edit panel is asked for. */
  function withRequests() {
    const { session, panels, actions } = setUp();
    const on = session.history.document.getState().homePageId;
    const nodeId = session.history.document.getState().pages[on]?.doc.content[0]?.props.id ?? "";
    const itemToShow: ItemRequests = createStore(() => ({}));
    const jump = (place: { on?: PageId; id?: string }) =>
      jumpTo(
        {
          kind: "element",
          on: place.on ?? on,
          nodeId,
          item: {
            list: "members",
            index: 0,
            field: "bio",
            ...(place.id === undefined ? {} : { id: place.id }),
          },
        },
        { ...actions, itemToShow },
      );
    return { session, panels, actions: { ...actions, itemToShow }, itemToShow, on, nodeId, jump };
  }

  it("asks for the item's row once its element is selected, with the Edit panel in front", () => {
    const { session, panels, itemToShow, nodeId, jump } = withRequests();
    const selected: (string | null)[] = [];
    itemToShow.subscribe(({ item }) => {
      if (item !== undefined) selected.push(session.ui.getState().nodeId);
    });
    jump({ id: "rosa" });
    expect(itemToShow.getState().item).toEqual({ nodeId, list: "members", id: "rosa" });
    expect(selected).toEqual([nodeId]);
    // In front of Media, say, where the row would open unseen.
    expect(panels.show).toHaveBeenCalledExactlyOnceWith("edit");
  });

  it("asks for none when the item has no id, or its page has gone", () => {
    const { session, panels, itemToShow, nodeId, jump } = withRequests();
    jump({});
    // Its page has gone, and another element is still selected.
    session.select(nodeId);
    jump({ on: "gone" as PageId, id: "rosa" });
    expect(itemToShow.getState().item).toBeUndefined();
    expect(panels.show).not.toHaveBeenCalled();
  });

  it("drops one asked for before and never shown, whatever is clicked next", () => {
    const { actions, itemToShow, on, nodeId, jump } = withRequests();
    jump({ id: "rosa" });
    jumpTo({ kind: "element", on, nodeId }, actions);
    expect(itemToShow.getState().item).toBeUndefined();
    jump({ id: "rosa" });
    jumpTo({ kind: "pages" }, actions);
    expect(itemToShow.getState().item).toBeUndefined();
  });
});

describe("a finding on some devices alone (#3031)", () => {
  it("shows its element in the view of one, and leaves the view as it is where it's one", () => {
    const { session, actions } = setUp();
    const on = session.history.document.getState().homePageId;
    const nodeId = session.history.document.getState().pages[on]?.doc.content[0]?.props.id ?? "";
    const viewed = () => session.ui.getState().viewport;
    jumpTo({ kind: "element", on, nodeId, devices: ["mobile"] }, actions);
    expect(session.ui.getState().nodeId).toBe(nodeId);
    expect(viewed()).toBe("mobile");
    jumpTo({ kind: "element", on, nodeId, devices: ["tablet", "mobile"] }, actions);
    expect(viewed()).toBe("mobile");
    jumpTo({ kind: "element", on, nodeId, devices: ["desktop"] }, actions);
    expect(viewed()).toBe("desktop");
    session.setViewport(1100);
    jumpTo({ kind: "element", on, nodeId, devices: ["desktop", "tablet"] }, actions);
    expect(viewed()).toBe(1100);
    jumpTo({ kind: "element", on, nodeId, devices: ["tablet", "mobile"] }, actions);
    expect(viewed()).toBe("tablet");
    jumpTo({ kind: "element", on, nodeId }, actions);
    expect(viewed()).toBe("tablet");
    // Its page has gone: nothing to show on a phone.
    jumpTo({ kind: "element", on: "gone" as PageId, nodeId, devices: ["mobile"] }, actions);
    expect(viewed()).toBe("tablet");
  });
});

describe("a finding in a settings window (#3138)", () => {
  it.each<Finding["place"]>([{ kind: "address" }, { kind: "code", part: "js" }])(
    "says so when it couldn't be opened: $kind",
    async (place) => {
      const said = vi.spyOn(toast, "error").mockImplementation(() => "");
      const { actions } = setUp();
      vi.mocked(actions.settings.show).mockRejectedValueOnce(new Error("gone"));

      jumpTo(place, actions);

      await vi.waitFor(() => expect(said).toHaveBeenCalledWith(t("action.failed")));
      said.mockRestore();
    },
  );
});

describe("a finding in a Blog's design (#936)", () => {
  it("is named by the Blog", () => {
    const { session, title } = setUp();
    const finding: Finding = { key: "k", place: { kind: "element", on: BLOG, nodeId: title } };

    expect(describePlace(finding, session.history.document.getState(), siteLibrary)).toBe(
      "Section in the design of “Blog”",
    );
  });

  it("opens the newest post and selects the element, or keeps the post shown", () => {
    const { session, title, actions } = setUp();

    jumpTo({ kind: "element", on: BLOG, nodeId: title }, actions);
    expect(session.ui.getState()).toMatchObject({ pageId: "newer", nodeId: title });

    session.showPage("older" as PageId);
    jumpTo({ kind: "element", on: BLOG, nodeId: title }, actions);
    expect(session.ui.getState()).toMatchObject({ pageId: "older", nodeId: title });
  });

  it("shows the Pages panel when the Blog has no post to show it on", () => {
    const { session, title, panels, actions } = setUp();
    session.edit("remove", "Deleted posts", (draft) => {
      for (const id of ["older", "newer"] as PageId[]) {
        delete draft.pages[id];
        draft.pageOrder = draft.pageOrder.filter((each) => each !== id);
      }
    });
    const shown = session.ui.getState().pageId;

    jumpTo({ kind: "element", on: BLOG, nodeId: title }, actions);
    expect(panels.show).toHaveBeenCalledWith("site");
    expect(session.ui.getState().pageId).toBe(shown);
  });
});

describe("This Is Correct on a text marked as an example (#1228)", () => {
  it("clears its mark as one undo step of its own, and is offered for marked texts only", () => {
    const { session, actions } = setUp();
    const site = session.history.document.getState();
    const pageId = site.pageOrder[0] as PageId;
    const node = site.pages[pageId]?.doc.content[0];
    if (node === undefined) throw new Error("no section");
    const nodeId = node.props.id;
    const field = "title";
    session.edit("props", "Marked an example", (draft) => {
      const target = draft.pages[pageId]?.doc.content[0];
      if (target !== undefined) target.props.examples = { [field]: true, text: true };
    });
    const finding = (...marks: string[]): Finding => ({
      key: `${pageId}/${nodeId}/${field}`,
      place: { kind: "element", on: pageId, nodeId },
      examples: { elements: [{ nodeId, marks }] },
    });
    const both = finding(field, "text");
    expect(confirmFor("placeholders", both, actions)).toBeUndefined();
    expect(confirmFor("sampleDetails", finding("label"), actions)).toBeUndefined();

    const confirm = confirmFor("sampleDetails", both, actions);
    confirm?.();
    const marked = () =>
      session.history.document.getState().pages[pageId]?.doc.content[0]?.props ?? {};
    expect(marked()).not.toHaveProperty("examples");
    expect(session.history.entries().at(-1)?.label).toMatch(/example as correct/);
    // Gone, nothing more is offered; undone, it's marked again.
    expect(confirmFor("sampleDetails", both, actions)).toBeUndefined();
    session.history.undo();
    expect(isExample(marked(), field)).toBe(true);
  });

  it("clears the marks its row is about and no other (#2942)", () => {
    const { session, actions } = setUp();
    const site = session.history.document.getState();
    const pageId = site.pageOrder[0] as PageId;
    const nodeId = site.pages[pageId]?.doc.content[0]?.props.id ?? "";
    session.edit("props", "Marked an example", (draft) => {
      const target = draft.pages[pageId]?.doc.content[0];
      if (target !== undefined) {
        target.props.examples = { title: true, "members.1.bio": true, "members.b.bio": true };
      }
    });
    const finding: Finding = {
      key: `${pageId}/${nodeId}/members#x`,
      place: { kind: "element", on: pageId, nodeId },
      examples: { elements: [{ nodeId, marks: ["members.1.bio"] }] },
    };
    confirmFor("sampleDetails", finding, actions)?.();
    const props = session.history.document.getState().pages[pageId]?.doc.content[0]?.props;
    expect(props?.examples).toEqual({ title: true, "members.b.bio": true });
    // A made-up phone number is no mark: there's nothing to confirm.
    const { examples: _, ...sample } = finding;
    expect(confirmFor("sampleDetails", sample, actions)).toBeUndefined();
  });
});

describe("a section's prices, one row wherever they're kept (#3068)", () => {
  const PRICES = "prices" as SharedSectionId;
  const pricing = testNode("Pricing", "pricing", {
    title: "Prices",
    items: ["£160", "£550", "£850"].map((price, index) =>
      testNode("PricingPlan", `plan-${index}`, { price, examples: { price: true } }),
    ),
  });
  const inColumns = testNode("Footer", "foot", {
    columns: [testNode("FooterColumn", "column", { content: [pricing] })],
  });

  it.each(["shared", "header", "footer"] as const)(
    "This Is Correct clears them all where they are, in one undo step: %s",
    (where) => {
      const { session, actions } = setUp();
      session.edit("insert", "Added prices", (draft) => {
        if (where === "header") draft.layout.header.push(pricing);
        if (where === "footer") draft.layout.footer.push(inColumns);
        if (where !== "shared") return;
        draft.sharedSections[PRICES] = { id: PRICES, name: "Prices", section: pricing };
        // Shown on every page, and kept once.
        for (const page of Object.values(draft.pages)) {
          page.doc.content.push(
            testNode(SHARED_COPY_TYPE, `copy-${page.id}`, { sharedSectionId: PRICES }),
          );
        }
      });
      const before = session.history.document.getState();
      const found = () =>
        checkSite({ site: session.history.document.getState(), catalogue: CATALOGUE }, "publish")
          .results.find(({ rule }) => rule === "sampleDetails")
          ?.findings.filter(({ key }) => key.includes("/prices#")) ?? [];
      const [row, ...others] = found();
      expect(others).toEqual([]);
      expect(row?.examples?.named).toHaveLength(3);

      if (row !== undefined) confirmFor("sampleDetails", row, actions)?.();
      expect(found()).toEqual([]);
      expect(JSON.stringify(session.history.document.getState())).not.toContain('"price":true');
      session.history.undo();
      expect(session.history.document.getState()).toEqual(before);
    },
  );
});

describe("Fixes that open Page Settings (#1443)", () => {
  it("open it on Search engines for a page's description, on General for a link to a draft", () => {
    const { session, actions } = setUp();
    const site = session.history.document.getState();
    const page = site.pageOrder.find((id) => id !== site.homePageId) ?? site.homePageId;

    fixFor("pageDescriptions", { key: "d", place: { kind: "page", pageId: page } }, actions)?.();
    expect(session.ui.getState().pageId).toBe(page);
    expect(actions.pageSettings.show).toHaveBeenLastCalledWith("search");

    // Draft is on General.
    const link: Finding = {
      key: "l",
      place: { kind: "page", pageId: site.homePageId },
      values: { pageId: page, draftPage: "About" },
    };
    fixFor("draftLinks", link, actions)?.();
    expect(session.ui.getState().pageId).toBe(page);
    expect(actions.pageSettings.show).toHaveBeenLastCalledWith("general");
  });
});

describe("A link to a section that isn't published (#2872)", () => {
  const HOURS = "hours" as SharedSectionId;
  const section = (id: string, more: object = {}) =>
    testNode("Section", id, { content: [], ...more });
  const copyOf = (id: string) => testNode(SHARED_COPY_TYPE, id, { sharedSectionId: HOURS });

  it.each([
    ["on a page", "other", "own", "own"],
    ["in the Footer", "footer", "foot", "foot"],
    ["a linked copy", "other", "copy-2", copiedNodeId("copy-2", "hours-section")],
    ["in a shared section", HOURS, "inner", copiedNodeId("copy-2", "inner")],
  ])("Fix selects the section, on the page the link opens: %s", (_where, on, id, selected) => {
    const { session, actions } = setUp();
    const home = session.history.document.getState().homePageId;
    const other = "newer" as PageId;
    session.edit("insert", "Added sections", (draft) => {
      draft.sharedSections[HOURS] = {
        id: HOURS,
        name: "Hours",
        section: section("hours-section", { content: [section("inner", { hidden: true })] }),
      };
      draft.layout.footer.push(section("foot", { hidden: true }));
      draft.pages[home]?.doc.content.push(copyOf("copy-1"));
      draft.pages[other]?.doc.content.push(section("own", { hidden: true }), copyOf("copy-2"));
    });
    session.showPage(home);
    const before = session.history.document.getState();
    const finding: Finding = {
      key: "k",
      place: { kind: "element", on: home, nodeId: "link" },
      values: { pageId: other, hiddenOn: on === "other" ? other : on, hiddenId: id },
    };

    fixFor("unpublishedLinks", finding, actions)?.();

    expect(session.ui.getState()).toMatchObject({ pageId: other, nodeId: selected });
    // It changes nothing by itself: Show, on the section's badge, publishes it.
    expect(session.history.document.getState()).toBe(before);
  });
});
