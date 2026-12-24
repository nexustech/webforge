import {
  type CollectionId,
  type ComponentId,
  copiedNodeId,
  eachElement,
  type NodeDoc,
  restoreSite,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
  storedComponentType,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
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
      source: CARD.source,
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
      source: CARD.source,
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

  it("keeps its place: a change of place is refused, and makes no step", async () => {
    const session = placedSession();

    expect(
      await changeComponent(session, CARD_ID, {
        source: CARD.source,
        descriptor: { ...CARD.descriptor, place: "element" },
      }),
    ).toBe(false);
    expect(labels(session)).toEqual([]);
  });

  it("changes nothing for a change no file could hold, or a component the site lacks", async () => {
    const session = placedSession();

    expect(
      await changeComponent(session, CARD_ID, {
        source: CARD.source,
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
    expect(labels(session)).toEqual(["Deleted “Price card”"]);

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

    // A multi-selection keeps what stays and loses what went.
    const again = placedSession();
    again.selectElements([kept.props.id, "page-card"]);
    await removeComponent(again, CARD_ID);
    expect(again.ui.getState()).toMatchObject({ nodeId: kept.props.id, others: [] });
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
