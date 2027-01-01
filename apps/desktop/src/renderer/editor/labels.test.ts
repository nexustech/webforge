import type { EngineEdit, EngineEditKind } from "@webforge/engine";
import {
  type NodeDoc,
  type PageDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SharedSectionsDoc,
} from "@webforge/model";
import { siteLibrary, starterPage } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import {
  elementKind,
  elementName,
  givenElementName,
  labelFor,
  quotedElementName,
} from "./labels.js";

const edit = (kind: EngineEdit["kind"], extra: Partial<EngineEdit> = {}): EngineEdit => ({
  kind,
  nodeId: "x",
  componentType: "Heading",
  field: null,
  page: starterPage(),
  selection: null,
  ...extra,
});

/** A page whose heading the user named "Opening times" in Layers. */
const named: PageDoc = {
  root: { props: {} },
  content: [
    {
      type: "Section",
      props: {
        id: "s",
        content: [
          { type: "Heading", props: { id: "h", text: "Hours", layerName: " Opening times " } },
        ],
      },
    },
  ],
};

describe("labelFor", () => {
  it.each([
    ["insert", {}, "Added Heading"],
    ["move", {}, "Moved Heading"],
    ["remove", {}, "Deleted Heading"],
    ["duplicate", {}, "Duplicated Heading"],
    ["text", { field: "text" }, "Edited Heading text"],
    ["props", { field: "size" }, "Changed Heading size"],
    ["props", { field: "unknown" }, "Edited page"],
    ["props", { field: null }, "Edited page"],
    ["root", { componentType: null }, "Changed page settings"],
    ["page", { componentType: null }, "Edited page"],
    // A component the list lacks, in words, never its type (#2158).
    ["insert", { componentType: "LeakedTypeName" }, "Added item that can’t be shown"],
    ["remove", { componentType: "LeakedTypeName" }, "Deleted item that can’t be shown"],
    ["insert", { componentType: null }, "Added "],
  ] as const)("labels a %s edit %o as %s", (kind, extra, expected) => {
    expect(labelFor(edit(kind, extra), siteLibrary)).toBe(expected);
  });

  it("names the text field for elements with several texts, like a Hero", () => {
    const hero = (field: string) =>
      labelFor(edit("text", { componentType: "Hero", field }), siteLibrary);

    expect(hero("buttonLabel")).toBe("Edited Hero button text");
    expect(hero("title")).toBe("Edited Hero title");
    // One text only: no field name, as on the canvas.
    expect(labelFor(edit("text", { field: "text" }), siteLibrary)).toBe("Edited Heading text");
    // A field named like its element isn't repeated: not "Edited Question question".
    expect(
      labelFor(edit("text", { componentType: "FaqItem", field: "question" }), siteLibrary),
    ).toBe("Edited Question text");
  });

  it("names the playful look's settings, each by its own words (#1574)", () => {
    const changed = (componentType: string, field: string) =>
      labelFor(edit("props", { componentType, field }), siteLibrary);

    expect(changed("Features", "cardColors")).toBe("Changed Features card colours");
    expect(changed("List", "style")).toBe("Changed List style");
    expect(changed("List", "tagColors")).toBe("Changed List tag colours");
    expect(changed("Image", "lookTilt")).toBe("Changed Image tilt");
  });

  it("names the part of an image a change set, never “Image image” (#1370)", () => {
    const image = (componentType: string, from: unknown, to: unknown) =>
      labelFor(
        edit("props", { componentType, field: "image" }),
        siteLibrary,
        undefined,
        {},
        {
          from,
          to,
        },
      );
    const shop = { mediaId: "shop" };

    expect(image("Image", shop, { ...shop, alt: "Our shop" })).toBe("Changed Image alt text");
    expect(image("Image", shop, { mediaId: "door" })).toBe("Changed Image picture");
    expect(image("Image", undefined, shop)).toBe("Changed Image picture");
    expect(image("Hero", { ...shop, alt: "Old" }, shop)).toBe("Changed Hero alt text");
    expect(image("Hero", shop, { mediaId: "door" })).toBe("Changed Hero image");
  });

  it("says when an edit is to the shared Header or Footer (F-ED-7)", () => {
    const footer = { type: "Footer", props: { id: "f", text: "Bye", layerName: "Small print" } };
    const shared = (extra: Partial<EngineEdit>) =>
      labelFor(
        edit("text", {
          componentType: "Footer",
          nodeId: "f",
          field: "text",
          shared: true,
          layout: { header: [], footer: [footer] },
          ...extra,
        }),
        siteLibrary,
      );

    // Its name in Layers is found in the layout, not the page.
    expect(shared({})).toBe("Edited shared “Small print” text");
    expect(
      shared({ layout: { header: [], footer: [{ ...footer, props: { id: "f", text: "Bye" } }] } }),
    ).toBe("Edited shared Footer text");
  });

  it("names an element by the name it has in Layers", () => {
    expect(labelFor(edit("text", { nodeId: "h", field: "text", page: named }), siteLibrary)).toBe(
      "Edited “Opening times” text",
    );
    expect(labelFor(edit("props", { nodeId: "h", field: "size", page: named }), siteLibrary)).toBe(
      "Changed “Opening times” size",
    );
  });

  it("finds a deleted element's name in the page as it was", () => {
    const after = { ...named, content: [] };

    expect(labelFor(edit("remove", { nodeId: "h", page: after }), siteLibrary, named)).toBe(
      "Deleted “Opening times”",
    );
  });

  it("ignores a blank Layers name", () => {
    const blank: PageDoc = {
      root: { props: {} },
      content: [{ type: "Heading", props: { id: "h", text: "x", layerName: "  " } }],
    };

    expect(labelFor(edit("move", { nodeId: "h", page: blank }), siteLibrary)).toBe("Moved Heading");
  });

  it("gives every kind of edit its own label (D2)", () => {
    const kinds: Record<EngineEditKind, true> = {
      insert: true,
      move: true,
      remove: true,
      duplicate: true,
      text: true,
      props: true,
      root: true,
      page: true,
    };
    const labels = Object.keys(kinds).map((kind) =>
      labelFor(edit(kind as EngineEditKind, { field: "size" }), siteLibrary),
    );

    for (const label of labels) expect(label).not.toBe("");
    // Only the safety net for unexplained changes uses the generic label.
    expect(labels.filter((label) => label === "Edited page")).toEqual(["Edited page"]);
  });
});

describe("element names (R10: one definition for every list, label and message)", () => {
  const hours = "hours" as SharedSectionId;
  const shared: SharedSectionsDoc = {
    [hours]: {
      id: hours,
      name: "Opening hours",
      section: { type: "Section", props: { id: "s", content: [] } },
    },
  };
  const heading: NodeDoc = { type: "Heading", props: { id: "h", text: "Hi" } };
  const named: NodeDoc = { type: "Heading", props: { id: "h", text: "Hi", layerName: " Hours " } };
  const copy: NodeDoc = {
    type: SHARED_COPY_TYPE,
    props: { id: "c", sharedSectionId: hours },
  };

  it("names an element by the name given in Layers, trimmed, else by what it is", () => {
    expect(elementName(named, siteLibrary)).toBe("Hours");
    expect(quotedElementName(named, siteLibrary)).toBe("“Hours”");
    expect(elementName(heading, siteLibrary)).toBe("Heading");
    expect(quotedElementName(heading, siteLibrary)).toBe("Heading");
    expect(givenElementName({ ...heading, props: { ...heading.props, layerName: "  " } })).toBe(
      undefined,
    );
  });

  it("labels a canvas edit to an unnamed linked copy by its shared section's name (#333 review)", () => {
    const page: PageDoc = { root: { props: {} }, content: [copy] };
    const moved = edit("move", { nodeId: "c", componentType: "Section", page });
    expect(labelFor(moved, siteLibrary, undefined, shared)).toBe("Moved “Opening hours”");
    // Without the site's shared sections, all there is to go on is what it is.
    expect(labelFor(moved, siteLibrary)).toBe("Moved Section");
  });

  it("names a linked copy by its own name, else its shared section's, as a Section (F-ED-23)", () => {
    expect(elementKind(copy, siteLibrary, shared)).toBe("Section");
    expect(quotedElementName(copy, siteLibrary, shared)).toBe("“Opening hours”");
    const renamed = { ...copy, props: { ...copy.props, layerName: "Hours on Sunday" } };
    expect(elementName(renamed, siteLibrary, shared)).toBe("Hours on Sunday");
  });
});
