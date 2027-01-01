import { describe, expect, it } from "vitest";
import { z } from "zod";
import v26Site from "../test/fixtures/v26/site.json" with { type: "json" };
import {
  COMPONENT_SOURCE_MAX,
  componentsDocSchema,
  gonePictures,
  isStoredComponentType,
  isUnkeptDraft,
  storableComponent,
  storedComponentSchema,
  storedComponentType,
  withoutGonePictures,
} from "./components.js";
import { RESERVED_NODE_PROPS } from "./documents.js";
import type { ComponentId } from "./ids.js";
import { SITE_FORMAT_VERSION, siteDocSchema } from "./site-doc.js";
import { testSite } from "./testing.js";

const stored = Object.values(v26Site.components)[0];
if (stored === undefined) throw new Error("The format 26 fixture has a component");

/** The fixture's component with `changes` over it, its descriptor's over its own. */
const withChanges = (
  changes: Record<string, unknown>,
  descriptor: Record<string, unknown> = {},
) => ({
  ...stored,
  ...changes,
  descriptor: { ...stored.descriptor, ...descriptor },
});

/** The messages `component` is refused with, none for one that passes. */
const refusals = (component: unknown): string[] => {
  const parsed = storedComponentSchema.safeParse(component);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};

describe("a site's own component, as its file keeps it (C1, ADR 0028 point 6)", () => {
  it("reads the format 26 fixture's component as it is", () => {
    expect(storedComponentSchema.parse(stored)).toEqual(stored);
    expect(componentsDocSchema.parse(v26Site.components)).toEqual(v26Site.components);
  });

  it("is placed by a type of its own, `custom:<id>`, apart from Webforge's types", () => {
    const id = "pricecard0000000" as ComponentId;

    expect(storedComponentType(id)).toBe("custom:pricecard0000000");
    expect(isStoredComponentType(storedComponentType(id))).toBe(true);
    expect(
      ["Heading", "Hero", "SharedSection", "custom", "Custom:x"].map(isStoredComponentType),
    ).toEqual([false, false, false, false, false]);
  });

  it("refuses a type that isn't made of its id: another component's, or a built-in one", () => {
    for (const type of ["custom:someoneelse00000", "Heading", "pricecard0000000"]) {
      expect(refusals(withChanges({ type })), type).toEqual([
        "A component's type is made of its id",
      ]);
    }
  });

  it("refuses an id that isn't one", () => {
    expect(refusals(withChanges({ id: "__proto__", type: "custom:__proto__" }))).not.toEqual([]);
  });

  it("bounds its source, as the file is outside input", () => {
    expect(refusals(withChanges({ source: "x".repeat(COMPONENT_SOURCE_MAX) }))).toEqual([]);
    expect(refusals(withChanges({ source: "x".repeat(COMPONENT_SOURCE_MAX + 1) }))).not.toEqual([]);
  });

  it("names the contract version it was written for, from 1", () => {
    expect(refusals(withChanges({ contract: 2 }))).toEqual([]);
    for (const contract of [0, 1.5, "1"]) {
      expect(refusals(withChanges({ contract })), String(contract)).not.toEqual([]);
    }
  });

  it("is a section or an element, with a name of some text", () => {
    expect(refusals(withChanges({}, { place: "element" }))).toEqual([]);
    for (const place of ["layout", "child", "page"]) {
      expect(refusals(withChanges({}, { place })), place).not.toEqual([]);
    }
    for (const label of ["", "   ", "x".repeat(101)]) {
      expect(refusals(withChanges({}, { label })), JSON.stringify(label)).not.toEqual([]);
    }
    expect(refusals(withChanges({}, { category: " " }))).toEqual(["A name has some text"]);
  });

  it("keeps a name as written, spaces and all", () => {
    const parsed = storedComponentSchema.parse(withChanges({}, { label: " Price card " }));

    expect(parsed.descriptor.label).toBe(" Price card ");
  });

  it("describes each field as the catalogue does, refusing a field of no kind it knows", () => {
    const select = {
      kind: "select",
      label: "Size",
      options: [{ label: "Small", value: "s" }],
    };

    expect(refusals(withChanges({}, { fields: { size: select }, defaults: {} }))).toEqual([]);
    expect(
      refusals(withChanges({}, { fields: { size: { kind: "select", label: "Size" } } })),
    ).not.toEqual([]);
    expect(
      refusals(withChanges({}, { fields: { size: { kind: "video", label: "Size" } } })),
    ).not.toEqual([]);
  });

  it("leaves out slots, code, a box's spacing and pages: no drops inside, no code an AI sets (S19)", () => {
    const kinds = {
      slot: { kind: "slot", label: "Content" },
      code: { kind: "code", label: "Code" },
      box: { kind: "box", label: "Padding", property: "padding" },
      pages: { kind: "pages", label: "Pages", from: "all" },
    };
    for (const [name, field] of Object.entries(kinds)) {
      expect(refusals(withChanges({}, { fields: { [name]: field }, defaults: {} })), name).toEqual([
        "A component's own field can't be of this kind",
      ]);
    }
  });

  it("refuses a field named as Webforge names every element's own props, or not as a field is", () => {
    // Each has a field's form: only being Webforge's refuses it.
    expect([...RESERVED_NODE_PROPS]).toEqual(expect.arrayContaining(["editorHidden", "bindings"]));
    for (const name of RESERVED_NODE_PROPS) {
      const fields = { [name]: { kind: "text", label: "Text" } };
      expect(refusals(withChanges({}, { fields, defaults: {} })), name).not.toEqual([]);
    }
    const own = { titleText: { kind: "text", label: "Text" } };
    expect(refusals(withChanges({}, { fields: own, defaults: {} }))).toEqual([]);
    for (const name of ["Title", "my-title", "1st"]) {
      const fields = { [name]: { kind: "text", label: "Text" } };
      expect(refusals(withChanges({}, { fields, defaults: {} })), name).not.toEqual([]);
    }
  });

  it("refuses a field named as Webforge names every section's or element's, or as React and Puck read", () => {
    const names = [
      ...["contentWidth", "colors", "padding", "margin", "entrance", "entranceDelay"],
      ...["backgroundImage", "overlay", "overlayColor", "variant"],
      ...["lookColor", "lookPadding", "lookFuture", "look2"],
      ...["key", "ref", "children", "puck", "editMode"],
    ];
    for (const name of names) {
      const fields = { [name]: { kind: "text", label: "Text" } };
      // Each has a field's form, so its being Webforge's refuses it, as a record's key.
      expect(refusals(withChanges({}, { fields, defaults: {} })), name).toEqual([
        "Invalid key in record",
      ]);
    }
    // Only the Appearance group's form: `look` and a capital.
    for (const name of ["lookbook", "look", "outlook"]) {
      const fields = { [name]: { kind: "text", label: "Text" } };
      expect(refusals(withChanges({}, { fields, defaults: {} })), name).toEqual([]);
    }
  });

  it("names a list's item fields as fields are named, never `id`, `type` or `props`", () => {
    const listOf = (name: string) => ({
      items: {
        kind: "list",
        label: "Items",
        itemLabel: "Item",
        fields: { [name]: { kind: "text", label: "Text" } },
        defaults: {},
      },
    });
    expect(refusals(withChanges({}, { fields: listOf("caption"), defaults: {} }))).toEqual([]);
    for (const name of ["id", "type", "props", "Caption", "my-caption", ""]) {
      expect(refusals(withChanges({}, { fields: listOf(name), defaults: {} })), name).not.toEqual(
        [],
      );
    }
  });

  it("gives a field of choices some, each once, and a default that is one of them", () => {
    const options = [
      { label: "Small", value: "sm" },
      { label: "Large", value: "lg" },
    ];
    const size = (choices: unknown, kind = "select", key = "options", responsive = false) => ({
      size: { kind, label: "Size", [key]: choices, ...(responsive ? { responsive } : {}) },
    });
    expect(refusals(withChanges({}, { fields: size(options), defaults: { size: "lg" } }))).toEqual(
      [],
    );
    // One for each device, each a choice, on a field set per device (F-ED-4), as Columns' are.
    const perDevice = { $responsive: { desktop: "lg", tablet: "sm", mobile: "sm" } };
    const responsiveSize = (default_: unknown) =>
      refusals(
        withChanges(
          {},
          { fields: size(options, "select", "options", true), defaults: { size: default_ } },
        ),
      );
    expect(responsiveSize(perDevice)).toEqual([]);
    expect(responsiveSize({ $responsive: { desktop: "sm" } })).toEqual([]);
    expect(responsiveSize("sm")).toEqual([]);
    for (const value of [
      {},
      { $responsive: {} },
      { $responsive: { desktop: "md" } },
      { $responsive: { desktop: "sm", watch: "sm" } },
      { $responsive: { tablet: "sm" } },
      { base: "sm", md: "lg" },
      { banana: "sm" },
    ]) {
      expect(responsiveSize(value), JSON.stringify(value)).toEqual([
        "A default is one of its field's choices",
      ]);
    }
    // Set per device only where its field is.
    expect(
      refusals(withChanges({}, { fields: size(options), defaults: { size: perDevice } })),
    ).toEqual(["A default is one of its field's choices"]);
    for (const [kind, key] of [
      ["select", "options"],
      ["color", "options"],
      ["spacing", "options"],
      ["slider", "steps"],
    ] as const) {
      for (const choices of [[], [...options, { label: "Small again", value: "sm" }]]) {
        expect(
          refusals(withChanges({}, { fields: size(choices, kind, key), defaults: {} })),
          `${kind} ${choices.length}`,
        ).toEqual(["A field of choices has some, each once"]);
      }
      for (const value of ["md", 3, { $responsive: { desktop: "sm" } }, {}, ["sm"]]) {
        expect(
          refusals(
            withChanges({}, { fields: size(options, kind, key), defaults: { size: value } }),
          ),
          `${kind} ${JSON.stringify(value)}`,
        ).toEqual(["A default is one of its field's choices"]);
      }
    }
  });

  it("checks a list's item choices, with the defaults a new item takes", () => {
    const list = (defaults: Record<string, unknown>, options = [{ label: "A", value: "a" }]) => ({
      items: {
        kind: "list",
        label: "Items",
        itemLabel: "Item",
        fields: { size: { kind: "select", label: "Size", options } },
        defaults,
      },
    });
    expect(refusals(withChanges({}, { fields: list({ size: "a" }), defaults: {} }))).toEqual([]);
    expect(refusals(withChanges({}, { fields: list({ size: "b" }), defaults: {} }))).toEqual([
      "A default is one of its field's choices",
    ]);
    expect(refusals(withChanges({}, { fields: list({}, []), defaults: {} }))).toEqual([
      "A field of choices has some, each once",
    ]);
    // An item's field is never set per device, whatever it says (as a value it holds is read).
    const perItem = {
      items: {
        ...list({ size: { $responsive: { desktop: "a" } } }).items,
        fields: {
          size: {
            kind: "select",
            label: "Size",
            options: [{ label: "A", value: "a" }],
            responsive: true,
          },
        },
      },
    };
    expect(refusals(withChanges({}, { fields: perItem, defaults: {} }))).toEqual([
      "A default is one of its field's choices",
    ]);
  });

  it("gives a list defaults only for its items' fields, which Add item copies into each", () => {
    const list = (defaults: Record<string, unknown>) => ({
      rows: {
        kind: "list",
        label: "Rows",
        itemLabel: "Row",
        fields: { caption: { kind: "text", label: "Caption" } },
        defaults,
      },
    });
    expect(refusals(withChanges({}, { fields: list({ caption: "x" }), defaults: {} }))).toEqual([]);
    for (const name of ["props", "type", "colour"]) {
      expect(
        refusals(withChanges({}, { fields: list({ [name]: "x" }), defaults: {} })),
        name,
      ).toEqual(["A list's default is for one of its items' fields"]);
    }
  });

  it("has defaults only for its fields", () => {
    expect(refusals(withChanges({}, { defaults: { colour: "red" } }))).toEqual([
      "A default is for one of its fields",
    ]);
  });

  it("bounds its fields, in number and in length", () => {
    const many = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`field${index}`, { kind: "toggle", label: "On" }]),
    );
    expect(refusals(withChanges({}, { fields: many, defaults: {} }))).toEqual([
      "A component has at most 100 fields",
    ]);
    const long = { kind: "text", label: "x".repeat(100_000) };
    expect(refusals(withChanges({}, { fields: { title: long }, defaults: {} }))).toEqual([
      "The component's fields are too long",
    ]);
  });

  it("refuses a default with no JSON, as one over IPC can be, rather than throwing", () => {
    // A structured clone keeps both: an object that holds itself, and a BigInt.
    const itself: Record<string, unknown> = {};
    itself.again = itself;
    for (const title of [itself, 10n]) {
      expect(refusals(withChanges({}, { defaults: { title } }))).toEqual([
        "A default can't be stored",
      ]);
    }
  });

  it("is kept in a site under its own id, which a site with another's refuses", () => {
    const components = componentsDocSchema.parse({ pricecard0000000: stored });
    expect(siteDocSchema.safeParse(testSite([], { components })).success).toBe(true);

    // The record's schema reads each component alone; the site checks its key.
    const elsewhere = componentsDocSchema.parse({ someoneelse00000: stored });
    const misplaced = siteDocSchema.safeParse(testSite([], { components: elsewhere }));
    expect(misplaced.success).toBe(false);
    expect(misplaced.error?.issues.map((issue) => issue.path)).toEqual([
      ["components", "someoneelse00000", "id"],
    ]);
  });

  it("is none in a new site", () => {
    expect(testSite().components).toEqual({});
  });
});

/**
 * The shape of the components part at each site format since it began (26): a hash of its JSON
 * Schema. Site files hold it, and an older build refuses a newer format (ADR 0012), so its shape
 * changes only with a new SITE_FORMAT_VERSION, which adds its entry here. Never change an entry
 * that a build has shipped with: only a zod upgrade that writes the same shape differently may,
 * once the shape is checked to be the same.
 *
 * A JSON Schema leaves out custom checks (zod's `refine`), so this misses a tighter rule on a name,
 * a choice or a default. That can make a file an older build accepted invalid just as surely, and
 * needs the same care: a new format with a migration that mends such files, or no change.
 */
const SHAPES: Readonly<Record<number, string>> = {
  26: "452cb9826104d0d8",
  27: "452cb9826104d0d8",
  // Two layouts of Testimonials (#1597, #1601): the components part is as it was.
  28: "452cb9826104d0d8",
  // A list's items may have pictures, links and rich text (#2942).
  29: "62d0947f25d8a0ad",
  // A new app or product is a kind of business (#1634): the components part is as it was.
  30: "62d0947f25d8a0ad",
  // A Gallery's Row (#1667): the components part is as it was.
  31: "62d0947f25d8a0ad",
  // A Logos section's Strip (#2093): the components part is as it was.
  32: "62d0947f25d8a0ad",
};

/** A short hash of `text` (FNV-1a, 32 bits, twice over): enough to tell two shapes apart. */
const hashOf = (text: string): string =>
  [0x811c9dc5, 0x01000193]
    .map((seed) => {
      let hash = seed;
      for (let index = 0; index < text.length; index++) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
      }
      return hash.toString(16).padStart(8, "0");
    })
    .join("");

describe("the components part's shape", () => {
  it("changes only with the site format (ADR 0012)", () => {
    const shape = hashOf(JSON.stringify(z.toJSONSchema(componentsDocSchema)));
    expect(
      shape,
      `The components part's shape (fieldDataSchema's included) changed: that's a new SITE_FORMAT_VERSION, with its migration, and an entry for it in SHAPES. It was ${SHAPES[SITE_FORMAT_VERSION] ?? "none"}.`,
    ).toBe(SHAPES[SITE_FORMAT_VERSION]);
  });
});

const TEAM = {
  photo: { kind: "media" },
  members: {
    kind: "list",
    fields: { name: { kind: "text" }, photo: { kind: "media" }, badge: { kind: "media" } },
  },
} as const;

describe("pictures gone from Media (C5, #2163, #2942)", () => {
  const hasPicture = (id: string) => id === "here";
  const here = { mediaId: "here" };
  const gone = { mediaId: "gone" };

  it("finds those of the element and of its lists' items, one picture for each", () => {
    const members = [
      { id: "a", photo: here, badge: gone },
      { id: "b", photo: gone },
      { id: "b", photo: { mediaId: "lost" } },
      { id: "c", name: gone },
    ];
    expect(gonePictures(TEAM, { photo: gone, members }, hasPicture)).toEqual([
      { field: "photo", mediaId: "gone" },
      { field: "members", mediaId: "gone" },
      { field: "members", mediaId: "gone" },
      { field: "members", mediaId: "lost" },
    ]);
  });

  it("takes out only the pictures, and keeps the items", () => {
    const kept = { id: "a", name: "Rosa", photo: here };
    const members = [kept, { id: "b", name: "Tom", photo: gone, badge: here }];
    const without = withoutGonePictures(TEAM, { photo: here, members }, hasPicture);
    expect(without).toEqual({
      photo: here,
      members: [kept, { id: "b", name: "Tom", photo: undefined, badge: here }],
    });
    expect(without.members[0]).toBe(kept);
    expect(members[1]?.photo).toBe(gone);
  });

  it("gives back the same values when none is gone", () => {
    const props = { photo: here, members: [{ id: "a", photo: here }, null] };
    expect(withoutGonePictures(TEAM, props, hasPicture)).toBe(props);
  });
});

describe("a list's items' kinds of field (#2942)", () => {
  const listOf = (field: Record<string, unknown>) => ({
    rows: { kind: "list", label: "Rows", itemLabel: "Row", fields: { one: field }, defaults: {} },
  });

  it("are a picture, a link and rich text too, with none of the options they have elsewhere", () => {
    for (const kind of ["media", "link", "richtext"]) {
      const field = { kind, label: "One" };
      expect(refusals(withChanges({}, { fields: listOf(field), defaults: {} })), kind).toEqual([]);
      for (const option of [{ itemBindable: true }, { inline: true }, { button: "title" }]) {
        const odd = { ...field, ...option };
        expect(
          refusals(withChanges({}, { fields: listOf(odd), defaults: {} })),
          `${kind} ${JSON.stringify(option)}`,
        ).toHaveLength(1);
      }
    }
  });

  it("are still no list, slot, code or icon", () => {
    for (const kind of ["list", "slot", "code", "icon", "box", "pages"]) {
      const fields = listOf({ kind, label: "One" });
      expect(refusals(withChanges({}, { fields, defaults: {} })), kind).not.toEqual([]);
    }
  });
});

describe("storableComponent (C1)", () => {
  it("takes what the site's file can keep, and refuses what the site's own check would", () => {
    expect(storableComponent(stored)).toEqual(storedComponentSchema.parse(stored));
    const withField = (name: string) =>
      JSON.parse(
        JSON.stringify({
          ...stored,
          descriptor: {
            ...stored.descriptor,
            fields: { ...stored.descriptor.fields, [name]: { kind: "text", label: "Odd" } },
          },
        }),
      );
    // The component's own schema takes these names; the site refuses them at any depth.
    for (const name of ["constructor", "prototype"]) {
      expect(storedComponentSchema.safeParse(withField(name)).success).toBe(true);
      expect(storableComponent(withField(name))).toBeUndefined();
    }
    // Nesting the site can't hold, at the component's place in it (R14).
    // A component sits two deep in the site (`site.components[id]`): 196 arrays in a field's
    // default are as deep as a site may go there, 197 one too many.
    const nested = (levels: number) => {
      let deep: unknown = "end";
      for (let level = 0; level < levels; level += 1) deep = [deep];
      return {
        ...withField("deep"),
        descriptor: { ...withField("deep").descriptor, defaults: { deep } },
      };
    };
    expect(storableComponent(nested(196))).toBeDefined();
    expect(storedComponentSchema.safeParse(nested(197)).success).toBe(true);
    expect(storableComponent(nested(197))).toBeUndefined();
  });
});

describe("isUnkeptDraft (C12's label)", () => {
  it("says a component the person hasn't kept is a draft, from its file's word alone", () => {
    expect(isUnkeptDraft({ kept: false })).toBe(true);
    expect(isUnkeptDraft({ kept: true })).toBe(false);
  });
});
