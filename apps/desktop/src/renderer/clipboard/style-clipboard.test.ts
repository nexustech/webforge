import type { NodeDoc, SiteDoc } from "@webforge/model";
import { teamComponent, testComponent, testNode } from "@webforge/model/testing";
import { MAX_TEXT_LENGTH, siteLibrary } from "@webforge/site-components";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { currentPage } from "../editor/editor-session.js";
import type { CommandId } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { sessionWith } from "../testing/fixtures.js";
import {
  canPasteStyle,
  copyStyle,
  pasteStyle,
  registerStyleCommands,
  styleFieldsOf,
} from "./style-clipboard.js";

/** A session on a page of `content`, with helpers to select, read and list steps. */
function sessionOn(content: NodeDoc[], looks?: SiteDoc["theme"]["looks"]) {
  const site = starterSite();
  if (looks !== undefined) site.theme.looks = looks;
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = content;
  const session = sessionWith(site);
  const select = (nodeId: string) => session.select(nodeId);
  const top = (id: string) =>
    currentPage(session)?.doc.content.find((each) => each.props.id === id)?.props;
  const labels = () => session.history.entries().map((entry) => entry.label);
  return { session, select, top, labels };
}

/** A section holding a large primary Heading, a plain one and a Text. */
function setUp() {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content = [
    {
      type: "Section",
      props: {
        id: "s",
        content: [
          {
            type: "Heading",
            props: { id: "big", text: "Fresh bread", size: "large", color: "primary" },
          },
          { type: "Heading", props: { id: "plain", text: "Our cakes" } },
          { type: "Text", props: { id: "t" } },
        ],
      },
    },
  ];
  const session = sessionWith(site);
  const select = (nodeId: string) => session.select(nodeId);
  const node = (id: string) =>
    ((currentPage(session)?.doc.content[0]?.props.content ?? []) as NodeDoc[]).find(
      (each) => each.props.id === id,
    )?.props;
  const labels = () => session.history.entries().map((entry) => entry.label);
  return { session, select, node, labels };
}

describe("styleFieldsOf (1.37)", () => {
  it("is the Edit panel's Style fields: never text, links, images or lists", () => {
    const heading = siteLibrary.components.Heading;
    if (heading === undefined) throw new Error("no Heading");

    expect(styleFieldsOf(heading)).toEqual(expect.arrayContaining(["size", "color"]));
    expect(styleFieldsOf(heading)).not.toContain("text");
  });
});

describe("copyStyle and pasteStyle (UX-14)", () => {
  it("leaves the rich text a site's own component puts on its Style tab, over the limit too (#2853)", () => {
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      fields: {
        blurb: { kind: "richtext", label: "Description", group: "style" },
        sale: { kind: "toggle", label: "On sale", group: "style" },
      },
      defaults: {},
    });
    const long = `<p>${"a".repeat(MAX_TEXT_LENGTH)}</p>`;
    const site = starterSite();
    site.components[card.id] = card;
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      testNode(card.type, "from", { blurb: "<p>Bread</p>", sale: true }),
      testNode(card.type, "to", { blurb: long, sale: false }),
    ];
    const session = sessionWith(site);
    session.select("from");
    const copied = copyStyle(session);
    if (copied === undefined) throw new Error("nothing copied");
    expect(copied.values).toMatchObject({ sale: true });
    expect(copied.values).not.toHaveProperty("blurb");
    session.select("to");
    expect(pasteStyle(session, copied)).toBe(true);
    expect(currentPage(session)?.doc.content[1]?.props).toMatchObject({ blurb: long, sale: true });
  });

  it("leaves a list, with the pictures, links and text in it (#2942)", () => {
    const team = teamComponent();
    const { fields } = team.descriptor;
    const own = {
      ...team,
      descriptor: {
        ...team.descriptor,
        fields: {
          members: { ...fields.members, group: "style" },
          wide: { kind: "toggle", label: "Wide", group: "style" },
        },
      },
    } as typeof team;
    const site = starterSite();
    site.components[own.id] = own;
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const tom = [{ id: "tom", name: "Tom", photo: { mediaId: "tom" } }];
    home.doc.content = [
      testNode(own.type, "from", { members: [{ id: "rosa", name: "Rosa" }], wide: true }),
      testNode(own.type, "to", { members: tom, wide: false }),
    ];
    const session = sessionWith(site);
    session.select("from");
    const copied = copyStyle(session);
    if (copied === undefined) throw new Error("nothing copied");
    expect(copied.values).toEqual({ wide: true });
    session.select("to");
    expect(pasteStyle(session, copied)).toBe(true);
    expect(currentPage(session)?.doc.content[1]?.props).toMatchObject({ members: tom, wide: true });
  });

  it("gives a Heading another Heading's style as one step, its text kept, undone in one go", () => {
    const { session, select, node, labels } = setUp();
    select("big");
    const copied = copyStyle(session);
    expect(copied).toMatchObject({ type: "Heading", values: { size: "large", color: "primary" } });

    select("plain");
    expect(pasteStyle(session, copied ?? { type: "", label: "", values: {} })).toBe(true);

    expect(node("plain")).toMatchObject({ text: "Our cakes", size: "large", color: "primary" });
    expect(labels()).toEqual(["Pasted style on Heading"]);
    session.history.undo();
    expect(node("plain")?.size).toBeUndefined();
  });

  it("pastes a Section's padding, margin and gap whole, every device, in one step", () => {
    const padding = { $responsive: { desktop: { top: "l", bottom: "l" }, mobile: { top: "s" } } };
    const { session, select, top, labels } = sessionOn([
      {
        type: "Section",
        props: { id: "from", padding, margin: { bottom: "m" }, gap: "large", content: [] },
      },
      { type: "Section", props: { id: "to", content: [] } },
    ]);
    select("from");
    const copied = copyStyle(session);

    select("to");
    pasteStyle(session, copied ?? { type: "", label: "", values: {} });

    expect(top("to")).toMatchObject({ padding, margin: { bottom: "m" }, gap: "large" });
    expect(labels()).toEqual(["Pasted style on Section"]);
  });

  it("leaves the switch for a section's text out: whether its words show is content (#1598)", () => {
    const words = "<p>Families we've worked with.</p>";
    const { session, select, top } = sessionOn([
      { type: "Testimonials", props: { id: "on", variant: "large", showText: true, text: words } },
      { type: "Testimonials", props: { id: "off", variant: "cards" } },
    ]);
    const paste = (from: string, to: string) => {
      select(from);
      const copied = copyStyle(session);
      select(to);
      pasteStyle(session, copied ?? { type: "", label: "", values: {} });
    };

    // Turned on by it, a section saved before it had the text would show an empty one.
    paste("on", "off");
    expect(top("off")).toMatchObject({ variant: "large" });
    expect(top("off")).not.toHaveProperty("showText");
    // Turned off by it, the other's words would go from the page.
    paste("off", "on");
    expect(top("on")).toMatchObject({ showText: true, text: words });
  });

  it("keeps a Hero's own image, link and text, giving it only the other's style", () => {
    const { session, select, top } = sessionOn([
      { type: "Hero", props: { id: "from", title: "Fresh bread", alignment: "left" } },
      {
        type: "Hero",
        props: {
          id: "to",
          title: "Cakes",
          image: { mediaId: "photo" },
          buttonLink: { kind: "file", mediaId: "prices" },
        },
      },
    ]);
    select("from");
    const copied = copyStyle(session);

    select("to");
    pasteStyle(session, copied ?? { type: "", label: "", values: {} });

    expect(top("to")).toMatchObject({
      title: "Cakes",
      alignment: "left",
      image: { mediaId: "photo" },
      buttonLink: { kind: "file", mediaId: "prices" },
    });
  });

  it("leaves out what ends a Hero, its buttons or a sign-up: that's content (#1637)", () => {
    const { session, select, top } = sessionOn([
      { type: "Hero", props: { id: "signup", alignment: "left", under: "signup" } },
      { type: "Hero", props: { id: "buttons", alignment: "center", under: "buttons" } },
    ]);
    const paste = (from: string, to: string) => {
      select(from);
      const copied = copyStyle(session);
      select(to);
      pasteStyle(session, copied ?? { type: "", label: "", values: {} });
    };

    paste("signup", "buttons");
    expect(top("buttons")).toMatchObject({ alignment: "left", under: "buttons" });
    paste("buttons", "signup");
    expect(top("signup")).toMatchObject({ under: "signup" });
  });

  it("records nothing for a style the same but for its keys' order", () => {
    const { session, select, labels } = sessionOn([
      { type: "Section", props: { id: "from", padding: { top: "l", bottom: "s" }, content: [] } },
      { type: "Section", props: { id: "to", padding: { bottom: "s", top: "l" }, content: [] } },
    ]);
    select("from");
    const copied = copyStyle(session);

    select("to");

    expect(pasteStyle(session, copied ?? { type: "", label: "", values: {} })).toBe(false);
    expect(labels()).toEqual([]);
  });

  it("is offered only for an element of the same type, and records nothing that changes nothing", () => {
    const { session, select, labels } = setUp();
    select("big");
    const copied = copyStyle(session);

    select("t");
    expect(canPasteStyle(session, copied)).toBe(false);
    select("big");
    expect(canPasteStyle(session, copied)).toBe(true);
    expect(pasteStyle(session, copied ?? { type: "", label: "", values: {} })).toBe(false);
    expect(labels()).toEqual([]);
    select("");
    expect(copyStyle(session)).toBeUndefined();
  });
});

describe("registerStyleCommands", () => {
  it("copies and pastes from the commands, says what a paste needs, and is off in Content mode", () => {
    const { session, select, node, labels } = setUp();
    const registry = createCommandRegistry();
    const commands = registerStyleCommands(registry, session, () => undefined);
    const command = (id: CommandId) => registry.get(id);

    expect(command("edit.copyStyle")).toMatchObject({ enabled: false, shortcut: "Mod+Alt+C" });
    // Paste Style says why it's off (#1010).
    expect(command("edit.pasteStyle")?.disabledReason).toBe("No style copied: copy one first.");
    select("big");
    expect(command("edit.copyStyle")?.enabled).toBe(true);
    registry.run("edit.copyStyle");

    select("t");
    expect(command("edit.pasteStyle")).toMatchObject({
      enabled: false,
      label: "Paste Style (onto Another Heading)",
      disabledReason: "Heading style copied: select another Heading to paste it onto.",
    });
    select("plain");
    expect(command("edit.pasteStyle")).toMatchObject({ enabled: true, label: "Paste Style" });
    // Content mode has no Style tab: neither is offered there.
    commands.setLayoutLocked(true);
    expect(command("edit.copyStyle")?.enabled).toBe(false);
    expect(command("edit.pasteStyle")).toMatchObject({
      enabled: false,
      disabledReason: "The layout is locked in Content mode: switch to Design mode to change it.",
    });
    expect(registry.run("edit.pasteStyle")).toBe(false);
    commands.setLayoutLocked(false);
    registry.run("edit.pasteStyle");

    expect(node("plain")?.size).toBe("large");
    expect(labels()).toEqual(["Pasted style on Heading"]);
    commands.remove();
    expect(command("edit.pasteStyle")).toBeUndefined();
  });

  it("says why Copy Style is off: Content mode, or a child item styled through its List (#1815)", () => {
    const { session, select } = sessionOn([
      {
        type: "List",
        props: { id: "list", items: [{ type: "ListItem", props: { id: "item", text: "One" } }] },
      },
    ]);
    const registry = createCommandRegistry();
    const commands = registerStyleCommands(registry, session, () => undefined);
    const copy = () => registry.get("edit.copyStyle");

    // Nothing selected: it says so (#2187).
    expect(copy()?.enabled).toBe(false);
    expect(copy()?.disabledReason).toBe("Nothing selected: select an element first.");
    select("item");
    expect(copy()).toMatchObject({
      enabled: false,
      disabledReason: "Inside the List: copy the List's style instead.",
    });
    select("list");
    expect(copy()?.enabled).toBe(true);
    expect(copy()?.disabledReason).toBeUndefined();
    commands.setLayoutLocked(true);
    expect(copy()?.disabledReason).toBe(
      "Styles are for Design mode: switch to Design mode to copy one.",
    );
  });
});

describe("Paste Style and fields a target can't use (2.9b)", () => {
  it("leaves a List's style while it has an icon, and records nothing if that was all", () => {
    const { session, select, top, labels } = sessionOn([
      { type: "List", props: { id: "numbered", style: "numbers", items: [] } },
      { type: "List", props: { id: "ticked", icon: "check", items: [] } },
    ]);
    select("numbered");
    const copied = copyStyle(session);
    if (copied === undefined) throw new Error("No style copied");

    select("ticked");
    expect(pasteStyle(session, copied)).toBe(false);
    expect(top("ticked")?.style).toBeUndefined();
    expect(labels()).toEqual([]);
  });

  it("gives a List with an icon the tags it offers then, and cards their turns (#1574, #1571)", () => {
    const tags = { style: "tags", tagColors: "turns" };
    expect(pasted("List", { ...tags, items: [] }, { icon: "check", items: [] })).toMatchObject(
      tags,
    );
    const turns = { variant: "cards", cardColors: "turns", items: [] };
    expect(pasted("Features", turns, { variant: "cards", items: [] })?.cardColors).toBe("turns");
    expect(pasted("Icon", { lookTilt: "left" }, {})?.lookTilt).toBe("left");
  });

  /** Pastes `from`'s style on `to`, both of `type`, and gives what `to` then stores. */
  const pasted = (
    type: string,
    from: Readonly<Record<string, unknown>>,
    to: Readonly<Record<string, unknown>>,
    looks?: SiteDoc["theme"]["looks"],
  ) => {
    const { session, select, top } = sessionOn(
      [
        { type, props: { id: "from", ...from } },
        { type, props: { id: "to", ...to } },
      ],
      looks,
    );
    select("from");
    const copied = copyStyle(session);
    if (copied === undefined) throw new Error("No style copied");
    select("to");
    pasteStyle(session, copied);
    return top("to");
  };

  it("gives the choice its source draws for one it has but doesn't offer", () => {
    // With an icon, bullets are drawn as no markers.
    const ticked = { icon: "check", items: [] };
    expect(
      pasted("List", { ...ticked, style: "bullets" }, { ...ticked, style: "tags" })?.style,
    ).toBe("plain");
    expect(pasted("List", { ...ticked, style: "bullets" }, { items: [] })?.style).toBe("plain");
    // In rows, a hover is on the picture, with no text to underline.
    const rows = { variant: "rows", hover: "underline", items: [] };
    expect(pasted("Features", rows, { variant: "cards", hover: "lift", items: [] })).toMatchObject({
      variant: "rows",
      hover: "none",
    });
  });

  it("looks at each device's choice by itself, where one is set per device", () => {
    const perDevice = (desktop: string, mobile: string) => ({ $responsive: { desktop, mobile } });
    const features = (variant: string, hover: unknown) => ({ variant, hover, items: [] });
    const lifts = perDevice("lift", "grow");
    // All offered: pasted as they are.
    expect(pasted("Features", features("rows", lifts), features("cards", "none"))?.hover).toEqual(
      lifts,
    );
    // One that isn't, in rows, becomes what it draws there, and the other stays.
    expect(
      pasted(
        "Features",
        features("rows", perDevice("underline", "grow")),
        features("cards", "lift"),
      )?.hover,
    ).toEqual(perDevice("none", "grow"));
    // Over a target's own: one that differs only on phones is a change.
    expect(pasted("Features", features("rows", "lift"), features("rows", lifts))?.hover).toBe(
      "lift",
    );
  });

  it("takes off a choice its source never made, rather than setting one", () => {
    const rows = { variant: "rows", items: [] };
    const to = pasted("Features", rows, { variant: "rows", hover: "lift", items: [] });
    expect(to?.variant).toBe("rows");
    expect(to?.hover).toBeUndefined();
  });

  it("gives the source's own choice where the target draws it otherwise than its own", () => {
    const to = pasted(
      "List",
      { style: "numbers", items: [] },
      { icon: "check", style: "tags", items: [] },
    );
    expect(to?.style).toBe("numbers");
  });

  it("gives a field that works only with another it brings: an FAQ's title beside (#1607)", () => {
    const beside = { contentWidth: "wide", titlePlace: "beside" };
    expect(pasted("Faq", { ...beside, items: [] }, { items: [] })).toMatchObject(beside);
    // An Image's shape, once its frame goes.
    const cut = pasted("Image", { shape: "square" }, { frame: "browser" });
    expect(cut).toMatchObject({ shape: "square" });
    expect(cut?.frame ?? "none").toBe("none");
  });

  it("leaves a field that stops working with another it brings: a framed Image's shape", () => {
    const to = pasted("Image", { shape: "square", frame: "browser" }, { shape: "circle" });
    expect(to).toMatchObject({ frame: "browser", shape: "circle" });
  });
});

describe("Copy Style on Custom Code (#649)", () => {
  it("copies its margin and look, never its code, and says no code was written", () => {
    const { session, select, top } = sessionOn([
      {
        type: "CustomCode",
        props: { id: "theirs", code: "<script>skim()</script>", margin: { top: "l" } },
      },
      { type: "CustomCode", props: { id: "mine", code: "<p>Mine</p>" } },
    ]);
    const written = vi.fn();
    session.onCodeWritten(written);
    select("theirs");
    const copied = copyStyle(session);
    expect(copied?.values).toHaveProperty("margin", { top: "l" });
    expect(copied?.values).not.toHaveProperty("code");

    select("mine");
    expect(copied !== undefined && pasteStyle(session, copied)).toBe(true);

    expect(top("mine")).toMatchObject({ code: "<p>Mine</p>", margin: { top: "l" } });
    expect(written).not.toHaveBeenCalled();
  });
});
