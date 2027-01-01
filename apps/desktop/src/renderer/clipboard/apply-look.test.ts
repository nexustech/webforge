import { reason } from "@webforge/i18n";
import {
  type CollectionId,
  copiedNodeId,
  findNode,
  LOOK_FIELDS,
  type NodeDoc,
  newId,
  type PageId,
  type SiteDoc,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { siteLibrary, withStoredComponents } from "@webforge/site-components";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import type { EditorSession } from "../editor/editor-session.js";
import { saveAsSharedSection } from "../editor/shared-sections.js";
import { createCommandRegistry } from "../shell/commands.js";
import { insertBlog, insertPost } from "../site/index.js";
import { sessionWith, siteWideForTest, skippedNoticesForTest } from "../testing/fixtures.js";
import {
  APPEARANCE_GROUP_ID,
  applyLook,
  applyLookToAll,
  LOOK_COMMANDS,
  lookChange,
  lookConfirmation,
  lookFieldsOf,
  ownLookRefusal,
  registerLookCommands,
} from "./apply-look.js";
import { styleFieldsOf } from "./style-clipboard.js";

const button = (id: string, look: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type: "Button",
  props: { id, label: "Book", link: "about", ...look },
});

const section = (id: string, content: NodeDoc[], more: Record<string, unknown> = {}): NodeDoc => ({
  type: "Section",
  props: { id, content, ...more },
});

/** The styled Button's look: a large shadow and the accent background, mobile set apart. */
const LOOK = {
  lookShadow: "large",
  lookBackground: "accent",
  lookCorners: { $responsive: { desktop: "large", mobile: "full" } },
};

/**
 * A site of two pages, Home and About: Home with the styled Button `styled`, a plain one and a
 * Heading; About with two plain Buttons, one in a hidden section. A session on Home.
 */
function setUp(edit?: (site: SiteDoc, about: PageId) => void) {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = [
    section("s", [
      button("styled", LOOK),
      button("plain"),
      { type: "Heading", props: { id: "h" } },
    ]),
  ];
  const about = newId("page");
  site.pages[about] = {
    ...structuredClone(home),
    id: about,
    slug: "about",
    title: "About",
    doc: {
      root: { props: {} },
      content: [
        section("a", [button("other")]),
        section("gone", [button("hid")], { hidden: true }),
      ],
    },
  };
  site.pageOrder.push(about);
  edit?.(site, about);
  const session = sessionWith(site);
  session.select("styled");
  const props = (pageId: PageId, id: string) => {
    const find = (nodes: readonly NodeDoc[]): NodeDoc | undefined =>
      nodes
        .map((node) =>
          node.props.id === id ? node : find((node.props.content as NodeDoc[] | undefined) ?? []),
        )
        .find((node) => node !== undefined);
    return find(session.history.document.getState().pages[pageId]?.doc.content ?? [])?.props;
  };
  const labels = () => session.history.entries().map((entry) => entry.label);
  return { session, home: site.homePageId, about, props, labels };
}

const lookOf = (props: Readonly<Record<string, unknown>> | undefined) =>
  Object.fromEntries(Object.entries(props ?? {}).filter(([name]) => name.startsWith("look")));

describe("lookFieldsOf (2.27)", () => {
  it("is the Appearance group's fields, never a component's own", () => {
    const buttonDef = siteLibrary.components.Button;
    if (buttonDef === undefined) throw new Error("no Button");
    const fields = lookFieldsOf(buttonDef);
    expect(fields).toEqual(expect.arrayContaining(["lookShadow", "lookBackground", "lookSize"]));
    expect(fields).not.toContain("label");
    // The hover row too: its effect, speed and movement (2.28).
    expect(fields).toEqual(expect.arrayContaining(["hover", "hoverSpeed", "hoverEasing"]));
    expect(fields.every((name) => name.startsWith("look") || name.startsWith("hover"))).toBe(true);
  });

  it("holds Style this ‹component›…'s deeper fields too, in the dialog's groups (3.13b)", () => {
    const buttonDef = siteLibrary.components.Button;
    if (buttonDef === undefined) throw new Error("no Button");

    expect(lookFieldsOf(buttonDef)).toEqual(
      expect.arrayContaining(["lookGradientFrom", "lookBorderTop", "lookPadding"]),
    );
    // Every Appearance field is one, as before.
    for (const [name, field] of Object.entries(buttonDef.fields)) {
      if (field.optionGroup?.id === APPEARANCE_GROUP_ID) {
        expect(lookFieldsOf(buttonDef), name).toContain(name);
      }
    }
  });

  it("is, for every component, fields a kind's look in the theme holds (3.12, CT-1)", () => {
    // What *Apply this look* copies is what the theme's look for the kind can hold.
    for (const [type, def] of Object.entries(siteLibrary.components)) {
      for (const name of lookFieldsOf(def)) {
        expect(LOOK_FIELDS, `${type}.${name}`).toContain(name);
      }
    }
  });

  it("is none of a site's own component's, whatever its fields are called (#2803)", () => {
    // Webforge refuses these names as a component is defined, but a site's file could hold them.
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      fields: { hover: { kind: "text", label: "Hover" }, hoverSpeed: { kind: "text", label: "S" } },
      defaults: { hover: "x", hoverSpeed: "y" },
    });
    const def = withStoredComponents(siteLibrary, [card]).components[card.type];
    if (def === undefined) throw new Error("no Price card");
    expect(Object.keys(def.fields)).toEqual(["hover", "hoverSpeed"]);
    expect(lookFieldsOf(def)).toEqual([]);

    const { session, home } = setUp((site) => {
      site.components[card.id] = card;
      site.pages[site.homePageId]?.doc.content.push(
        section("own", [
          { type: card.type, props: { id: "one", hover: "mine" } },
          { type: card.type, props: { id: "two", hover: "theirs" } },
        ]),
      );
    });
    session.select("one");
    // Style This… and Apply Look are off, and there's no look to give the other one.
    const site = session.history.document.getState();
    expect(ownLookRefusal(site, session.library, { pageId: home, nodeId: "one" }, false)).toBe(
      reason("style.command.none"),
    );
    expect(lookChange(session, "site")).toBeUndefined();
  });
});

describe("Apply Look to Every… (2.27, ST-4)", () => {
  it("gives every Button on the site the look, after asking, as one labelled undo step", async () => {
    const { session, home, about, props, labels } = setUp();
    const siteWide = siteWideForTest();

    expect(await applyLookToAll(session, "site", siteWide, () => undefined)).toBe(true);

    for (const [page, id] of [
      [home, "plain"],
      [about, "other"],
      [about, "hid"],
    ] as const) {
      expect(lookOf(props(page, id)), id).toEqual(LOOK);
    }
    // Its own content, and anything not a Button, as they were.
    expect(props(home, "plain")?.label).toBe("Book");
    expect(lookOf(props(home, "h"))).toEqual({});
    expect(labels()).toEqual(["Applied the Button look to 3 others"]);
    // The question said how many change, how many of them are hidden, and on how many pages.
    expect(siteWide.asked).toEqual([
      {
        action: "Give Every Button on the Site This Look?",
        description:
          "This gives 3 other Button elements the same look. 1 of them is hidden in Layers.",
        confirm: "Apply Look",
        destructive: false,
        skippable: true,
        affectedPages: 2,
      },
    ]);

    session.history.undo();
    expect(lookOf(props(home, "plain"))).toEqual({});
    expect(lookOf(props(about, "other"))).toEqual({});
    expect(lookOf(props(home, "styled"))).toEqual(LOOK);
  });

  it("applies at once with Ask before changes… off, saying so, and Undo brings it back (#2543)", async () => {
    const { session } = setUp();
    const siteWide = siteWideForTest({ askFirst: false });
    const notices = skippedNoticesForTest(siteWide, session);
    const before = session.history.document.getState();

    expect(await applyLookToAll(session, "site", siteWide, () => undefined)).toBe(true);

    expect(siteWide.asked).toEqual([]);
    expect(notices).toEqual(["Applied the Button look to 3 others · 2 pages of your site changed"]);
    session.history.undo();
    expect(session.history.document.getState()).toEqual(before);
  });

  it("gives a hover's speed with the effect it needs, one left to the theme's look included", async () => {
    // The effect is the source's own, or the theme's for every Button, which "plain" turns off.
    for (const [own, looks] of [
      [{ hover: "lift" }, undefined],
      [{}, { Button: { hover: "lift" } }],
    ] as const) {
      const { session, home, props } = setUp((site) => {
        site.theme.looks = looks;
        const find = (id: string) =>
          findNode(site.pages[site.homePageId]?.doc.content ?? [], (node) => node.props.id === id);
        Object.assign(find("styled")?.props ?? {}, own, { hoverSpeed: "slow" });
        Object.assign(find("plain")?.props ?? {}, { hover: "none" });
      });

      expect(await applyLookToAll(session, "page", siteWideForTest(), () => undefined)).toBe(true);

      expect(props(home, "plain")?.hover).toBe(own.hover);
      expect(props(home, "plain")?.hoverSpeed).toBe("slow");
    }
  });

  it("copies a gradient and borders on one side, as the dialog sets them (3.13b)", async () => {
    const deeper = {
      lookGradientDirection: "toRight",
      lookGradientFrom: "primary",
      lookGradientTo: "accent-300",
      lookBorderBottom: "thick",
      lookBorderStyle: "dashed",
    };
    const { session, home, props } = setUp((site) => {
      const styled = findNode(
        site.pages[site.homePageId]?.doc.content ?? [],
        (node) => node.props.id === "styled",
      );
      if (styled !== undefined) Object.assign(styled.props, deeper);
    });

    expect(await applyLookToAll(session, "page", siteWideForTest(), () => undefined)).toBe(true);

    expect(props(home, "plain")).toMatchObject(deeper);
  });

  it("changes nothing when the question is cancelled", async () => {
    const { session, about, props, labels } = setUp();
    const before = session.history.document.getState();

    expect(
      await applyLookToAll(session, "site", siteWideForTest({ agree: false }), () => undefined),
    ).toBe(false);

    expect(session.history.document.getState()).toBe(before);
    expect(lookOf(props(about, "other"))).toEqual({});
    expect(labels()).toEqual([]);
  });

  it("changes only the page shown for “on this page”, without asking", async () => {
    const { session, home, about, props, labels } = setUp();
    const siteWide = siteWideForTest();

    expect(await applyLookToAll(session, "page", siteWide, () => undefined)).toBe(true);

    expect(siteWide.asked).toEqual([]);
    expect(lookOf(props(home, "plain"))).toEqual(LOOK);
    expect(lookOf(props(about, "other"))).toEqual({});
    expect(labels()).toEqual(["Applied the Button look to 1 other"]);
  });

  it("gives a hover as the source draws it, where it has one it doesn't offer (#1574)", async () => {
    const features = (id: string, props: Record<string, unknown>): NodeDoc => ({
      type: "Features",
      props: { id, items: [], ...props },
    });
    const devices = { $responsive: { desktop: "lift", mobile: "grow" } };
    const { session, home, props } = setUp((site) => {
      // In rows, a hover is on the picture, with no text to underline.
      site.pages[site.homePageId]?.doc.content.push(
        features("rows", { variant: "rows", hover: "underline" }),
        features("cards", { variant: "cards", hover: "lift" }),
        features("devices", { variant: "rows", hover: devices }),
      );
    });
    session.select("rows");

    await applyLookToAll(session, "site", siteWideForTest(), () => undefined);

    expect(props(home, "cards")?.hover).toBe("none");

    session.history.undo();
    session.select("devices");
    await applyLookToAll(session, "site", siteWideForTest(), () => undefined);
    expect(props(home, "cards")?.hover).toEqual(devices);
  });

  it("takes away a look the source doesn't have: the theme's look everywhere", async () => {
    const { session, home, about, props } = setUp((site, aboutId) => {
      const other = site.pages[aboutId]?.doc.content[0]?.props.content as NodeDoc[];
      Object.assign(other[0]?.props ?? {}, { lookItalic: true, lookShadow: "small" });
    });
    session.select("plain");

    await applyLookToAll(session, "site", siteWideForTest(), () => undefined);

    // Taken off, as Reset takes a value off: no key left holding nothing.
    expect(lookOf(props(about, "other"))).toEqual({});
    expect(Object.hasOwn(props(about, "other") ?? {}, "lookShadow")).toBe(false);
    expect(Object.hasOwn(props(home, "styled") ?? {}, "lookShadow")).toBe(false);
    expect(lookOf(props(home, "styled"))).toEqual({});
  });

  it("leaves a field the source leaves to its kind's look to the look on every other (3.12)", async () => {
    const { session, home, about, props } = setUp((site, aboutId) => {
      site.theme.looks = { Button: { lookBorder: "thick" } };
      const other = site.pages[aboutId]?.doc.content[0]?.props.content as NodeDoc[];
      Object.assign(other[0]?.props ?? {}, { lookBorder: "none" });
    });

    await applyLookToAll(session, "site", siteWideForTest(), () => undefined);

    // Not the component's default written in: each follows the theme's look for Buttons.
    expect(Object.hasOwn(props(home, "plain") ?? {}, "lookBorder")).toBe(false);
    expect(Object.hasOwn(props(about, "other") ?? {}, "lookBorder")).toBe(false);
    expect(lookOf(props(home, "plain"))).toEqual(LOOK);
  });

  it("takes values off one that draws its kind's look with its own, so it follows the look (3.12)", async () => {
    const { session, home, props } = setUp((site) => {
      site.theme.looks = { Button: LOOK };
    });
    session.select("plain");

    // The styled Button draws the theme's look for Buttons too, but with values of its own, which
    // a later change to the look wouldn't reach; the others leave it to the look already.
    expect(lookChange(session, "site")?.targets.map((target) => target.node.props.id)).toEqual([
      "styled",
    ]);
    await applyLookToAll(session, "site", siteWideForTest(), () => undefined);
    expect(lookOf(props(home, "styled"))).toEqual({});
  });

  it("changes a shared section's element once, which all its copies show, asking first", async () => {
    const { session, home, labels } = setUp((site, about) => {
      const page = site.pages[about];
      if (page !== undefined) page.doc.content = [];
    });
    // The plain Button's section, saved as a shared section and placed on About too.
    session.select("s");
    const plainSection = session.history.document.getState().pages[home]?.doc.content[0];
    expect(plainSection?.props.id).toBe("s");
    saveAsSharedSection(session, "Booking");
    const [shared] = Object.values(session.history.document.getState().sharedSections);
    if (shared === undefined) throw new Error("not saved");
    const copy = session.history.document.getState().pages[home]?.doc.content[0];
    expect(copy?.props.sharedSectionId).toBe(shared.id);

    // A Button of the page's own, styled, gives its look to the plain one in the shared section;
    // the other there has it already.
    session.edit("props", "Added", (draft) => {
      draft.pages[home]?.doc.content.push(section("own", [button("mine", LOOK)]));
    });
    session.select("mine");
    const change = lookChange(session, "page");
    expect(change?.targets.map((target) => target.node.props.id)).toEqual(["plain"]);
    expect(change?.pages).toEqual([home]);

    expect(applyLook(session, change ?? never())).toBe(true);
    const after = session.history.document.getState().sharedSections[shared.id];
    const inside = (after?.section.props.content as NodeDoc[] | undefined) ?? [];
    expect(lookOf(inside.find((node) => node.props.id === "plain")?.props)).toEqual(LOOK);
    expect(labels().at(-1)).toBe("Applied the Button look to 1 other");
  });

  it("changes the shared Footer's Button there once, and asks: it is on every page", async () => {
    const { session, labels } = setUp((site) => {
      site.layout.footer = [section("foot", [button("footer-button")])];
    });
    const siteWide = siteWideForTest();

    await applyLookToAll(session, "page", siteWide, () => undefined);

    const footer = session.history.document.getState().layout.footer;
    const inside = (footer[0]?.props.content as NodeDoc[] | undefined) ?? [];
    expect(lookOf(inside[0]?.props)).toEqual(LOOK);
    // "On this page" says why other pages change.
    expect(siteWide.asked[0]).toMatchObject({
      action: "Give Every Button on This Page This Look?",
      description:
        "This gives 2 other Button elements the same look. The Footer is on other pages too.",
      destructive: false,
      skippable: true,
      affectedPages: Object.keys(session.history.document.getState().pages).length,
    });
    expect(labels()).toEqual(["Applied the Button look to 2 others"]);
  });

  it("counts a shared section's elements as hidden when every copy of it is hidden", () => {
    const { session, home, about } = setUp((site, aboutId) => {
      const page = site.pages[aboutId];
      if (page !== undefined) page.doc.content = [];
    });
    session.select("s");
    saveAsSharedSection(session, "Booking");
    const [shared] = Object.values(session.history.document.getState().sharedSections);
    if (shared === undefined) throw new Error("not saved");
    // A second copy on About; both hidden in Layers.
    session.edit("props", "Placed and hid", (draft) => {
      draft.pages[about]?.doc.content.push({
        type: "SharedSectionCopy",
        props: { id: "copy-about", sharedSectionId: shared.id },
      });
      for (const page of [home, about]) {
        for (const node of draft.pages[page]?.doc.content ?? []) node.props.hidden = true;
      }
      draft.pages[home]?.doc.content.push(section("own", [button("mine", LOOK)]));
    });
    session.select("mine");
    // The plain Button in it; the styled one has the look already.
    expect(lookChange(session, "site")).toMatchObject({ hidden: 1 });

    // One copy shown again: its elements are on a page, not hidden.
    session.edit("props", "Showed", (draft) => {
      const copy = draft.pages[about]?.doc.content[0];
      if (copy !== undefined) delete copy.props.hidden;
    });
    expect(lookChange(session, "site")).toMatchObject({ hidden: 0 });
  });

  it("says so, and records nothing, when every one has the look already", async () => {
    const { session, labels } = setUp((site) => {
      const home = site.pages[site.homePageId]?.doc.content[0]?.props.content as NodeDoc[];
      Object.assign(home[1]?.props ?? {}, structuredClone(LOOK));
    });
    const notify = vi.fn();

    expect(await applyLookToAll(session, "page", siteWideForTest(), notify)).toBe(false);

    expect(notify).toHaveBeenCalledWith("Every Button on this page has this look already.");
    expect(labels()).toEqual([]);
  });

  it("names sections as sections in the question", () => {
    const { session } = setUp((site) => {
      Object.assign(site.pages[site.homePageId]?.doc.content[0]?.props ?? {}, LOOK);
    });
    session.select("s");
    // About's two, and the "Page not found" page's.
    const change = lookChange(session, "site");
    if (change === undefined) throw new Error("no change");
    expect(lookConfirmation(change, "site")).toEqual({
      action: "Give Every Section on the Site This Look?",
      description:
        "This gives 3 other Section sections the same look. 1 of them is hidden in Layers.",
      confirm: "Apply Look",
      destructive: false,
      skippable: true,
      affectedPages: 2,
    });
  });
});

describe("registerLookCommands (2.27)", () => {
  function registered(session: EditorSession) {
    const registry = createCommandRegistry();
    const notify = vi.fn();
    const siteWide = siteWideForTest();
    const commands = registerLookCommands(registry, session, {
      beforeAction: () => undefined,
      siteWide,
      notify,
    });
    return { registry, commands, siteWide, notify };
  }

  it("names the selected element's kind, and is off with nothing selected or in Content mode", () => {
    const { session } = setUp();
    const { registry, commands } = registered(session);

    expect(registry.get(LOOK_COMMANDS.page)).toMatchObject({
      label: "Apply Look to Every Button on This Page",
      enabled: true,
    });
    expect(registry.get(LOOK_COMMANDS.site)?.label).toBe("Apply Look to Every Button on the Site");

    session.select(null);
    expect(registry.get(LOOK_COMMANDS.site)).toMatchObject({
      label: "Apply Look to All Like It on the Site",
      enabled: false,
    });

    session.select("plain");
    commands.setLayoutLocked(true);
    expect(registry.get(LOOK_COMMANDS.page)?.enabled).toBe(false);
    registry.run(LOOK_COMMANDS.page);
    expect(session.history.entries()).toEqual([]);

    commands.remove();
    expect(registry.get(LOOK_COMMANDS.page)).toBeUndefined();
  });

  it("says why it's off: Content mode, the shared Header or Footer, or a part of one (#1801)", () => {
    // A Footer column, with a Text in it, in the shared Footer.
    const { session } = setUp((site) => {
      const footer = site.layout.footer[0];
      if (footer === undefined) throw new Error("no Footer");
      footer.props.columns = [
        {
          type: "FooterColumn",
          props: {
            id: "column",
            content: [{ type: "Text", props: { id: "note", text: "Open daily" } }],
          },
        },
      ];
    });
    const { registry, commands } = registered(session);
    const reasons = () =>
      [LOOK_COMMANDS.page, LOOK_COMMANDS.site].map((id) => registry.get(id)?.disabledReason);

    // An element of the page, with a look: on, so no reason. With nothing selected, off, saying so.
    expect(reasons()).toEqual([undefined, undefined]);
    session.select(null);
    expect(reasons()).toEqual([
      "Nothing selected: select an element first.",
      "Nothing selected: select an element first.",
    ]);
    for (const [id, why] of [
      ["header", "Part of the shared Header: style it in the Edit panel's Style tab."],
      ["footer", "Part of the shared Footer: style it in the Edit panel's Style tab."],
      ["column", "Part of the shared Footer: select the Footer to style it."],
      // A Text in the Footer has a look of its own: on.
      ["note", undefined],
    ] as const) {
      session.select(id);
      expect(reasons(), id).toEqual([why, why]);
      expect(
        ownLookRefusal(
          session.history.document.getState(),
          session.library,
          session.ui.getState(),
          false,
        ),
      ).toBe(why);
    }
    commands.setLayoutLocked(true);
    expect(reasons()).toEqual([
      "The layout is locked in Content mode: switch to Design mode to change it.",
      "The layout is locked in Content mode: switch to Design mode to change it.",
    ]);
    // Style This… styles one: with several selected it's off, saying so, though the first has a
    // look of its own (#2187).
    expect(
      ownLookRefusal(
        session.history.document.getState(),
        session.library,
        { ...session.ui.getState(), nodeId: "note", others: ["column"] },
        false,
      ),
    ).toBe("More than one selected: select just one first.");
    // One selected but found nowhere isn't on the page, not "nothing selected" (#2251).
    expect(
      ownLookRefusal(
        session.history.document.getState(),
        session.library,
        { ...session.ui.getState(), nodeId: "nowhere", others: [] },
        false,
      ),
    ).toBe(reason("shell.disabled.notOnPage"));
  });

  it("says a child item is styled through what holds it, on a page and in a linked copy (#1815)", () => {
    const list = (id: string, item: string): NodeDoc => ({
      type: "List",
      props: { id, items: [{ type: "ListItem", props: { id: item, text: "One" } }] },
    });
    const { session, home } = setUp((site) => {
      const page = site.pages[site.homePageId];
      page?.doc.content.push(
        section("more", [
          list("list", "item"),
          {
            type: "Columns",
            props: {
              id: "columns",
              columns: [{ type: "Column", props: { id: "column", content: [button("inColumn")] } }],
            },
          },
        ]),
        section("booking", [list("sharedList", "sharedItem")]),
      );
    });
    // The second section, saved as a shared section: the page holds a linked copy of it.
    session.select("booking");
    saveAsSharedSection(session, "Booking");
    const copy = session.history.document.getState().pages[home]?.doc.content[2]?.props.id;
    if (copy === undefined) throw new Error("not saved");
    const { registry } = registered(session);
    const reason = () => registry.get(LOOK_COMMANDS.page)?.disabledReason;

    for (const [id, why] of [
      ["item", "Inside the List: style the List instead."],
      ["column", "Inside the Columns: style the Columns instead."],
      // An element in a Column has a look of its own: on.
      ["inColumn", undefined],
      [copiedNodeId(copy, "sharedItem"), "Inside the List: style the List instead."],
    ] as const) {
      session.select(id);
      expect(reason(), id).toBe(why);
    }
  });

  it("finds something holding every child kind with no style that has one (#1815)", () => {
    // Which kinds each kind's slots allow: a child kind's holders.
    const holders = new Map<string, string[]>();
    for (const [type, component] of Object.entries(siteLibrary.components)) {
      for (const field of Object.values(component.fields)) {
        if (field.kind !== "slot") continue;
        for (const allowed of field.allow ?? []) {
          holders.set(allowed, [...(holders.get(allowed) ?? []), type]);
        }
      }
    }
    // Style This… and Apply Look need a look; Copy Style needs fields in the Style tab.
    for (const [rule, fieldsOf] of [
      ["a look", lookFieldsOf],
      ["a Style tab", styleFieldsOf],
    ] as const) {
      const styled = (type: string) => {
        const component = siteLibrary.components[type];
        return component !== undefined && fieldsOf(component).length > 0;
      };
      // A kind with no style of its own is styled through a holder that has one, or is one of the
      // shared Header and Footer (PR 1814's reasons), or through what holds its holder.
      const reached = (type: string, seen: readonly string[] = []): boolean =>
        styled(type) ||
        siteLibrary.components[type]?.place === "layout" ||
        (holders.get(type) ?? []).every(
          (holder) => !seen.includes(holder) && reached(holder, [...seen, type]),
        );
      const children = Object.keys(siteLibrary.components).filter(
        (type) => !styled(type) && siteLibrary.components[type]?.place === "child",
      );
      expect(children.length, rule).toBeGreaterThan(10);
      expect(
        children.filter((type) => !reached(type)),
        rule,
      ).toEqual([]);
      // Every section and element has one of its own: the reasons name a holder for a child only.
      expect(
        Object.keys(siteLibrary.components).filter(
          (type) =>
            !styled(type) &&
            !["child", "layout"].includes(siteLibrary.components[type]?.place ?? ""),
        ),
        rule,
      ).toEqual([]);
      // Every child kind has a holder: one with none would never get a reason.
      expect(
        children.filter((type) => (holders.get(type) ?? []).length === 0),
        rule,
      ).toEqual([]);
    }
  });

  it("runs from the Edit menu", async () => {
    const { session, home, props } = setUp();
    const { registry, siteWide } = registered(session);

    registry.run(LOOK_COMMANDS.site);
    await vi.waitFor(() => expect(lookOf(props(home, "plain"))).toEqual(LOOK));
    expect(siteWide.asked).toHaveLength(1);
  });
});

function never(): never {
  throw new Error("unreachable");
}

describe("Apply Look to Every… in a Blog's design (#936)", () => {
  const BLOG = "blog" as CollectionId;

  /** The site above with a Blog of two posts, its design holding a plain Button. */
  const withBlog = () =>
    setUp((site) => {
      insertBlog(site, BLOG, "older" as PageId, "2026-01-05");
      insertPost(site, BLOG, "newer" as PageId, "Spring opening", {}, "2026-03-01");
      const blog = site.collections[BLOG];
      if (blog === undefined) throw new Error("no Blog");
      blog.design.after = [section("design-end", [button("design-button")])];
    });
  const designButton = (session: EditorSession) =>
    findNode(
      session.history.document.getState().collections[BLOG]?.design.after ?? [],
      (node) => node.props.id === "design-button",
    );

  it("gives the design's Button the look once, for every post, over the whole site", async () => {
    const { session } = withBlog();

    const change = lookChange(session, "site");
    const target = change?.targets.find((each) => each.node.props.id === "design-button");
    expect(target?.pages).toEqual(["older", "newer"]);
    expect(change?.targets.filter((each) => each.node.props.id === "design-button")).toHaveLength(
      1,
    );

    await applyLookToAll(session, "site", siteWideForTest(), () => undefined);
    expect(lookOf(designButton(session)?.props)).toEqual(LOOK);
  });

  it("from a post, reaches the design, saying its other posts show it, named by the Blog", async () => {
    const { session, labels } = withBlog();
    session.showPage("newer" as PageId);
    session.edit("props", "Added", (draft) => {
      draft.pages["newer" as PageId]?.doc.content.push(section("own", [button("mine", LOOK)]));
    });
    session.select("mine");
    const siteWide = siteWideForTest();

    await applyLookToAll(session, "page", siteWide, () => undefined);

    expect(lookOf(designButton(session)?.props)).toEqual(LOOK);
    expect(siteWide.asked[0]?.description).toBe(
      "This gives 1 other Button the same look. The design of “Blog” is on its other posts too.",
    );
    expect(labels().at(-1)).toBe("Applied the Button look to 1 other in the design of “Blog”");
  });

  it("gives the look from the design's own Button to the others", () => {
    const { session } = withBlog();
    session.showPage("older" as PageId);
    session.edit("props", "Styled", (draft) => {
      const node = findNode(
        draft.collections[BLOG]?.design.after ?? [],
        (each) => each.props.id === "design-button",
      );
      if (node !== undefined) Object.assign(node.props, LOOK);
    });
    session.select("design-button");

    const change = lookChange(session, "site");
    expect(change?.targets.map((each) => each.node.props.id)).not.toContain("design-button");
    expect(change?.targets.length).toBeGreaterThan(0);
  });
});
