// A component's field as plain data (4.8): its kind and what the kind needs. The catalogue as data
// (`@webforge/site-components/catalogue-data`) describes Webforge's own components with it, and a
// site's own components (ADR 0028, C1) are stored with it, so a field is checked by one rule.
//
// Site files hold it (a component's descriptor, since format 26), so a change to its shape is a
// change to the site format: a new SITE_FORMAT_VERSION, with its migration. `components.test.ts`
// fails until the format's entry in its SHAPES says so.

import { z } from "zod";
import { BOX_SIDES } from "./box.js";

/**
 * A field's name: a letter, then letters and digits. Bindings name a collection's field by it
 * (`item.summary`), and a site's own component its fields.
 */
export const fieldNameSchema = z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/);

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
 * A list item's field's name: a field's, and never `id`, `type` or `props`, which would make an item
 * look like an element (`defineComponent` refuses them too).
 */
const listItemFieldNameSchema = fieldNameSchema.refine(
  (name) => name !== "id" && name !== "type" && name !== "props",
  { message: "A list item's field can't take this name" },
);

const listItemFieldDataSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("text"), inline: z.boolean().optional() }),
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
  ...listItemFieldDataSchema.options.slice(1),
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
  z.strictObject({
    ...common,
    kind: z.literal("list"),
    itemLabel: z.string(),
    fields: z.record(listItemFieldNameSchema, listItemFieldDataSchema),
    defaults: z.record(z.string(), z.unknown()),
  }),
]);

/** See {@link fieldDataSchema}. */
export type FieldData = z.infer<typeof fieldDataSchema>;
