import { copiedNodeId, type PageDoc, SHARED_COPY_TYPE } from "@webforge/model";
import { teamComponent, testComponent, testNode, testSite } from "@webforge/model/testing";
import {
  ICON_NAMES,
  LIST_ITEMS_MAX,
  MAX_TEXT_LENGTH,
  OPTIONAL_TEXT_FIELDS,
  siteLibrary,
} from "@webforge/site-components";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../../shared/starter-site.js";
import { sessionWith } from "../../testing/fixtures.js";
import { createEditorSession, currentPage } from "../editor-session.js";
import { saveAsSharedSection } from "../shared-sections.js";
import { createEditPanelController } from "./edit-panel-controller.js";
import { specOf } from "./edit-panel-fields.js";

// The Edit panel's changes without React (#667): the controller makes each one history step.

/** The starter page, then Columns, an FAQ with a question, and an Icon. */
function setup(nodeId = "heading-1") {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content.push(
    {
      type: "Columns",
      props: { id: "columns", ...structuredClone(siteLibrary.components.Columns?.defaults ?? {}) },
    },
    {
      type: "Faq",
      props: {
        id: "faq",
        title: "Questions",
        items: [
          {
            type: "FaqItem",
            props: { id: "q1", question: "Open on Sunday?", answer: "<p>No</p>" },
          },
        ],
      },
    },
    {
      type: "Icon",
      props: { id: "icon", ...structuredClone(siteLibrary.components.Icon?.defaults ?? {}) },
    },
  );
  const session = sessionWith(site);
  session.select(nodeId);
  const flush = vi.fn();
  const controller = createEditPanelController(session, flush);
  const labels = () => session.history.entries().map((entry) => entry.label);
  const page = () => currentPage(session)?.doc.content ?? [];
  const props = (id: string) => {
    const find = (nodes: PageDoc["content"]): Record<string, unknown> | undefined => {
      for (const node of nodes) {
        if (node.props.id === id) return node.props;
        for (const value of Object.values(node.props)) {
          if (Array.isArray(value)) {
            const inside = find(value as PageDoc["content"]);
            if (inside !== undefined) return inside;
          }
        }
      }
      return undefined;
    };
    return find(page());
  };
  return { session, controller, flush, labels, props };
}

describe("createEditPanelController (#667)", () => {
  it("makes a choice one labelled step, after ending a canvas text session", () => {
    const { controller, flush, labels, props } = setup();
    // The starter Heading is large.
    controller.change("size", "small");
    expect(flush).toHaveBeenCalled();
    expect(props("heading-1")?.size).toBe("small");
    expect(labels()).toEqual(["Changed Heading size"]);
  });

  it("records no step for a value its field doesn't offer", () => {
    const { controller, labels, props } = setup();
    controller.change("size", "enormous");
    controller.change("size", 3);
    expect(props("heading-1")?.size).not.toBe("enormous");
    expect(labels()).toEqual([]);
  });

  it("makes one step of a visit to a text field, then another for the next visit", () => {
    const { controller, labels } = setup("faq");
    controller.change("title", "Q");
    controller.change("title", "Questions?");
    controller.commit("title");
    controller.change("title", "FAQ");
    expect(labels()).toHaveLength(2);
  });

  it("ends a field's run when the selection moves on, and cancels a drag when the panel goes", () => {
    const { session, controller, labels, props } = setup("columns");
    controller.change("gap", "small");
    controller.change("gap", "large");
    // The drag is one step, shown live.
    expect(props("columns")?.gap).toBe("large");
    controller.dispose();
    expect(props("columns")?.gap).toBe("medium");
    expect(labels()).toEqual([]);

    controller.change("gap", "small");
    session.select("heading-1");
    controller.follow("heading-1", "desktop");
    expect(labels()).toEqual(["Changed Columns space between columns"]);
  });

  it("pastes only values the element's fields take: a Section's gap none isn't one of Columns'", () => {
    const { controller, labels, props } = setup("columns");
    controller.paste({ gap: "none" }, "Spacing");
    expect(labels()).toEqual([]);
    expect(props("columns")?.gap).toBe("medium");

    controller.paste({ gap: "large", unknown: "x" }, "Spacing");
    expect(labels()).toEqual(["Pasted Spacing on Columns"]);
    expect(props("columns")?.gap).toBe("large");
  });

  it("refuses a list item's field the items don't have, and a malformed change", () => {
    const { controller, labels, props } = setup("faq");
    const items = () => props("faq")?.items as { props: Record<string, unknown> }[];
    controller.change("items", { type: "edit", id: "q1", name: "price", value: "£4" });
    controller.change("items", { type: "edit", id: "q1", name: "question", value: 4 });
    controller.change("items", { type: "move", id: "q1", to: "first" });
    controller.change("items", "add");
    expect(labels()).toEqual([]);
    expect(items()[0]?.props).not.toHaveProperty("price");

    controller.change("items", { type: "edit", id: "q1", name: "question", value: "Parking?" });
    controller.change("items", { type: "add" });
    expect(items().map((item) => item.props.question)).toEqual(["Parking?", expect.any(String)]);
    expect(labels()).toHaveLength(2);
  });

  it("ends a canvas text session with the latest flush it was given", () => {
    const { controller, flush } = setup();
    const later = vi.fn();
    controller.setFlush(later);
    controller.change("size", "small");
    expect(later).toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });

  it("does nothing once the element has gone", () => {
    const { session, controller, labels } = setup();
    session.select("nothing-here");
    controller.change("size", "small");
    controller.reset("size");
    controller.resetToDefault(["size"]);
    controller.paste({ size: "large" }, "Text");
    expect(labels()).toEqual([]);
  });

  it("drops a device's own value, and resets a field to its default, as one step each", () => {
    const { session, controller, labels, props } = setup("columns");
    session.setViewport("mobile");
    controller.change("gap", "small");
    controller.commit("gap");
    expect(props("columns")?.gap).toEqual({ $responsive: { desktop: "medium", mobile: "small" } });
    controller.reset("gap");
    expect(props("columns")?.gap).toBe("medium");

    session.setViewport("desktop");
    controller.change("gap", "large");
    controller.commit("gap");
    controller.resetToDefault(["gap"]);
    expect(props("columns")?.gap).toBe("medium");
    expect(labels()).toEqual([
      "Changed Columns space between columns on Mobile",
      "Reset Columns space between columns on Mobile",
      "Changed Columns space between columns",
      "Reset Columns space between columns",
    ]);
  });

  it("takes text up to the longest a field takes, where the panel's input stops (#705 review)", () => {
    const { controller, labels, props } = setup("faq");
    const longest = "x".repeat(MAX_TEXT_LENGTH);
    controller.change("title", `${longest}x`);
    expect(labels()).toEqual([]);
    controller.change("title", longest);
    expect(props("faq")?.title).toBe(longest);
    expect(labels()).toHaveLength(1);

    const title = siteLibrary.components.Faq?.fields.title;
    expect(title === undefined ? undefined : specOf(title)).toMatchObject({
      kind: "text",
      maxLength: MAX_TEXT_LENGTH,
    });
  });

  it("sets only one of Lucide's icons, or none, as the picker offers (#705 review)", () => {
    const { controller, labels, props } = setup("icon");
    const before = props("icon")?.icon;
    const other = ICON_NAMES.find((name) => name !== before);
    controller.change("icon", "not-an-icon");
    controller.paste({ icon: "not-an-icon" }, "Icon");
    expect(props("icon")?.icon).toBe(before);
    expect(labels()).toEqual([]);

    controller.change("icon", other);
    expect(props("icon")?.icon).toBe(other);
    controller.change("icon", undefined);
    expect(props("icon")).not.toHaveProperty("icon", other);
    expect(labels()).toHaveLength(2);
  });

  it("copies Same as theme from one Icon to another, and Reset gives it back (#3009)", () => {
    const { controller, props } = setup("icon");
    expect(props("icon")?.color).toBe("theme");
    controller.change("color", "primary");
    expect(props("icon")?.color).toBe("primary");
    controller.paste({ color: "theme" }, "Icon");
    expect(props("icon")?.color).toBe("theme");
    controller.change("color", "accent");
    controller.resetToDefault(["color"]);
    expect(props("icon")?.color).toBe("theme");
  });

  describe("a gradient's direction gives it its colours (CT-10)", () => {
    it("fills both ends, Brand to Accent, in the direction's one step, which undo takes back", () => {
      const { session, controller, labels, props } = setup();
      controller.change("lookGradientDirection", "toRight");

      expect(props("heading-1")).toMatchObject({
        lookGradientDirection: "toRight",
        lookGradientFrom: "primary",
        lookGradientTo: "secondary",
      });
      expect(labels()).toEqual(["Changed Heading gradient"]);

      session.history.undo();
      expect(props("heading-1")).not.toHaveProperty("lookGradientDirection");
      expect(props("heading-1")).not.toHaveProperty("lookGradientFrom");
      expect(props("heading-1")).not.toHaveProperty("lookGradientTo");
    });

    it("keeps a colour chosen before, and None keeps both for next time", () => {
      const { controller, props } = setup();
      controller.change("lookGradientFrom", "neutral");
      controller.change("lookGradientDirection", "toBottom");
      expect(props("heading-1")).toMatchObject({
        lookGradientFrom: "neutral",
        lookGradientTo: "secondary",
      });

      controller.change("lookGradientDirection", "default");
      controller.change("lookGradientDirection", "toRight");
      expect(props("heading-1")).toMatchObject({
        lookGradientDirection: "toRight",
        lookGradientFrom: "neutral",
        lookGradientTo: "secondary",
      });
    });

    it("fills the device it's chosen for only, keeping a colour another device gives it", () => {
      const { session, controller, labels, props } = setup();
      controller.change("lookGradientTo", "accent");
      session.setViewport("mobile");
      controller.change("lookGradientDirection", "toBottom");

      expect(props("heading-1")).toMatchObject({
        lookGradientDirection: { $responsive: { mobile: "toBottom" } },
        lookGradientFrom: { $responsive: { mobile: "primary" } },
        // Mobile has Desktop's Accent already.
        lookGradientTo: "accent",
      });
      expect(labels().at(-1)).toBe("Changed Heading gradient on Mobile");
    });

    it("takes the kind's look as chosen: an end the look colours isn't filled", () => {
      const { session, controller, props } = setup();
      session.history.run("Look", (draft) => {
        draft.theme.looks = { Heading: { lookGradientTo: "neutral" } };
      });
      controller.change("lookGradientDirection", "toRight");

      expect(props("heading-1")?.lookGradientFrom).toBe("primary");
      expect(props("heading-1")).not.toHaveProperty("lookGradientTo");
    });
  });
});

describe("the answer of a question (#3043)", () => {
  it("is edited in one step a visit, named as the canvas names it", () => {
    const { controller, labels, props } = setup("q1");
    controller.change("answer", "<p>Not</p>");
    controller.change("answer", "<p>Not yet</p>");
    expect(props("q1")?.answer).toBe("<p>Not yet</p>");
    expect(labels()).toEqual(["Edited Question answer"]);
  });

  it("is edited in its shared section, from a copy of it", () => {
    const { session, controller, labels } = setup("faq");
    saveAsSharedSection(session, "Questions");
    const copy = currentPage(session)?.doc.content.find((node) => node.type === SHARED_COPY_TYPE);
    session.select(copiedNodeId(copy?.props.id ?? "", "q1"));
    controller.change("answer", "<p>Not yet</p>");
    const [shared] = Object.values(session.history.document.getState().sharedSections);
    expect(shared?.section.props.items).toMatchObject([{ props: { answer: "<p>Not yet</p>" } }]);
    expect(labels().at(-1)).toBe("Edited shared section “Questions”");
  });
});

describe("the switch for a section's text under its title (#2966)", () => {
  const starter = "<p>Starter words.</p>";
  /** A section with the switch, stored with `props`, selected. */
  const switched = (props: Readonly<Record<string, unknown>>) => {
    const library = {
      components: {
        Gains: {
          label: "Section",
          place: "section" as const,
          fields: OPTIONAL_TEXT_FIELDS,
          defaults: { showText: false, text: starter },
          render: () => null,
        },
      },
    };
    const session = createEditorSession(() => library, testSite([testNode("Gains", "it", props)]));
    session.select("it");
    const controller = createEditPanelController(session, () => undefined);
    return {
      session,
      controller,
      stored: () => currentPage(session)?.doc.content[0]?.props,
      steps: () => session.history.entries().map((entry) => entry.label),
    };
  };

  it("is one step each way, and keeps the text for when it's on again", () => {
    const words = "<p>Ask us anything.</p>";
    const { session, controller, stored, steps } = switched({ showText: true, text: words });
    controller.change("showText", false);
    expect(stored()).toMatchObject({ showText: false, text: words });
    controller.change("showText", true);
    expect(stored()).toMatchObject({ showText: true, text: words });
    expect(steps()).toHaveLength(2);
    session.history.undo();
    expect(stored()).toMatchObject({ showText: false, text: words });
  });

  it("gives a section stored without the text its starter words, in the same step", () => {
    const { session, controller, stored, steps } = switched({});
    controller.change("showText", true);
    expect(stored()).toMatchObject({ showText: true, text: starter });
    expect(steps()).toHaveLength(1);
    session.history.undo();
    expect(stored()).toEqual({ id: "it" });
  });

  it("does the same when its option group is pasted, and leaves a text there is (#1598)", () => {
    const { controller, stored, steps } = switched({});
    controller.paste({ showText: true }, "Options");
    expect(stored()).toMatchObject({ showText: true, text: starter });
    expect(steps()).toHaveLength(1);

    const words = "<p>Ask us anything.</p>";
    const written = switched({ showText: false, text: words });
    written.controller.paste({ showText: true }, "Options");
    expect(written.stored()).toMatchObject({ showText: true, text: words });
  });
});

describe("a list in a site's own component (#2942)", () => {
  it("takes no item past as many as are drawn", () => {
    const team = teamComponent();
    const site = starterSite();
    site.components[team.id] = team;
    const members = Array.from({ length: LIST_ITEMS_MAX - 1 }, (_, index) => ({ id: `m${index}` }));
    site.pages[site.homePageId]?.doc.content.push(testNode(team.type, "team", { members }));
    const session = sessionWith(site);
    session.select("team");
    const controller = createEditPanelController(session, () => undefined);
    const stored = () => currentPage(session)?.doc.content.at(-1)?.props.members;
    controller.change("members", { type: "add" });
    expect(stored()).toHaveLength(LIST_ITEMS_MAX);
    controller.change("members", { type: "add" });
    expect(stored()).toHaveLength(LIST_ITEMS_MAX);
  });

  it("is the only kind with a limit: an FAQ takes a question past it", () => {
    const items = Array.from({ length: LIST_ITEMS_MAX }, (_, index) =>
      testNode("FaqItem", `q${index}`),
    );
    const session = sessionWith(testSite([testNode("Faq", "faq", { items })]));
    session.select("faq");
    createEditPanelController(session, () => undefined).change("items", { type: "add" });
    expect(currentPage(session)?.doc.content[0]?.props.items).toHaveLength(LIST_ITEMS_MAX + 1);
  });

  it("isn't pasted with its option group", () => {
    const team = teamComponent();
    const site = starterSite();
    site.components[team.id] = team;
    const members = [{ id: "tom", name: "Tom" }];
    site.pages[site.homePageId]?.doc.content.push(testNode(team.type, "team", { members }));
    const session = sessionWith(site);
    session.select("team");
    createEditPanelController(session, () => undefined).paste(
      { members: [{ id: "rosa", photo: { mediaId: "rosa" } }] },
      "Options",
    );
    expect(currentPage(session)?.doc.content.at(-1)?.props.members).toEqual(members);
    expect(session.history.entries()).toEqual([]);
  });
});

describe("rich text in a site's own component (#2853)", () => {
  const CARD = testComponent("pricecard0000000", {
    label: "Price card",
    fields: {
      title: { kind: "text", label: "Title" },
      blurb: { kind: "richtext", label: "Description" },
    },
    defaults: { blurb: "<p>Baked here.</p>" },
  });

  /** The card selected on the Home page, over a section with no anchor. */
  function card() {
    const site = starterSite();
    site.components[CARD.id] = CARD;
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content.push(
      testNode(CARD.type, "card", { blurb: "<p>Bread</p>" }),
      testNode("Section", "times", { layerName: "Opening times", content: [] }),
    );
    const session = sessionWith(site);
    session.select("card");
    const props = (id: string) =>
      currentPage(session)?.doc.content.find((node) => node.props.id === id)?.props;
    const labels = () => session.history.entries().map((entry) => entry.label);
    return {
      site,
      session,
      controller: createEditPanelController(session, vi.fn()),
      props,
      labels,
    };
  }

  it("makes one step of a visit, named as text is, and another of the next", () => {
    const { controller, props, labels } = card();
    controller.change("blurb", "<p>Breads</p>");
    controller.change("blurb", "<p><strong>Breads</strong></p>");
    expect(props("card")?.blurb).toBe("<p><strong>Breads</strong></p>");
    expect(labels()).toEqual(["Edited Price card description"]);
    controller.commit("blurb");
    controller.change("blurb", "<p></p>");
    expect(labels()).toHaveLength(2);
  });

  it("gives a section the link goes to its anchor, in the link's own step", () => {
    const { site, session, controller, props, labels } = card();
    const anchor = { pageId: site.homePageId, nodeId: "times", anchorId: "opening-times" };
    controller.change("blurb", { text: "<p>Bread</p>", anchor });
    controller.change("blurb", '<p><a href="webforge:page/x">Bread</a></p>');
    expect(props("times")?.advanced).toEqual({ anchorId: "opening-times" });
    expect(labels()).toHaveLength(1);
    session.history.undo();
    expect(props("times")).not.toHaveProperty("advanced");
    expect(props("card")?.blurb).toBe("<p>Bread</p>");
  });

  it("takes one over the limit shortened, but no longer (#3043)", () => {
    const { session, controller, props, labels } = card();
    const long = (letters: number) => `<p>${"a".repeat(MAX_TEXT_LENGTH + letters)}</p>`;
    session.edit("props", "Imported", (draft) => {
      const node = draft.pages[draft.homePageId]?.doc.content.find(
        ({ props: { id } }) => id === "card",
      );
      if (node !== undefined) Object.assign(node.props, { title: long(50), blurb: long(50) });
    });
    controller.change("blurb", long(51));
    expect(props("card")?.blurb).toBe(long(50));
    // Plain text, and a group's paste, keep to the limit.
    controller.change("title", long(49));
    controller.paste({ title: long(49), blurb: long(49) }, "Text");
    expect(props("card")).toMatchObject({ title: long(50), blurb: long(50) });
    expect(labels()).toEqual(["Imported"]);

    controller.change("blurb", long(49));
    expect(props("card")?.blurb).toBe(long(49));
    expect(labels()).toHaveLength(2);
  });

  it("refuses a text longer than a site keeps, and one that isn't text", () => {
    const { controller, props, labels } = card();
    controller.change("blurb", `<p>${"a".repeat(MAX_TEXT_LENGTH)}</p>`);
    controller.change("blurb", { text: 4, anchor: {} });
    expect(props("card")?.blurb).toBe("<p>Bread</p>");
    expect(labels()).toEqual([]);
  });
});
