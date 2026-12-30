// A component's field as plain data (4.8): its kind and what the kind needs. The catalogue as data
// (`@webforge/site-components/catalogue-data`) describes Webforge's own components with it, and a
// site's own components (ADR 0028, C1) are stored with it, so a field is checked by one rule.
//
// Site files hold it (a component's descriptor, since format 26), so a change to its shape is a
// change to the site format: a new SITE_FORMAT_VERSION, with its migration. `components.test.ts`
// fails until the format's entry in its SHAPES says so. A tighter check (a `refine`) is one too,
// though SHAPES can't see it: a file an older build wrote may no longer open.

import { z } from "zod";
import { BOX_SIDES } from "./box.js";
import { problemParams } from "./component-problems.js";

/** The longest a field's name is. */
export const FIELD_NAME_MAX = 40;

/**
 * A field's name: a letter, then letters and digits. Bindings name a collection's field by it
 * (`item.summary`), and a site's own component its fields.
 */
export const fieldNameSchema = z
  .string()
  .regex(new RegExp(`^[a-z][a-zA-Z0-9]{0,${FIELD_NAME_MAX - 1}}$`));

const optionSchema = z.strictObject({ label: z.string(), value: z.string() });

/** What every field has, whatever its kind. */
const common = {
  label: z.string(),
  group: z.enum(["content", "style"]).optional(),
  help: z.string().optional(),
  /** Another name the search finds it by: its CSS property. */
  alsoCalled: z.string().optional(),
  responsive: z.boolean().optional(),
  optionGroup: z.strictObject({ id: z.string(), label: z.string() }).optional(),
  /** Shown only in *Style this ‹component›…* (3.13b): the dialog's deeper groups. */
  inDialog: z.literal(true).optional(),
  /** Where visitors' money or details go: an AI app's change to it is asked first (S18). */
  sensitive: z.literal(true).optional(),
  /** What an item draws with while it has no value of its own: a gradient's end (CT-10). */
  unset: z.string().optional(),
};

/**
 * Names a list field's items can't give a field: `id` is the item's own, and `type` and `props`
 * would make it look like an element, so a site holding it would no longer open (R14). Both
 * `defineComponent` and a site's own components (C1) refuse them.
 */
export const RESERVED_ITEM_FIELDS: ReadonlySet<string> = new Set(["id", "type", "props"]);

/** A list item's field's name: a field's, and none of {@link RESERVED_ITEM_FIELDS}. */
const listItemFieldNameSchema = fieldNameSchema.refine((name) => !RESERVED_ITEM_FIELDS.has(name), {
  message: "A list item's field can't take this name",
  ...problemParams("own-name"),
});

/** The kinds that are the same in a list's item as on a component: each a choice (C4). */
const choiceFieldSchemas = [
  z.strictObject({ ...common, kind: z.literal("select"), options: z.array(optionSchema) }),
  z.strictObject({ ...common, kind: z.literal("toggle") }),
  z.strictObject({
    ...common,
    kind: z.literal("slider"),
    steps: z.array(optionSchema),
    widths: z.record(z.string(), z.number().nullable()).optional(),
  }),
  z.strictObject({ ...common, kind: z.literal("color"), options: z.array(optionSchema) }),
  z.strictObject({ ...common, kind: z.literal("spacing"), options: z.array(optionSchema) }),
] as const;

/**
 * A list item's field. A picture, a link and rich text (#2942, since format 29) have none of the
 * options they have on a component: nothing in an item is bound to a post, or labels a button.
 */
const listItemFieldDataSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("text"), inline: z.boolean().optional() }),
  ...choiceFieldSchemas,
  z.strictObject({ ...common, kind: z.literal("richtext") }),
  z.strictObject({ ...common, kind: z.literal("media") }),
  z.strictObject({ ...common, kind: z.literal("link") }),
]);

/** A component's field as data: its kind and what the kind needs (a select's options…). */
export const fieldDataSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("text"),
    inline: z.boolean().optional(),
    bindable: z.array(z.string()).optional(),
    /** A date, `YYYY-MM-DD` or empty (#865). */
    inputType: z.literal("date").optional(),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("richtext"),
    inline: z.boolean().optional(),
    /** Can show a field of the post it is drawn for, in a Blog's design (6.10a). */
    itemBindable: z.literal(true).optional(),
  }),
  ...choiceFieldSchemas,
  z.strictObject({
    ...common,
    kind: z.literal("box"),
    property: z.enum(["padding", "margin"]),
    sides: z.array(z.enum(BOX_SIDES)).optional(),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("slot"),
    allow: z.array(z.string()).optional(),
    accepts: z.enum(["section", "element", "layout", "child"]).optional(),
    max: z.int().positive().optional(),
    once: z.array(z.string()).optional(),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("media"),
    /** Can show the picture of the post it is drawn for, in a Blog's design (6.10a). */
    itemBindable: z.literal(true).optional(),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("link"),
    /** The text field labelling the button it opens: text with no link is a finding (#1256). */
    button: z.string().optional(),
  }),
  z.strictObject({ ...common, kind: z.literal("code") }),
  /** Some of the site's pages by id (HF-8): the menu's to leave out, others to add, or any (HF-5). */
  z.strictObject({ ...common, kind: z.literal("pages"), from: z.enum(["menu", "others", "all"]) }),
  z.strictObject({ ...common, kind: z.literal("icon") }),
  z
    .strictObject({
      ...common,
      kind: z.literal("list"),
      itemLabel: z.string(),
      fields: z.record(listItemFieldNameSchema, listItemFieldDataSchema),
      /** What a new item starts with: Add item copies them all into it. */
      defaults: z.record(z.string(), z.unknown()),
    })
    // Only for its items' fields: any other key would go into each item added, `props` included.
    .superRefine((list, ctx) => {
      for (const name of Object.keys(list.defaults)) {
        if (Object.hasOwn(list.fields, name)) continue;
        ctx.addIssue({
          code: "custom",
          message: "A list's default is for one of its items' fields",
          ...problemParams("stray-default"),
          path: ["defaults", name],
        });
      }
    }),
]);

/** See {@link fieldDataSchema}. */
export type FieldData = z.infer<typeof fieldDataSchema>;

/** A list item's field, as a list field holds it. */
export type ListItemFieldData = z.infer<typeof listItemFieldDataSchema>;

/** A field as {@link choicesOf} reads it: its kind, and a choice field's options or steps. */
type ChoiceShape = {
  readonly kind: string;
  readonly options?: readonly { readonly value: string }[];
  readonly steps?: readonly { readonly value: string }[];
};

/**
 * The values of a field with a fixed set of choices, undefined for any other: a select's, a
 * colour's or a spacing's options, a slider's steps.
 */
export function choicesOf(field: ChoiceShape): readonly string[] | undefined {
  switch (field.kind) {
    case "select":
    case "color":
    case "spacing":
      return (field.options ?? []).map((choice) => choice.value);
    case "slider":
      return (field.steps ?? []).map((choice) => choice.value);
    default:
      return undefined;
  }
}
