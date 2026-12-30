import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_CONTRACT, type FieldData, type ListItemFieldData } from "@webforge/model";
import { COMPONENT_NAMES } from "@webforge/pipeline/compile-component";
import { runComponent } from "@webforge/pipeline/testing";
import { OWN_DRAWING_CLASSES, OWN_DRAWING_MAX, OWN_FILLED_MAX } from "@webforge/site-components";
import {
  type DEFINED_COMMON_OPTIONS,
  type DEFINED_FIELD_OPTIONS,
  type DEFINED_ITEM_OPTIONS,
  definedDescriptorSchema,
  drawnValues,
  REFUSED_FIELD_NAMES,
} from "@webforge/site-components/catalogue-data";
import * as react from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, expectTypeOf, it } from "vitest";
import type * as contract from "./contract.js";
import { everyKind } from "./every-kind.test-helper.js";
import typedExample from "./example.test-helper.js";
import { readComponent } from "./host.js";
import * as component from "./index.js";

const { defineCustomComponent, Picture } = component;

const read = (file: string) =>
  readFileSync(join(import.meta.dirname, file), "utf8").replaceAll("\r\n", "\n");

const CONTRACT = read("contract.d.ts");

/** The contract without its comments, one space for each run of them. */
const code = CONTRACT.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "")
  .replace(/\s+/g, " ")
  .trim();

/** `exported`, read as the hidden view reads it. */
function readOf(exported: unknown) {
  const made = readComponent(exported);
  if (made === undefined) throw new Error("Not a component");
  return made;
}

/** The HTML `element` draws, but for the classes of `RichText`'s place (placed.test.tsx has those). */
const drawn = (element: react.ReactElement) =>
  renderToStaticMarkup(element).replace(/ class="contents [^"]*"/g, "");

/** What a component may import, as the hidden view gives it. */
const MODULES = {
  react,
  "react/jsx-runtime": jsxRuntime,
  "@webforge/component": component,
};

/** `T` read only, all the way in, as the contract's types are. */
type Frozen<T> = T extends object ? { readonly [Key in keyof T]: Frozen<T[Key]> } : T;

describe("the contract's types and the module's code (#2803)", () => {
  it("say how much a component may draw, as Webforge takes it (#2162)", () => {
    expect(CONTRACT).toContain(
      `up to ${OWN_DRAWING_MAX.toLocaleString("en-GB")} characters of HTML`,
    );
    expect(CONTRACT).toContain(`up to ${OWN_FILLED_MAX.toLocaleString("en-GB")}:`);
  });

  it("say how far past itself a component shows, as its box has it (#2166)", () => {
    const [, past] = /overflow-clip-margin:(\d+)px/.exec(OWN_DRAWING_CLASSES.join(" ")) ?? [];
    expect(CONTRACT).toContain(`more than ${past} pixels past the`);
  });

  it("name each field name that's refused, and refuse it (#2166)", () => {
    // `look…` by its form, and no code can write `__proto__` as a name of its own.
    const names = [...REFUSED_FIELD_NAMES].filter(
      (name) => !/^look[A-Z0-9]/.test(name) && name !== "__proto__",
    );
    const [, said = ""] =
      /These are Webforge's own, and are refused: ([\s\S]*?)and any that/.exec(CONTRACT) ?? [];
    expect([...said.matchAll(/`(\w+)`/g)].map(([, name]) => name).sort()).toEqual(names.sort());
    const [, typed = ""] = /type RefusedName =([^;]*);/.exec(code) ?? [];
    expect([...typed.matchAll(/"(\w+)"/g)].map(([, name]) => name).sort()).toEqual(names.sort());
  });

  it("offer what the check knows of the module (#2166)", () => {
    expect(Object.keys(component).sort()).toEqual([...COMPONENT_NAMES].sort());
  });

  it("offer the same names, and none of the contract's private ones", () => {
    const declared = [...code.matchAll(/export declare (?:function|const) (\w+)/g)].map(
      ([, name]) => name,
    );

    expect(Object.keys(component).sort()).toEqual(declared.sort());
    expect(declared).toEqual([
      "Carousel",
      "CarouselButton",
      "Link",
      "Picture",
      "RichText",
      "Slide",
      "Tab",
      "Tabs",
      "defineCustomComponent",
    ]);
    expect([...code.matchAll(/export (?:type|interface) (\w+)/g)].map(([, name]) => name)).toEqual([
      "RichTextValue",
      "PictureValue",
      "LinkValue",
      "CustomComponent",
    ]);
    // A .d.ts exports every name in it without this line.
    // @ts-expect-error Field is the contract's own.
    type Private = contract.Field;
    expectTypeOf<Private>().toBeAny();
  });

  it("change only with the contract's number", () => {
    /** Each number's contract, by a hash of its types. One that's here is closed, so never changes. */
    const CONTRACTS: Readonly<Record<number, string>> = { 1: "2f952cfa940be049" };

    expect(
      createHash("sha256").update(code).digest("hex").slice(0, 16),
      "The components' contract changed, and components are written for the number it has. Give it a new COMPONENT_CONTRACT, with a hash of its own here, and leave the hashes of the numbers before it as they are (ADR 0028).",
    ).toBe(CONTRACTS[COMPONENT_CONTRACT]);
  });

  it("are written for React 19: components import it, so a new major is a new contract", () => {
    expect(react.version.split(".")[0]).toBe("19");
  });
});

describe("the contract's types and the check main makes (#2803)", () => {
  it("offer the same kinds of field, with the same options", () => {
    type Fields = Parameters<typeof contract.defineCustomComponent>[0]["fields"];
    type Field = Fields[string];
    type ItemField = Extract<Field, { readonly kind: "list" }>["fields"][string];
    /** The options of each kind among `Of`, but those every field has. */
    type OptionsOf<Of extends { readonly kind: string }> = {
      [Kind in Of["kind"]]: Exclude<
        keyof Extract<Of, { readonly kind: Kind }>,
        (typeof DEFINED_COMMON_OPTIONS)[number]
      >;
    };
    type Checked<Options extends Readonly<Record<string, readonly string[]>>> = {
      -readonly [Kind in keyof Options]: Options[Kind][number];
    };

    expectTypeOf<OptionsOf<Field>>().toEqualTypeOf<Checked<typeof DEFINED_FIELD_OPTIONS>>();
    expectTypeOf<OptionsOf<ItemField>>().toEqualTypeOf<Checked<typeof DEFINED_ITEM_OPTIONS>>();
    // And each option takes no value the site's file wouldn't.
    expectTypeOf<Field>().toExtend<Frozen<FieldData>>();
    expectTypeOf<ItemField>().toExtend<Frozen<ListItemFieldData>>();
    // Every field has each of the options the check takes on any.
    expectTypeOf<Extract<keyof Field, (typeof DEFINED_COMMON_OPTIONS)[number]>>().toEqualTypeOf<
      (typeof DEFINED_COMMON_OPTIONS)[number]
    >();
  });

  it("both take a component with every kind and option, which draws", () => {
    const { descriptor, draw } = readOf(everyKind);

    const parsed = definedDescriptorSchema.parse(descriptor);
    expect(parsed).toEqual(descriptor);
    expect(drawn(draw(drawnValues(parsed, {})))).toBe(
      '<div class="sm lg">HELLO 2026-12-24<div data-wf-field="blurb"></div><img data-wf-field="-"/><a data-wf-field="-">More</a><div class="sm">One<div data-wf-field="rows/1/about"></div><img data-wf-field="-"/><a data-wf-field="-">Page</a></div></div>',
    );
  });
});

describe("the contract's example, which an AI app copies", () => {
  const example = /^ \* ```tsx\n([\s\S]*?)^ \* ```$/m.exec(CONTRACT)?.[1]?.replace(/^ \* ?/gm, "");

  it("is example.test-helper.tsx, so its types are checked", () => {
    expect(example).toBe(read("example.test-helper.tsx"));
  });

  it("compiles, passes main's check and draws", () => {
    const { descriptor, draw } = readOf(runComponent(example ?? "", MODULES).exports.default);

    // The same component as the one whose types are checked.
    expect(descriptor).toEqual(readOf(typedExample).descriptor);
    expect(drawn(draw(drawnValues(definedDescriptorSchema.parse(descriptor), {})))).toBe(
      '<section class="p-8"><h2 class="text-3xl font-bold">Our prices</h2><div data-wf-field="blurb"></div><ul><li><img data-wf-field="-" class="h-12 w-12 object-cover"/>Sourdough: £4</li></ul></section>',
    );
  });
});

describe("a component the types take", () => {
  it("has its choices in a list of the code's own, and Webforge takes it (#2167)", () => {
    const months = ["1", "2"].map((value) => ({ value, label: `Month ${value}` }));
    const made = defineCustomComponent({
      label: "Own",
      place: "element",
      fields: { month: { kind: "select", label: "Month", options: months } },
      defaults: { month: "1" },
      render: ({ month }) => month,
    });
    expect(definedDescriptorSchema.safeParse(readOf(made).descriptor).success).toBe(true);
  });
});

describe("a component the types refuse", () => {
  const title = { kind: "text", label: "Title" } as const;
  const about = { label: "Own", place: "element" } as const;

  it("has a kind, an option or a default the contract doesn't offer", () => {
    defineCustomComponent({
      ...about,
      fields: { photo: { kind: "media", label: "Photo" } },
      // @ts-expect-error A picture has no default, as a component can't know a site's pictures.
      defaults: { photo: "x" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: { more: { kind: "link", label: "More" }, title },
      // @ts-expect-error Nor has a link, and the other fields still have theirs.
      defaults: { more: "about", title: "x" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: { more: { kind: "link", label: "More" }, title },
      // @ts-expect-error A field that has a default says it.
      defaults: {},
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      // @ts-expect-error No field is set per device.
      fields: { title: { kind: "text", label: "Title", responsive: true } },
      defaults: { title: "x" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      // @ts-expect-error Text is content, never style.
      fields: { title: { kind: "text", label: "Title", group: "style" } },
      defaults: { title: "x" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: { title },
      // @ts-expect-error Every field has a default.
      defaults: {},
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: { title },
      // @ts-expect-error A default is for one of its fields.
      defaults: { title: "x", more: "y" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: { tone: { kind: "select", label: "T", options: [{ value: "a", label: "A" }] } },
      // @ts-expect-error A default is one of the choices.
      defaults: { tone: "z" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        // @ts-expect-error A list's defaults have a value for each of its items' fields.
        rows: { kind: "list", label: "R", itemLabel: "I", fields: { title }, defaults: {} },
      },
      defaults: { rows: [] },
      render: () => null,
    });
    const photos = {
      kind: "list",
      label: "R",
      itemLabel: "I",
      fields: { title, photo: { kind: "media", label: "Photo" } },
      defaults: { title: "New" },
    } as const;
    defineCustomComponent({
      ...about,
      fields: { rows: photos },
      // @ts-expect-error A picture in a list's item has no default either, in the list's own items.
      defaults: { rows: [{ id: "1", title: "x", photo: "y" }] },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        rows: {
          ...photos,
          // @ts-expect-error Nor in what a new item starts with.
          defaults: { title: "New", photo: "y" },
        },
      },
      defaults: { rows: [] },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        rows: {
          kind: "list",
          label: "R",
          itemLabel: "I",
          // @ts-expect-error A list's item has no dates.
          fields: { day: { kind: "text", label: "Day", inputType: "date" } },
          defaults: { day: "" },
        },
      },
      defaults: { rows: [] },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        rows: {
          kind: "list",
          label: "R",
          itemLabel: "I",
          // @ts-expect-error Nor a tab for each of its fields.
          fields: { on: { kind: "toggle", label: "On", group: "style" } },
          defaults: { on: true },
        },
      },
      defaults: { rows: [] },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        rows: {
          kind: "list",
          label: "R",
          itemLabel: "I",
          // @ts-expect-error Nor an option that's misspelt.
          fields: { title: { kind: "text", label: "Title", hlep: "x" } },
          defaults: { title: "" },
        },
      },
      defaults: { rows: [] },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        rows: {
          kind: "list",
          label: "R",
          itemLabel: "I",
          fields: { title },
          // @ts-expect-error A list's defaults are for its items' fields only.
          defaults: { title: "", more: "x" },
        },
      },
      defaults: { rows: [] },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        rows: {
          kind: "list",
          label: "R",
          itemLabel: "I",
          fields: {
            tone: {
              kind: "select",
              label: "T",
              // @ts-expect-error A choice in a list's item is a value and a label too.
              options: [{ value: "a", label: "A", icon: "star" }],
            },
          },
          defaults: { tone: "a" },
        },
      },
      defaults: { rows: [] },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        tone: {
          kind: "select",
          label: "T",
          // @ts-expect-error A choice is a value and a label.
          options: [{ value: "a", label: "A", icon: "star" }],
        },
      },
      defaults: { tone: "a" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {
        tone: {
          kind: "slider",
          label: "T",
          // @ts-expect-error A choice is a value and a label.
          steps: [{ value: "a", label: "A", icon: "star" }],
        },
      },
      defaults: { tone: "a" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      fields: {},
      // @ts-expect-error With no fields, there are no defaults.
      defaults: { more: "x" },
      render: () => null,
    });
    defineCustomComponent({ ...about, fields: {}, defaults: {}, render: () => null });
    // The compiler is the check: each line above fails the typecheck if it's accepted.
    expect.assertions(0);
  });

  it("has a field of its own named as Webforge names one (#2166)", () => {
    defineCustomComponent({
      ...about,
      // @ts-expect-error An element's own note.
      fields: { note: title },
      defaults: { note: "" },
      render: () => null,
    });
    defineCustomComponent({
      ...about,
      // @ts-expect-error The Appearance group's.
      fields: { lookSize: title },
      defaults: { lookSize: "" },
      render: () => null,
    });
    // Only the names, and only the component's own fields.
    defineCustomComponent({
      ...about,
      fields: {
        looks: title,
        rows: {
          kind: "list",
          label: "R",
          itemLabel: "I",
          fields: { note: title },
          defaults: { note: "" },
        },
      },
      defaults: { looks: "", rows: [] },
      render: () => null,
    });
    expect.assertions(0);
  });

  it("uses a value as what it isn't", () => {
    defineCustomComponent({
      ...about,
      fields: { title },
      defaults: { title: "x" },
      // @ts-expect-error It has no such field.
      render: ({ titel }) => titel,
    });
    defineCustomComponent({
      ...about,
      fields: { photo: { kind: "media", label: "Photo" }, more: { kind: "link", label: "More" } },
      defaults: {},
      render: ({ photo, more }) => (
        <>
          {/* @ts-expect-error A link's value isn't a picture's. */}
          <Picture value={more} />
          {/* @ts-expect-error A picture's value says nothing of where it is. */}
          <img src={photo} alt="" />
          {/* @ts-expect-error The alt text is the person's own. */}
          <Picture value={photo} alt="A cake" />
          {/* @ts-expect-error A picture opens larger or it doesn't. */}
          <Picture value={photo} enlarge="gallery" />
        </>
      ),
    });
    defineCustomComponent({
      ...about,
      fields: {
        rows: {
          kind: "list",
          label: "R",
          itemLabel: "I",
          fields: { photo: { kind: "media", label: "P" }, bio: { kind: "richtext", label: "B" } },
          defaults: { bio: "" },
        },
      },
      defaults: { rows: [{ id: "1", bio: "<p>Hi</p>" }] },
      render: ({ rows }) =>
        rows.map(({ id, photo, bio }) => (
          <div key={id}>
            <Picture value={photo} />
            {/* @ts-expect-error In a list's item too, rich text isn't a picture. */}
            <Picture value={bio} />
          </div>
        )),
    });
    const printed = defineCustomComponent({
      ...about,
      fields: { blurb: { kind: "richtext", label: "Blurb" } },
      defaults: { blurb: "<p>Hi</p>" },
      // @ts-expect-error Only <RichText> shows rich text.
      render: ({ blurb }) => <p>{blurb}</p>,
    });

    // And React refuses it, so its tags never show as text.
    expect(() => renderToStaticMarkup(readOf(printed).draw({ blurb: true }))).toThrow(
      "Objects are not valid as a React child",
    );
  });
});
