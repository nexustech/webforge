import {
  type CollectionId,
  type ComponentId,
  copiedNodeId,
  eachElement,
  itemExampleKey,
  type NodeDoc,
  restoreSite,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
  type StoredComponent,
  storedComponentType,
} from "@webforge/model";
import { teamComponent, testComponent, testNode, testSite } from "@webforge/model/testing";
import { componentReach, fieldsLosing } from "@webforge/site-components/catalogue-data";
import { describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import type { EditorSession } from "./editor-session.js";
import {
  addComponent,
  changeComponent,
  keepComponent,
  removeComponent,
} from "./site-components.js";

const CARD = testComponent("pricecard0000000", {
  label: "Price card",
  place: "section",
  fields: {
    title: { kind: "text", label: "Title" },
    size: {
      kind: "select",
      label: "Size",
      options: [
        { label: "Small", value: "s" },
        { label: "Large", value: "l" },
      ],
    },
  },
  defaults: { title: "Our price" },
});
const CARD_ID = CARD.id;
const HOURS = "shared-hours" as SharedSectionId;
const BLOG = "blog" as CollectionId;

/** A use of the Price card, with its own values. */
const use = (id: string): NodeDoc => ({
  type: CARD.type,
  props: { id, title: "Cakes", size: "l" },
});

/**
 * The starter site with the Price card in every place one can be: on the home page (selected),
 * in the Footer, as a shared section with a copy on the home page, and in the Blog's design.
 */
function placedSession(): EditorSession {
  const start = starterSite();
  const home = start.pages[start.homePageId];
  if (home === undefined) throw new Error("No home page");
  home.doc.content.push(use("page-card"), {
    type: SHARED_COPY_TYPE,
    props: { id: "copy", sharedSectionId: HOURS },
  });
  const site: SiteDoc = {
    ...start,
    components: { [CARD_ID]: CARD },
    layout: { ...start.layout, footer: [...start.layout.footer, use("footer-card")] },
    sharedSections: { [HOURS]: { id: HOURS, name: "Hours", section: use("shared-card") } },
    collections: {
      [BLOG]: {
        id: BLOG,
        preset: "blog",
        name: "Blog",
        folder: "blog",
        fields: [],
        design: { before: [], after: [use("design-card")] },
      },
    },
  };
  const session = sessionWith(site);
  session.select("page-card");
  return session;
}

const site = (session: EditorSession) => session.history.document.getState();
const labels = (session: EditorSession) =>
  session.history.state.getState().entries.map((entry) => entry.label);

/** Every use of the Price card in the site, by id, with its props. */
function uses(doc: SiteDoc): Record<string, Record<string, unknown>> {
  const found: Record<string, Record<string, unknown>> = {};
  eachElement(doc, (node) => {
    if (node.type === CARD.type) found[node.props.id] = { ...node.props };
  });
  return found;
}

const EVERY_USE = ["footer-card", "page-card", "shared-card", "design-card"];

/** Rich text no one cleaned, as a hand-made file might hold it. */
const HOSTILE = "<img src=x onerror=alert(1)><p>Hi</p>";

/** `session`, recording the order it sends held text and edits in. */
function recorded(session: EditorSession): { session: EditorSession; order: string[] } {
  const order: string[] = [];
  return {
    order,
    session: {
      ...session,
      sendHeldText: async () => {
        order.push("sent");
        await session.sendHeldText();
      },
      edit: (...args: Parameters<EditorSession["edit"]>) => {
        order.push("edit");
        return session.edit(...args);
      },
    },
  };
}

/** A list field of prices, with item fields `fields`. */
const pricesField = (fields: Record<string, { kind: "text" | "toggle"; label: string }>) =>
  ({ kind: "list", label: "Prices", itemLabel: "Price", fields, defaults: {} }) as const;

/** The Price card with a list of prices, each with a name and a note, and a page that uses it. */
function listSession(): EditorSession {
  const start = starterSite();
  start.components[CARD_ID] = {
    ...CARD,
    descriptor: {
      ...CARD.descriptor,
      fields: {
        prices: pricesField({
          name: { kind: "text", label: "Name" },
          note: { kind: "text", label: "Note" },
        }),
      },
      defaults: {},
    },
  };
  start.pages[start.homePageId]?.doc.content.push({
    type: CARD.type,
    props: {
      id: "list-card",
      prices: [
        { id: "p1", name: "Loaf", note: "Fresh" },
        { id: "p2", name: "Bun" },
      ],
    },
  });
  return sessionWith(start);
}

describe("a site's own components in the editor (C1)", () => {
  it("adds one, not kept, with a new id its type is made of, in one step Undo takes back", async () => {
    const session = sessionWith();
    const { id: _id, type: _type, kept: _kept, ...draft } = CARD;

    const id = await addComponent(session, draft);

    if (id === undefined) throw new Error("Not added");
    expect(site(session).components[id]).toEqual({
      ...draft,
      id,
      type: storedComponentType(id),
      kept: false,
    });
    expect(labels(session)).toEqual(["Added “Price card”"]);
    session.history.undo();
    expect(site(session).components).toEqual({});
  });

  it("adds nothing no file could hold, and makes no step", async () => {
    const session = sessionWith();
    const { id: _id, type: _type, kept: _kept, ...draft } = CARD;

    expect(
      await addComponent(session, { ...draft, descriptor: { ...draft.descriptor, label: "" } }),
    ).toBe(undefined);
    expect(labels(session)).toEqual([]);
  });

  it("changes its source and descriptor together, dropping what every use can't hold any more", async () => {
    const session = placedSession();
    const before = site(session);

    const changed = await changeComponent(session, CARD_ID, {
      ...CARD,
      source: "export default function PriceList() { return null; }",
      descriptor: {
        ...CARD.descriptor,
        label: "Price list",
        // Size is gone, and Title is a switch now: neither value fits.
        fields: { title: { kind: "toggle", label: "Title" } },
        defaults: {},
      },
    });

    expect(changed).toBe(true);
    const after = site(session);
    expect(after.components[CARD_ID]?.descriptor.label).toBe("Price list");
    expect(after.components[CARD_ID]?.source).toContain("PriceList");
    expect(Object.keys(uses(after)).sort()).toEqual([...EVERY_USE].sort());
    for (const props of Object.values(uses(after))) expect(props).toEqual({ id: props.id });
    expect(labels(session)).toEqual(["Changed “Price list”"]);

    session.history.undo();
    expect(site(session)).toEqual(before);
  });

  it("keeps the values every use can still hold", async () => {
    const session = placedSession();
    const size = CARD.descriptor.fields.size;
    if (size?.kind !== "select") throw new Error("No Size");

    // Renamed, with one more size: Large is still one of them.
    await changeComponent(session, CARD_ID, {
      ...CARD,
      descriptor: {
        ...CARD.descriptor,
        label: "Price list",
        fields: {
          ...CARD.descriptor.fields,
          size: { ...size, options: [...size.options, { label: "Huge", value: "h" }] },
        },
      },
    });

    for (const props of Object.values(uses(site(session)))) {
      expect(props).toEqual({ id: props.id, title: "Cakes", size: "l" });
    }
  });

  it("drops a value whose field changes kind, even one the new kind would take (S23)", async () => {
    const session = placedSession();

    // Text that becomes rich text was never cleaned as rich text: it goes, and the default shows.
    await changeComponent(session, CARD_ID, {
      ...CARD,
      descriptor: {
        ...CARD.descriptor,
        fields: { ...CARD.descriptor.fields, title: { kind: "richtext", label: "Title" } },
        defaults: {},
      },
    });

    for (const props of Object.values(uses(site(session)))) {
      expect(props).toEqual({ id: props.id, size: "l" });
    }
  });

  it("drops a value under the name of a field that's new: the element's own, never cleaned (S23)", async () => {
    const session = placedSession();
    session.edit("props", "Hand-made", (doc) => {
      const node = doc.pages[doc.homePageId]?.doc.content.find(
        (each) => each.props.id === "page-card",
      );
      if (node !== undefined) node.props.body = HOSTILE;
    });

    await changeComponent(session, CARD_ID, {
      ...CARD,
      descriptor: {
        ...CARD.descriptor,
        fields: { ...CARD.descriptor.fields, body: { kind: "richtext", label: "Body" } },
      },
    });

    expect(uses(site(session))["page-card"]).toEqual({
      id: "page-card",
      title: "Cakes",
      size: "l",
    });
  });

  it("keeps a list's items when one of their fields goes, changes kind or is new", async () => {
    const session = listSession();
    const prices = (fields: Parameters<typeof pricesField>[0]) =>
      changeComponent(session, CARD_ID, {
        ...CARD,
        descriptor: { ...CARD.descriptor, fields: { prices: pricesField(fields) }, defaults: {} },
      });
    const shown = () => uses(site(session))["list-card"]?.prices;

    // Note goes: each item keeps its name, the one with no note too.
    await prices({ name: { kind: "text", label: "Name" } });
    expect(shown()).toEqual([
      { id: "p1", name: "Loaf" },
      { id: "p2", name: "Bun" },
    ]);

    // Note is new again: it takes nothing an item held under its name.
    session.history.undo();
    await prices({ name: { kind: "text", label: "Name" } });
    await prices({ name: { kind: "text", label: "Name" }, note: { kind: "text", label: "Note" } });
    expect(shown()).toEqual([
      { id: "p1", name: "Loaf" },
      { id: "p2", name: "Bun" },
    ]);

    // Name becomes a switch: it goes, though an item's other fields stay.
    session.history.undo();
    session.history.undo();
    await prices({
      name: { kind: "toggle", label: "Name" },
      note: { kind: "text", label: "Note" },
    });
    expect(shown()).toEqual([{ id: "p1", note: "Fresh" }, { id: "p2" }]);
  });

  it("refuses a draft or a change the site's file couldn't keep: a field named constructor or prototype", async () => {
    for (const name of ["constructor", "prototype"]) {
      const session = placedSession();
      const descriptor = JSON.parse(
        JSON.stringify({
          ...CARD.descriptor,
          fields: { ...CARD.descriptor.fields, [name]: { kind: "text", label: "Odd" } },
        }),
      ) as StoredComponent["descriptor"];

      expect(
        await addComponent(session, { source: CARD.source, descriptor, contract: 1 }),
      ).toBeUndefined();
      expect(
        await changeComponent(session, CARD_ID, {
          ...CARD,
          descriptor,
        }),
      ).toBe(false);
      expect(labels(session)).toEqual([]);
    }
  });

  it("takes only a change's source and descriptor, and makes no step for one that changes nothing", async () => {
    const session = placedSession();
    const other = testComponent("othercard0000000", { label: "Other", place: "section" });

    // A whole component of another id: its id, type and `kept` aren't taken.
    const whole = { ...other, kept: true };
    expect(await changeComponent(session, CARD_ID, whole)).toBe(true);
    expect(site(session).components[CARD_ID]).toMatchObject({
      id: CARD_ID,
      type: CARD.type,
      kept: false,
    });

    const steps = labels(session).length;
    expect(await changeComponent(session, CARD_ID, other)).toBe(true);
    expect(labels(session)).toHaveLength(steps);
  });

  it("sends the text being typed before each step, and edits straight after", async () => {
    const { session, order } = recorded(placedSession());
    const source = "export default () => null";

    await addComponent(session, { source: CARD.source, descriptor: CARD.descriptor, contract: 1 });
    await changeComponent(session, CARD_ID, {
      ...CARD,
      source,
      descriptor: CARD.descriptor,
    });
    await keepComponent(session, CARD_ID);
    await removeComponent(session, CARD_ID);

    expect(order).toEqual(["sent", "edit", "sent", "edit", "sent", "edit", "sent", "edit"]);
  });

  it("names each step with nothing in the name that turns or hides the words round it", async () => {
    const session = sessionWith();
    const descriptor = { ...CARD.descriptor, label: "Price\n\u202Ecard" };
    const id = await addComponent(session, { source: CARD.source, descriptor, contract: 1 });
    if (id === undefined) throw new Error("not added");
    await changeComponent(session, id, {
      ...CARD,
      source: "changed()",
      descriptor,
    });
    await keepComponent(session, id);
    await removeComponent(session, id);
    expect(labels(session)).toEqual([
      "Added “Price card”",
      "Changed “Price card”",
      "Kept “Price card”",
      "Deleted “Price card”",
    ]);
  });

  it("makes a step for a new contract number alone", async () => {
    const session = placedSession();
    const { source, descriptor, contract } = CARD;
    expect(
      await changeComponent(session, CARD_ID, { source, descriptor, contract: contract + 1 }),
    ).toBe(true);
    expect(site(session).components[CARD_ID]?.contract).toBe(contract + 1);
    expect(labels(session)).toHaveLength(1);
  });

  it("takes the new contract number, is kept when told, and is said as told", async () => {
    const session = placedSession();
    const announced = vi.fn();
    session.onEntryAdded((_entry, _kind, announcement) => announced(announcement));
    const { source, descriptor } = CARD;
    const newer = { source, descriptor, contract: CARD.contract + 1 };
    const options = { kept: true, label: "Replaced it", announce: true };
    expect(await changeComponent(session, CARD_ID, newer, options)).toBe(true);
    expect(site(session).components[CARD_ID]).toEqual({ ...CARD, ...newer, kept: true });
    expect(labels(session)).toEqual(["Replaced it"]);
    expect(announced).toHaveBeenCalledExactlyOnceWith(true);
    // Read just before the step, and none is made for a site it doesn't fit.
    const other = { ...newer, source: "other()" };
    expect(await changeComponent(session, CARD_ID, other, { fits: () => false })).toBe(false);
    expect(labels(session)).toHaveLength(1);
    // Left out, it stays kept.
    await changeComponent(session, CARD_ID, other);
    expect(site(session).components[CARD_ID]?.kept).toBe(true);
  });

  it("names the fields that would lose what they hold, in any use, and no empty one", () => {
    const text = (label: string) => ({ kind: "text" as const, label });
    const old = testComponent("fields0000000000", {
      label: "Fields",
      fields: {
        same: text("Same"),
        gone: text("Gone\n\u202Enote"),
        twin: text("Gone note"),
        empty: text("Empty"),
        never: text("Never set"),
        kind: text("Kind"),
        prices: pricesField({ name: text("Name"), note: text("Note") }),
        blank: { ...pricesField({ name: text("Name") }), label: "Blank" },
      },
      defaults: {},
    });
    const doc = testSite(
      [
        testNode(old.type, "one", { same: "a", gone: "b", twin: "c", empty: "", blank: [] }),
        testNode(old.type, "two", { kind: "d", prices: [{ id: "p", name: "e", note: "f" }] }),
      ],
      { components: { [old.id]: old } },
    );
    const descriptor = {
      ...old.descriptor,
      fields: {
        same: text("Same"),
        kind: { kind: "toggle" as const, label: "Kind" },
        prices: pricesField({ name: text("Name") }),
      },
    };
    expect(fieldsLosing(doc, old, descriptor)).toEqual(["Gone note", "Kind", "Prices"]);
    expect(fieldsLosing(doc, old, old.descriptor)).toEqual([]);
  });

  it("counts nothing empty in a list's items as lost", () => {
    const text = (label: string) => ({ kind: "text" as const, label });
    const prices = (fields: Parameters<typeof pricesField>[0]) => ({
      label: "Fields",
      fields: { prices: pricesField(fields) },
      defaults: {},
    });
    const old = testComponent(
      "fields0000000000",
      prices({ name: text("Name"), note: text("Note") }),
    );
    const losing = (note: string) => {
      const items = [{ id: "p", name: "Bread", note }];
      const doc = testSite([testNode(old.type, "one", { prices: items })], {
        components: { [old.id]: old },
      });
      const next = { ...old.descriptor, ...prices({ name: text("Name") }) };
      return fieldsLosing(doc, old, next);
    };
    expect(losing("")).toEqual([]);
    expect(losing("Baked today")).toEqual(["Prices"]);
  });

  it("counts an emptied rich text as nothing, in a use and in a list's items", () => {
    const team = teamComponent();
    const old = {
      ...team,
      descriptor: {
        ...team.descriptor,
        fields: { ...team.descriptor.fields, about: { kind: "richtext" as const, label: "About" } },
      },
    };
    const { members } = team.descriptor.fields;
    if (members?.kind !== "list") throw new Error("no list");
    const { bio: _gone, ...left } = members.fields;
    const next = {
      ...team.descriptor,
      fields: { members: { ...members, fields: left } },
    };
    const losing = (text: string) => {
      const props = { about: text, members: [{ id: "a", name: "Rosa", bio: text }] };
      const doc = testSite([testNode(old.type, "one", props)], { components: { [old.id]: old } });
      return fieldsLosing(doc, old, next);
    };
    expect(losing("<p></p>")).toEqual([]);
    expect(losing("<p>Bakes</p>")).toEqual([members.label, "About"]);
  });

  it("counts nothing an item holds under a name no field has as lost", () => {
    const session = listSession();
    const doc = structuredClone(site(session));
    eachElement(doc, (node) => {
      if (node.props.id === "list-card") node.props.prices = [{ id: "p1", name: "Loaf", old: "x" }];
    });
    const old = doc.components[CARD_ID];
    if (old === undefined) throw new Error("no card");
    const fields = { prices: pricesField({ name: { kind: "text", label: "Name" } }) };
    expect(fieldsLosing(doc, old, { ...old.descriptor, fields })).toEqual([]);
  });

  it("clears the example marks of what goes with it, and no other; Undo brings them back", async () => {
    const session = listSession();
    const marks = {
      title: true,
      [itemExampleKey("prices", "p1", "name")]: true,
      [itemExampleKey("prices", "p1", "note")]: true,
    } as const;
    session.edit("props", "Marked", (doc) => {
      const card = doc.components[CARD_ID];
      if (card !== undefined) card.descriptor.fields.title = { kind: "text", label: "Title" };
      eachElement(doc, (node) => {
        if (node.props.id !== "list-card") return;
        node.props.title = "Cakes";
        node.props.examples = marks;
      });
    });
    const marked = () => uses(site(session))["list-card"]?.examples;

    await changeComponent(session, CARD_ID, {
      ...CARD,
      descriptor: {
        ...CARD.descriptor,
        fields: { prices: pricesField({ name: { kind: "text", label: "Name" } }) },
        defaults: {},
      },
    });
    expect(marked()).toEqual({ [itemExampleKey("prices", "p1", "name")]: true });

    session.history.undo();
    expect(marked()).toEqual(marks);
  });

  it("holds in a step only the component it changes, never another's source", async () => {
    const session = placedSession();
    session.edit("insert", "Another", (doc) => {
      const other = testComponent("othercard0000000", { label: "Other" });
      doc.components[other.id] = {
        ...other,
        source: "export default function OtherCardSourceText() { return null; }",
      };
    });

    await changeComponent(session, CARD_ID, {
      ...CARD,
      source: "export default () => null",
      descriptor: CARD.descriptor,
    });
    await removeComponent(session, CARD_ID);

    const [, ...steps] = session.history.state.getState().entries;
    expect(steps).toHaveLength(2);
    const held = JSON.stringify(steps.map(({ forward, inverse }) => [forward, inverse]));
    expect(held).not.toContain("OtherCardSourceText");
  });

  it("keeps a per-device value's devices that still fit, and Desktop's when it's per device no more", async () => {
    const session = placedSession();
    const size = CARD.descriptor.fields.size;
    if (size?.kind !== "select") throw new Error("No Size");
    const withSize = (next: typeof size) =>
      changeComponent(session, CARD_ID, {
        ...CARD,
        descriptor: { ...CARD.descriptor, fields: { ...CARD.descriptor.fields, size: next } },
      });
    const small = { label: "Small", value: "s" };
    const large = { label: "Large", value: "l" };
    const huge = { label: "Huge", value: "h" };
    await withSize({ ...size, responsive: true, options: [small, large, huge] });
    session.edit("props", "Per device", (doc) => {
      const node = doc.pages[doc.homePageId]?.doc.content.find(
        (each) => each.props.id === "page-card",
      );
      if (node !== undefined) {
        node.props.size = { $responsive: { desktop: "l", tablet: "h", mobile: "s" } };
      }
    });
    const shown = () => uses(site(session))["page-card"]?.size;

    // Small goes: Mobile's part goes with it, Desktop's and Tablet's stay.
    await withSize({ ...size, responsive: true, options: [large, huge] });
    expect(shown()).toEqual({ $responsive: { desktop: "l", tablet: "h" } });

    // Per device no more: Desktop's, which the others fell back to, is the one value.
    await withSize({ ...size, options: [large, huge] });
    expect(shown()).toBe("l");
  });

  it("stores a per-device value with only Desktop's part left plain, as the Edit panel does", async () => {
    const session = placedSession();
    const size = CARD.descriptor.fields.size;
    if (size?.kind !== "select") throw new Error("No Size");
    const large = { label: "Large", value: "l" };
    const withSize = (options: typeof size.options) =>
      changeComponent(session, CARD_ID, {
        ...CARD,
        descriptor: {
          ...CARD.descriptor,
          fields: { ...CARD.descriptor.fields, size: { ...size, responsive: true, options } },
        },
      });
    await withSize([...size.options, { label: "Huge", value: "h" }]);
    session.edit("props", "Per device", (doc) => {
      const node = doc.pages[doc.homePageId]?.doc.content.find(
        (each) => each.props.id === "page-card",
      );
      if (node !== undefined) node.props.size = { $responsive: { desktop: "l", tablet: "h" } };
    });

    await withSize([large]);

    expect(uses(site(session))["page-card"]?.size).toBe("l");
  });

  it("drops a hand-made file's per-device value with no devices, in an element and in a list item", async () => {
    const session = placedSession();
    session.edit("props", "Hand-made", (doc) => {
      const node = doc.pages[doc.homePageId]?.doc.content.find(
        (each) => each.props.id === "page-card",
      );
      if (node !== undefined) node.props.size = { $responsive: null };
    });

    await changeComponent(session, CARD_ID, {
      ...CARD,
      descriptor: { ...CARD.descriptor, label: "Price list" },
    });
    expect(uses(site(session))["page-card"]).toEqual({ id: "page-card", title: "Cakes" });

    const list = listSession();
    list.edit("props", "Hand-made", (doc) => {
      const node = doc.pages[doc.homePageId]?.doc.content.find(
        (each) => each.props.id === "list-card",
      );
      if (node !== undefined) node.props.prices = [{ id: "p1", name: { $responsive: null } }];
    });
    const descriptor = list.history.document.getState().components[CARD_ID]?.descriptor;
    if (descriptor === undefined) throw new Error("No Price card");
    expect(
      await changeComponent(list, CARD_ID, {
        ...CARD,
        descriptor: { ...descriptor, label: "Price list" },
      }),
    ).toBe(true);
    expect(uses(list.history.document.getState())["list-card"]?.prices).toEqual([{ id: "p1" }]);
  });

  it("keeps its place: a change of place is refused, and makes no step", async () => {
    const session = placedSession();

    expect(
      await changeComponent(session, CARD_ID, {
        ...CARD,
        descriptor: { ...CARD.descriptor, place: "element" },
      }),
    ).toBe(false);
    expect(labels(session)).toEqual([]);
  });

  it("changes nothing for a change no file could hold, or a component the site lacks", async () => {
    const session = placedSession();

    expect(
      await changeComponent(session, CARD_ID, {
        ...CARD,
        descriptor: { ...CARD.descriptor, label: "" },
      }),
    ).toBe(false);
    expect(await changeComponent(session, "nosuchcomponent0" as ComponentId, CARD)).toBe(false);
    expect(await keepComponent(session, "nosuchcomponent0" as ComponentId)).toBe(false);
    expect(await removeComponent(session, "constructor" as ComponentId)).toBe(false);
    expect(labels(session)).toEqual([]);
  });

  it("marks one kept in one step, and makes none when it's kept already", async () => {
    const session = placedSession();

    expect(await keepComponent(session, CARD_ID)).toBe(true);
    expect(site(session).components[CARD_ID]?.kept).toBe(true);
    expect(await keepComponent(session, CARD_ID)).toBe(true);
    expect(labels(session)).toEqual(["Kept “Price card”"]);
  });

  it("removes one with every use of it, everywhere, clearing the selection; Undo brings all back", async () => {
    const session = placedSession();
    const before = site(session);

    expect(await removeComponent(session, CARD_ID)).toBe(true);

    const after = site(session);
    expect(after.components).toEqual({});
    expect(uses(after)).toEqual({});
    // Its shared section goes, and so does the copy of it on the home page.
    expect(after.sharedSections).toEqual({});
    expect(JSON.stringify(after.pages)).not.toContain(SHARED_COPY_TYPE);
    expect(session.ui.getState().nodeId).toBeNull();
    expect(labels(session)).toEqual(["Deleted “Price card” and its 4 uses"]);

    session.history.undo();
    expect(site(session)).toEqual(before);
    expect(Object.keys(uses(site(session))).sort()).toEqual([...EVERY_USE].sort());
  });

  it("clears a selected copy of a shared section that goes with it", async () => {
    const session = placedSession();
    session.select("copy");

    await removeComponent(session, CARD_ID);

    expect(session.ui.getState().nodeId).toBeNull();
    session.history.undo();
    expect(session.ui.getState().nodeId).toBe("copy");
  });

  it("clears an element selected in a copy, and those in a multi-selection, that go with it", async () => {
    const session = placedSession();
    const site0 = site(session);
    const home = site0.pages[site0.homePageId]?.doc.content ?? [];
    const kept = home.find((node) => node.type !== CARD.type && node.type !== SHARED_COPY_TYPE);
    if (kept === undefined) throw new Error("No other section");
    // The shared section's own element, as the canvas selects it in the copy: `copy~shared-card`.
    session.select(copiedNodeId("copy", "shared-card"));

    await removeComponent(session, CARD_ID);
    expect(session.ui.getState().nodeId).toBeNull();

    // A multi-selection keeps what stays and loses what went, whichever is the one shown.
    for (const ids of [
      [kept.props.id, "page-card"],
      ["page-card", kept.props.id],
    ]) {
      const again = placedSession();
      again.selectElements(ids);
      await removeComponent(again, CARD_ID);
      expect(again.ui.getState()).toMatchObject({ nodeId: kept.props.id, others: [] });
    }
  });

  it("follows a version restored without it: the list loses it, keeping the selection; Undo gives it back", async () => {
    const session = placedSession();
    expect(session.library.components[CARD.type]?.label).toBe("Price card");
    // A version whose page still has the Price card, but whose file has no components part.
    const version = { ...site(session), components: {} };

    session.edit("root", "Restored a version", (doc) => restoreSite(doc, version));

    expect(Object.hasOwn(session.library.components, CARD.type)).toBe(false);
    expect(session.ui.getState().nodeId).toBe("page-card");
    session.history.undo();
    expect(session.library.components[CARD.type]?.label).toBe("Price card");
  });
});

describe("componentReach (C7, #2165)", () => {
  it("counts uses wherever they're kept, and the pages that show one", () => {
    const doc = site(placedSession());
    // The Footer's is on every page.
    expect(componentReach(doc, CARD)).toEqual({ uses: 4, pages: Object.keys(doc.pages).length });
    const alone: SiteDoc = {
      ...starterSite(),
      components: { [CARD_ID]: CARD },
      sharedSections: { [HOURS]: { id: HOURS, name: "Hours", section: use("shared-card") } },
    };
    // In a shared section no page has a copy of.
    expect(componentReach(alone, CARD)).toEqual({ uses: 1, pages: 0 });
    expect(componentReach(starterSite(), CARD)).toEqual({ uses: 0, pages: 0 });
  });
});
