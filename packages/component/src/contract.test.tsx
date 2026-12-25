import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_CONTRACT, type FieldData, type ListItemFieldData } from "@webforge/model";
import { runComponent } from "@webforge/pipeline/testing";
import { OWN_DRAWING_MAX } from "@webforge/site-components";
import {
  type DEFINED_COMMON_OPTIONS,
  type DEFINED_FIELD_OPTIONS,
  type DEFINED_ITEM_OPTIONS,
  definedDescriptorSchema,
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

const { defineCustomComponent } = component;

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

/** The HTML `element` draws, but for the classes of `RichText`'s wrapper (host.test.tsx has those). */
const drawn = (element: react.ReactElement) =>
  renderToStaticMarkup(element).replace(/<div class="contents [^"]*">/g, "<div>");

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
  });

  it("offer the same names, and none of the contract's private ones", () => {
    const declared = [...code.matchAll(/export declare (?:function|const) (\w+)/g)].map(
      ([, name]) => name,
    );

    expect(Object.keys(component).sort()).toEqual(declared.sort());
    expect(declared).toEqual(["RichText", "defineCustomComponent"]);
    expect([...code.matchAll(/export (?:type|interface) (\w+)/g)].map(([, name]) => name)).toEqual([
      "RichTextValue",
      "CustomComponent",
    ]);
    // A .d.ts exports every name in it without this line.
    // @ts-expect-error Field is the contract's own.
    type Private = contract.Field;
    expectTypeOf<Private>().toBeAny();
  });

  it("change only with the contract's number", () => {
    /** Each number's contract, by a hash of its types. Version 1 is open until C7 (#2165) merges. */
    const CONTRACTS: Readonly<Record<number, string>> = { 1: "0800e2b78c06a444" };

    expect(
      createHash("sha256").update(code).digest("hex").slice(0, 16),
      "The components' contract changed. While version 1 is open (until C7, #2165, merges), put the new hash here; after that, any change needs a new COMPONENT_CONTRACT, with a hash of its own (ADR 0028).",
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

    expect(definedDescriptorSchema.parse(descriptor)).toEqual(descriptor);
    expect(drawn(draw(descriptor.defaults as Record<string, unknown>))).toBe(
      '<div class="sm lg">HELLO 2026-12-24<div><p>Some <b>bold</b> text</p></div><p class="sm">One</p></div>',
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
    const { defaults } = definedDescriptorSchema.parse(descriptor);
    expect(drawn(draw(defaults))).toBe(
      '<section class="p-8"><h2 class="text-3xl font-bold">Our prices</h2><div><p>Everything is baked here each morning.</p></div><ul><li>Sourdough: £4</li></ul></section>',
    );
  });
});

describe("a component the types refuse", () => {
  const title = { kind: "text", label: "Title" } as const;
  const about = { label: "Own", place: "element" } as const;

  it("has a kind, an option or a default the contract doesn't offer", () => {
    defineCustomComponent({
      ...about,
      // @ts-expect-error Pictures come with C5 (#2163).
      fields: { photo: { kind: "media", label: "Photo" } },
      defaults: { photo: "x" },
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

  it("uses a value as what it isn't", () => {
    defineCustomComponent({
      ...about,
      fields: { title },
      defaults: { title: "x" },
      // @ts-expect-error It has no such field.
      render: ({ titel }) => titel,
    });
    const printed = defineCustomComponent({
      ...about,
      fields: { blurb: { kind: "richtext", label: "Blurb" } },
      defaults: { blurb: "<p>Hi</p>" },
      // @ts-expect-error Only <RichText> shows rich text.
      render: ({ blurb }) => <p>{blurb}</p>,
    });

    // And React refuses it, so its tags never show as text.
    expect(() => renderToStaticMarkup(readOf(printed).draw({ blurb: "<p>Hi</p>" }))).toThrow(
      "Objects are not valid as a React child",
    );
  });
});
