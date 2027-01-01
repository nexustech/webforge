import type { Responsive } from "@webforge/model";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, expectTypeOf, it } from "vitest";
import { APPEARANCE_FIELDS, DIALOG_ELEMENT_FIELDS, DIALOG_FIELDS } from "./appearance.js";
import { BEHAVIOUR_SCRIPTS } from "./behaviours.js";
import { siteLibrary } from "./catalogue/index.js";
import { type ComponentDef, fieldsHiddenBy } from "./component-def.js";
import { type ComponentSpec, createLibrary, defineComponent } from "./define.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { FieldDef } from "./schema.js";

/**
 * A spec typed loosely, as a file's would be: these tests give `defineComponent` what its types
 * refuse, to check that it refuses it at run time too.
 */
type LooseSpec = ComponentSpec<Readonly<Record<string, FieldDef>>, string>;

/** A plain component to vary in each test. */
const base: LooseSpec = {
  label: "Card",
  icon: "star",
  fields: {
    title: { kind: "text", label: "Title" },
    size: {
      kind: "select",
      label: "Size",
      responsive: true,
      options: [
        { label: "Small", value: "small" },
        { label: "Large", value: "large" },
      ],
    },
  },
  defaults: { title: "Hello", size: "small" },
  render: () => null,
};

/** Fields every item hides until other values use them: a border's colour, a gradient's, an overlay. */
const HIDDEN_UNTIL_USED = new Set([
  "lookBorderColor",
  // The Hero's overlay, until it has a picture behind its text (HH-3).
  "overlay",
  "overlayColor",
  "lookGradientFrom",
  "lookGradientTo",
  "lookGradientOpacity",
  // A section's subtitle settings, until it draws a subtitle (#2947).
  "lookSubtitleSize",
  "lookSubtitleWeight",
  "lookSubtitleCase",
  "lookSubtitleColor",
  "lookSubtitleAlign",
  // The Hero's, until it has an image to fit (#1587).
  "imageFit",
  // And to put in a frame (#1636).
  "frame",
]);

/** The fields a layout hides: {@link fieldsHiddenBy}, without {@link HIDDEN_UNTIL_USED}. */
const layoutHides = (...args: Parameters<typeof fieldsHiddenBy>) =>
  new Set([...fieldsHiddenBy(...args)].filter((name) => !HIDDEN_UNTIL_USED.has(name)));

describe("defineComponent (2.5)", () => {
  it("accepts a component that follows the conventions, as it is", () => {
    const def = defineComponent(base);

    // Its own fields after the Appearance group every element has (2.22), and the dialog's deeper
    // groups (3.13b).
    expect(def.fields).toEqual({
      ...APPEARANCE_FIELDS,
      ...DIALOG_FIELDS,
      ...DIALOG_ELEMENT_FIELDS,
      ...base.fields,
    });
    expect(Object.keys(def.fields).slice(0, 2)).toEqual(["lookFont", "lookSize"]);
    expect(def.defaults).toBe(base.defaults);
    expect(def.label).toBe("Card");
  });

  it.each([
    ["no display name (D2)", { label: "  " }, "A component needs a display name"],
    [
      "an icon Lucide doesn't have (#1753)",
      { icon: "no-such-icon" },
      `'Card' has the icon "no-such-icon", which Lucide doesn't have`,
    ],
    [
      "an icon by the name Lucide used to give it",
      { icon: "heading" },
      `'Card' has the icon "heading", which Lucide now calls "letter-h"`,
    ],
    [
      "a preset's icon Lucide doesn't have",
      { presets: [{ id: "one", label: "One", icon: "no-such-icon", values: {} }] },
      `'Card' has the icon "no-such-icon", which Lucide doesn't have`,
    ],
    [
      "a free value as a style (C4)",
      { fields: { ...base.fields, colour: { kind: "text", label: "Colour", group: "style" } } },
      `'Card' styles with "colour", a text field`,
    ],
    [
      "a free value per device (F-ED-4)",
      { fields: { ...base.fields, title: { kind: "text", label: "Title", responsive: true } } },
      `'Card' sets "title", a text field, per device`,
    ],
    [
      "a default that isn't a choice",
      { defaults: { ...base.defaults, size: "huge" } },
      `'Card' defaults "size" to "huge"`,
    ],
    [
      "the same choice twice",
      {
        fields: {
          ...base.fields,
          size: {
            kind: "select",
            label: "Size",
            options: [
              { label: "Small", value: "small" },
              { label: "Tiny", value: "small" },
            ],
          },
        },
      },
      `'Card' offers a choice twice for "size"`,
    ],
    [
      "no choices",
      {
        fields: { ...base.fields, size: { kind: "slider", label: "Size", steps: [] } },
        defaults: { title: "Hello" },
      },
      `'Card' offers no choices for "size"`,
    ],
    [
      "a default for no field",
      { defaults: { ...base.defaults, colour: "red" } },
      `'Card' has a default for "colour"`,
    ],
    [
      "an option group without a name (UX-13)",
      {
        fields: {
          ...base.fields,
          title: { kind: "text", label: "Title", optionGroup: { id: "title", label: " " } },
        },
      },
      `'Card' puts "title" in an option group without a short name`,
    ],
    [
      "an option group with a name too long to show",
      {
        fields: {
          ...base.fields,
          title: { kind: "text", label: "Title", optionGroup: { id: "x", label: "x".repeat(41) } },
        },
      },
      `'Card' puts "title" in an option group without a short name`,
    ],
    [
      "an option group without a stable id, which closed groups are remembered by",
      {
        fields: {
          ...base.fields,
          title: { kind: "text", label: "Title", optionGroup: { id: "Text style", label: "Text" } },
        },
      },
      `'Card' puts "title" in an option group without an id such as "typography"`,
    ],
    ...["id", "type", "props"].map((itemField): [string, Partial<LooseSpec>, string] => [
      `a list item field named "${itemField}" (R14)`,
      {
        fields: {
          ...base.fields,
          plans: {
            kind: "list",
            label: "Plans",
            itemLabel: "Plan",
            fields: { [itemField]: { kind: "text", label: "Kind" } },
            defaults: {},
          },
        },
        defaults: { ...base.defaults, plans: [] },
      },
      `'Card' names a field of "plans"'s items "${itemField}", which items can't have`,
    ]),
  ] satisfies [string, Partial<LooseSpec>, string][])("refuses %s", (_name, change, message) => {
    expect(() => defineComponent({ ...base, ...change })).toThrow(message);
  });

  it("refuses a behaviour that isn't in behaviours/, as it types and as the module loads", () => {
    expect(() =>
      // @ts-expect-error: no behaviours/no-such-script.js.
      defineComponent({ ...base, behaviours: ["no-such-script"] }),
    ).toThrow(`'Card' needs the behaviour "no-such-script"`);
  });

  it("accepts a default set per device, each device's value one of the choices", () => {
    const perDevice = { $responsive: { desktop: "large", mobile: "small" } };

    // Loose fields don't say `size` is set per device: its defaults are given as a file's would be.
    const withSize = (size: unknown) => ({ ...base.defaults, size }) as LooseSpec["defaults"];

    expect(defineComponent({ ...base, defaults: withSize(perDevice) }).defaults.size).toBe(
      perDevice,
    );
    expect(() =>
      defineComponent({
        ...base,
        defaults: withSize({ $responsive: { desktop: "large", mobile: "huge" } }),
      }),
    ).toThrow(`'Card' defaults "size" to "huge"`);
  });

  it("adds layout variants as a Style choice that defaults to the first", () => {
    const def = defineComponent({
      ...base,
      variants: [
        { label: "Image left", value: "left" },
        { label: "Image right", value: "right" },
      ],
    });

    expect(def.fields.variant).toEqual({
      kind: "select",
      group: "style",
      label: "Layout",
      options: [
        { label: "Image left", value: "left" },
        { label: "Image right", value: "right" },
      ],
    });
    expect(def.defaults.variant).toBe("left");
    // What a layout's name can't say goes under the choice (#2093).
    const variants = [{ label: "Strip", value: "strip" }] as const;
    const helped = defineComponent({ ...base, variants, variantsHelp: "Strip moves." });
    expect(helped.fields.variant?.help).toBe("Strip moves.");
    expect(helped).not.toHaveProperty("variantsHelp");
    expect(() => defineComponent({ ...base, variants: [] })).toThrow("'Card' has no variants");
    expect(() =>
      defineComponent({
        ...base,
        fields: { ...base.fields, variant: { kind: "toggle", label: "Variant" } },
        variants: [{ label: "A", value: "a" }],
      }),
    ).toThrow(`'Card' has variants and a field named "variant"`);
  });

  it("refuses a picture behind its content that isn't a picture field, or in no layout (#670)", () => {
    const withPicture = {
      ...base,
      fields: { ...base.fields, photo: { kind: "media", label: "Photo" } },
      variants: [
        { label: "Beside", value: "beside" },
        { label: "Behind", value: "behind" },
      ],
    } as const;
    const def = defineComponent({
      ...withPicture,
      pictureBehind: [{ field: "photo", variants: ["behind"] }],
    });
    expect(def.pictureBehind).toEqual([{ field: "photo", variants: ["behind"] }]);
    expect(() => defineComponent({ ...withPicture, pictureBehind: [{ field: "title" }] })).toThrow(
      `'Card' draws "title" behind its content, which isn't a picture field`,
    );
    expect(() =>
      defineComponent({ ...withPicture, pictureBehind: [{ field: "photo", variants: ["over"] }] }),
    ).toThrow(`'Card' draws "photo" behind its content in "over", which isn't a layout`);
    expect(() =>
      defineComponent({
        ...withPicture,
        pictureBehind: [{ field: "photo", inset: { fit: "in" } }],
      }),
    ).toThrow(`'Card' sets "photo" in from its edges by "fit", which isn't a field`);
  });

  it("refuses a field hidden by values that isn't one, or by a field or a parent it lacks (#1635)", () => {
    const hiding = (hidesWhen: ComponentDef["hidesWhen"]) => () =>
      defineComponent({ ...base, ...(hidesWhen === undefined ? {} : { hidesWhen }) });

    expect(hiding({ title: { when: { title: "Untitled" } } })).not.toThrow();
    expect(hiding({ note: { when: { title: "Untitled" } } })).toThrow(
      `'Card' hides "note" by its values, which isn't a field`,
    );
    expect(hiding({ title: { unless: { shape: "round" } } })).toThrow(
      `'Card' hides "title" by "shape", which isn't a field`,
    );
    expect(hiding({ title: { when: {} } })).toThrow(`'Card' hides "title" by no field's value`);
    expect(hiding({ title: { unless: {} } })).toThrow(`'Card' hides "title" by no field's value`);
    expect(hiding({ title: { when: { size: "large" } } })).toThrow(
      `'Card' hides "title" by "size", which can have a value for each device`,
    );
    expect(hiding({ title: { unless: { layout: "rows" }, of: "parent" } })).toThrow(
      `'Card' hides "title" by its parent's values, but only a child has a parent of one kind`,
    );
  });

  it("hides the fields a layout doesn't use, and refuses one that isn't a field (#311)", () => {
    const def = defineComponent({
      ...base,
      variants: [
        { label: "Big", value: "big" },
        { label: "Plain", value: "plain", hides: ["size", "size"] },
      ],
    });

    expect(def.variantHides).toEqual({ plain: ["size"] });
    // The Layout choice offers the layouts only.
    expect(def.fields.variant).toMatchObject({
      options: [
        { label: "Big", value: "big" },
        { label: "Plain", value: "plain" },
      ],
    });
    expect(layoutHides(def, { ...def.defaults })).toEqual(new Set());
    expect(layoutHides(def, { ...def.defaults, variant: "plain" })).toEqual(new Set(["size"]));
    expect(layoutHides(defineComponent(base), { variant: "plain" })).toEqual(new Set());
    expect(() =>
      defineComponent({
        ...base,
        variants: [{ label: "Plain", value: "plain", hides: ["colour"] }],
      }),
    ).toThrow(`'Card' hides "colour" in its "plain" layout, which isn't a field`);
  });

  it("hides the Hero's image in its text-only layout, its alignment when centred, and where its text sits but on a picture", () => {
    const hero = siteLibrary.components.Hero;
    if (hero === undefined) throw new Error("no Hero");
    // Its sign-up's fields are hidden by another choice than its layout (#1637).
    const signUp = layoutHides(hero, { variant: "background" });
    const hides = (variant: string) =>
      new Set([...layoutHides(hero, { variant })].filter((name) => !signUp.has(name)));
    expect(hides("minimal")).toEqual(new Set(["image", "textPlace"]));
    expect(hides("centred")).toEqual(new Set(["alignment", "textPlace"]));
    expect(hides("split")).toEqual(new Set(["textPlace", "textWidth"]));
    // Where its text sits, with its alignment, only over its picture (HH-6).
    expect(signUp).toEqual(new Set(["signUpLabel", "askName", "action", "emailName", "consent"]));
  });

  it("knows the behaviours of behaviours/, by file name", () => {
    expect(Object.keys(BEHAVIOUR_SCRIPTS)).toContain("menu");
    expect(BEHAVIOUR_SCRIPTS.menu).toContain("The Header's menu on small screens");
    expect(defineComponent({ ...base, behaviours: ["menu"] }).behaviours).toEqual(["menu"]);
  });
});

describe("defineComponent's types (R7)", () => {
  const fields = {
    title: { kind: "text", label: "Title", inline: true },
    note: { kind: "text", label: "Note" },
    size: {
      kind: "select",
      label: "Size",
      responsive: true,
      options: [
        { label: "Small", value: "small" },
        { label: "Large", value: "large" },
      ],
    },
    wide: { kind: "toggle", label: "Wide" },
    content: { kind: "slot", label: "Content" },
  } as const satisfies Record<string, FieldDef>;

  it("refuses a default for a field it doesn't have, or a choice it doesn't offer, as it types", () => {
    // Type errors, and refused at run time too.
    expect(() =>
      defineComponent({
        label: "Card",
        icon: "star",
        fields,
        // @ts-expect-error: no field "colour".
        defaults: { colour: "red" },
        render: () => null,
      }),
    ).toThrow(`'Card' has a default for "colour"`);
    expect(() =>
      defineComponent({
        label: "Card",
        icon: "star",
        fields,
        // @ts-expect-error: "huge" isn't a choice of "size".
        defaults: { size: "huge" },
        render: () => null,
      }),
    ).toThrow(`'Card' defaults "size" to "huge"`);
    expect(() =>
      defineComponent({
        label: "Card",
        icon: "star",
        fields,
        defaults: { size: "large" },
        render: () => null,
      }),
    ).not.toThrow();
  });

  it("gives render its values typed by its fields, its slots as components", () => {
    defineComponent({
      label: "Card",
      icon: "star",
      fields,
      defaults: {},
      variants: [
        { label: "Left", value: "left" },
        { label: "Right", value: "right" },
      ],
      render: ({ values, slots }) => {
        expectTypeOf(values.title).toEqualTypeOf<ReactNode>();
        expectTypeOf(values.note).toEqualTypeOf<string>();
        expectTypeOf(values.wide).toEqualTypeOf<boolean>();
        expectTypeOf(values.variant).toEqualTypeOf<"left" | "right">();
        expectTypeOf(values.size).toEqualTypeOf<Responsive<"small" | "large">>();
        expectTypeOf(slots.content).not.toBeNever();
        // @ts-expect-error: a slot is rendered from `slots`, not read from `values`.
        void values.content;
        return null;
      },
    });
  });

  it("reads each value as its kind gives it, whatever the document holds", () => {
    const seen: unknown[] = [];
    const card = defineComponent({
      label: "Card",
      icon: "star",
      fields,
      defaults: { size: "large", wide: false },
      render: ({ values, slots }) => {
        seen.push(values, slots.content);
        return null;
      },
    });

    card.render({
      id: "card-1",
      values: {
        title: 42,
        note: ["not text"],
        size: "huge",
        wide: "yes",
        bindings: { title: "x" },
      },
      slots: {},
      context: EDITOR_RENDER_CONTEXT,
    });

    const [values, content] = seen as [Record<string, unknown>, unknown];
    // Its own values, and the Appearance group's as their kinds give them (2.22).
    expect(values).toMatchObject({ lookSize: "default", lookItalic: false, lookColor: "default" });
    const own = Object.fromEntries(
      Object.entries(values).filter(
        ([name]) =>
          !Object.hasOwn(
            { ...APPEARANCE_FIELDS, ...DIALOG_FIELDS, ...DIALOG_ELEMENT_FIELDS },
            name,
          ),
      ),
    );
    expect(own).toEqual({
      title: 42,
      note: "",
      // Not a choice: the default.
      size: "large",
      wide: false,
      // What isn't a field passes as it is.
      bindings: { title: "x" },
    });
    // A slot with nothing in it renders nothing.
    expect(typeof content).toBe("function");
    expect(isValidElement((content as () => ReactNode)())).toBe(false);
  });

  it("checks each device's value of a field set per device (F-ED-4)", () => {
    let size: unknown;
    const card = defineComponent({
      label: "Card",
      icon: "star",
      fields,
      defaults: { size: "small" },
      render: ({ values }) => {
        size = values.size;
        return null;
      },
    });

    card.render({
      id: "card-1",
      values: { size: { $responsive: { desktop: "large", mobile: "huge" } } },
      slots: {},
      context: EDITOR_RENDER_CONTEXT,
    });

    expect(size).toEqual({ $responsive: { desktop: "large", mobile: "small" } });
  });
});

describe("createLibrary (2.5)", () => {
  const element = (label: string): ComponentDef => ({
    label,
    fields: {},
    defaults: {},
    render: () => null,
  });
  const box: ComponentDef = {
    label: "Box",
    place: "section",
    fields: { content: { kind: "slot", label: "Content", accepts: "element" } },
    defaults: {},
    render: () => null,
  };

  it("lets a slot that accepts elements hold every element, those of later families too", () => {
    const library = createLibrary(
      { Box: box, Title: element("Title") },
      { Banner: { ...box, label: "Banner" }, Note: element("Note") },
    );

    expect(library.components.Box?.fields.content).toEqual({
      kind: "slot",
      label: "Content",
      accepts: "element",
      allow: ["Title", "Note"],
    });
  });

  it("refuses a component type defined twice", () => {
    expect(() => createLibrary({ Title: element("Title") }, { Title: element("Other") })).toThrow(
      `The component "Title" is defined twice`,
    );
  });

  it("gives the site library's Section every element, and nothing that isn't one", () => {
    const content = siteLibrary.components.Section?.fields.content;

    const elements = Object.entries(siteLibrary.components)
      .filter(([, def]) => (def.place ?? "element") === "element")
      .map(([type]) => type);

    expect(elements).toEqual(expect.arrayContaining(["Heading", "Text", "Carousel"]));
    expect(content?.kind === "slot" ? content.allow : undefined).toEqual(elements);
  });
});
