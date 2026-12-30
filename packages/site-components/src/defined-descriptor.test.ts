import { componentDescriptorSchema, LOOK_FIELDS, UNSAFE_KEYS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { DEFINED_FIELD_OPTIONS, definedDescriptorSchema } from "./defined-descriptor.js";
import { MAX_TEXT_LENGTH, TOKEN_KINDS } from "./field-values.js";
import { CARD_HOVER_FIELDS, HOVER_FIELDS, PICTURE_HOVER_FIELDS } from "./motion.js";
import { webforgeFieldNames } from "./webforge-field-names.test-helper.js";

type Named = Readonly<Record<string, unknown>>;

const text = { kind: "text", label: "Text" };
const toggle = { kind: "toggle", label: "On" };

/** A list of captions, its `defaults` and any other options over its own. */
const listOf = (more: Named = {}) => ({
  kind: "list",
  label: "Rows",
  itemLabel: "Row",
  fields: { caption: text },
  defaults: { caption: "New" },
  ...more,
});

const component = (fields: Named, defaults: Named) => ({
  label: "Own",
  place: "element",
  fields,
  defaults,
});

/** Where the check refuses `descriptor`, each place once: none for one it takes. */
function refusedAt(descriptor: unknown): string[] {
  const parsed = definedDescriptorSchema.safeParse(descriptor);
  return parsed.success
    ? []
    : [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
}

/** Whether the site's file could hold it: so what refuses it is this check, not the file's own. */
const storable = (descriptor: unknown) => componentDescriptorSchema.safeParse(descriptor).success;

describe("a site's own component as it's defined (#2803)", () => {
  it("takes one whose fields the contract offers, each with a default, as it is", () => {
    const own = component(
      { text, toggle, rows: listOf() },
      { text: "Hello", toggle: false, rows: [{ id: "1", caption: "One" }] },
    );

    expect(definedDescriptorSchema.parse(own)).toEqual(own);
  });

  it("takes a picture and a link without a default, and refuses one with it (#2163)", () => {
    const photo = { kind: "media", label: "Photo" };
    const more = { kind: "link", label: "More" };

    expect(refusedAt(component({ photo, more }, {}))).toEqual([]);
    expect(
      refusedAt(
        component(
          { photo, more },
          { photo: { mediaId: "cake" }, more: { kind: "url", href: "https://example.com" } },
        ),
      ),
    ).toEqual(["defaults.photo", "defaults.more"]);
    expect(refusedAt(component({ photo: { ...photo, itemBindable: true } }, {}))).toEqual([
      "fields.photo.itemBindable",
    ]);
  });

  it("takes them in a list's items too, with rich text's default, and no picture's or link's (#2942)", () => {
    const people = listOf({
      fields: {
        bio: { kind: "richtext", label: "Bio" },
        photo: { kind: "media", label: "Photo" },
        page: { kind: "link", label: "Page" },
      },
      defaults: { bio: "<p>New</p>" },
    });
    const photo = { mediaId: "ana" };
    const page = { kind: "url", href: "https://example.com" };

    expect(refusedAt(component({ people }, { people: [{ id: "1", bio: "<p>Hi</p>" }] }))).toEqual(
      [],
    );
    expect(refusedAt(component({ people }, { people: [{ id: "1", photo, page }] }))).toEqual([
      "defaults.people.0.bio",
      "defaults.people.0.photo",
      "defaults.people.0.page",
    ]);
    expect(
      refusedAt(component({ people: { ...people, defaults: { photo } } }, { people: [] })),
    ).toEqual(["fields.people.defaults.bio", "fields.people.defaults.photo"]);
  });

  it("refuses what the site's file refuses, a kind there's no such field of among it", () => {
    expect(refusedAt(component({ own: { ...text, kind: "number" } }, { own: 1 }))).toEqual([
      "fields.own.kind",
    ]);
    const select = { kind: "select", label: "Tone", options: [{ value: "a", label: "A" }] };
    expect(refusedAt(component({ own: select }, { own: "z" }))).toEqual(["defaults.own"]);
    expect(refusedAt(component({ own: text }, { own: "x", more: "y" }))).toEqual(["defaults.more"]);
  });

  it.each([
    ["a kind the contract doesn't offer", { ...text, kind: "icon" }, "phone", "fields.own.kind"],
    ["an option it doesn't offer", { ...text, inline: true }, "x", "fields.own.inline"],
    [
      "text in the Style tab, which Copy Style would take",
      { ...text, group: "style" },
      "x",
      "fields.own.group",
    ],
    ["a field set per device", { ...toggle, responsive: true }, true, "fields.own.responsive"],
    [
      "a list item's kind it doesn't offer",
      listOf({
        fields: { caption: { kind: "color", label: "C", options: [{ value: "a", label: "A" }] } },
        defaults: { caption: "a" },
      }),
      [],
      "fields.own.fields.caption.kind",
    ],
    [
      "a list item's option it doesn't offer",
      listOf({ fields: { caption: { ...text, inline: true } } }),
      [],
      "fields.own.fields.caption.inline",
    ],
    ["no default", text, undefined, "defaults.own"],
    [
      "a list with no default for an item's field",
      listOf({ defaults: {} }),
      [],
      "fields.own.defaults.caption",
    ],
    ["an item without one of the list's fields", listOf(), [{ id: "1" }], "defaults.own.0.caption"],
    ["a toggle's default that isn't on or off", toggle, "yes", "defaults.own"],
    ["a text's default that isn't text", text, 5, "defaults.own"],
    ["a text's default that's too long", text, "x".repeat(MAX_TEXT_LENGTH + 1), "defaults.own"],
    ["a date's default that isn't a date", { ...text, inputType: "date" }, "soon", "defaults.own"],
    ["a list's default that isn't a list", listOf(), { id: "1", caption: "One" }, "defaults.own"],
    ["an item's value of the wrong kind", listOf(), [{ id: "1", caption: 5 }], "defaults.own"],
    [
      "two items with one id",
      listOf(),
      [
        { id: "1", caption: "One" },
        { id: "1", caption: "Two" },
      ],
      "defaults.own.1.id",
    ],
    ["an item without an id", listOf(), [{ caption: "One" }], "defaults.own.0"],
    [
      "a list's own default of the wrong kind",
      listOf({ defaults: { caption: 5 } }),
      [],
      "fields.own.defaults.caption",
    ],
  ])("refuses %s, which the site's file could hold", (_what, field, value, at) => {
    const own = component({ own: field }, value === undefined ? {} : { own: value });

    expect(storable(own)).toBe(true);
    expect(refusedAt(own)).toEqual([at]);
  });

  it("offers a tab only to design tokens, as defineComponent does (C4)", () => {
    const grouped = Object.entries(DEFINED_FIELD_OPTIONS)
      .filter(([, options]) => (options as readonly string[]).includes("group"))
      .map(([kind]) => kind);

    expect(grouped).toEqual(
      Object.keys(DEFINED_FIELD_OPTIONS).filter((kind) =>
        (TOKEN_KINDS as ReadonlySet<string>).has(kind),
      ),
    );
  });

  it("refuses a name no site can hold, for a field or a list item's", () => {
    for (const name of UNSAFE_KEYS) {
      // `__proto__` isn't a field's name in any case.
      if (name === "__proto__") continue;
      const own = component({ [name]: text }, { [name]: "x" });
      expect(storable(own), name).toBe(true);
      expect(refusedAt(own), name).toEqual([`fields.${name}`]);
      const rows = listOf({ fields: { [name]: text }, defaults: { [name]: "x" } });
      expect(refusedAt(component({ rows }, { rows: [] })), name).toEqual([
        `fields.rows.fields.${name}`,
      ]);
    }
  });

  it("refuses every name a theme's look goes by, some of which the site's file could hold", () => {
    const named = (name: string) => component({ [name]: text }, { [name]: "x" });

    expect(LOOK_FIELDS.filter((name) => refusedAt(named(name)).length === 0)).toEqual([]);
    expect(LOOK_FIELDS.filter((name) => storable(named(name)))).toEqual([
      "hover",
      "hoverSpeed",
      "hoverEasing",
    ]);
  });

  it("refuses every field Webforge gives its components as a group, or gives them all", () => {
    const names = new Set([
      ...webforgeFieldNames(),
      ...Object.keys(HOVER_FIELDS),
      ...Object.keys(CARD_HOVER_FIELDS),
      ...Object.keys(PICTURE_HOVER_FIELDS),
    ]);

    expect(names.size).toBeGreaterThan(15);
    expect(
      [...names].filter(
        (name) => refusedAt(component({ [name]: text }, { [name]: "x" })).length === 0,
      ),
    ).toEqual([]);
    // Names people would pick stay theirs.
    for (const name of ["title", "name", "label", "link"]) {
      expect(refusedAt(component({ [name]: text }, { [name]: "x" })), name).toEqual([]);
    }
  });
});
