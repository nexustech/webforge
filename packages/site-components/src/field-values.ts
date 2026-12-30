// What a component's field may hold (#667): one rule for the Edit panel, its copy and paste, list
// edits, canvas drags, and what an AI app sets (packages/commands). Without React or the catalogue's
// data, so every one of them can load it: the icon names only, not the icons.

import {
  boxValueSchema,
  colorRefSchema,
  imageValueSchema,
  type LinkValue,
  linkValueSchema,
  pageIdSchema,
} from "@webforge/model";
import { z } from "zod";
import iconNames from "./icon-names-offered.json" with { type: "json" };

/**
 * The names an icon field takes (#1251): every name Webforge has offered (#838), Lucide's now and
 * those it renamed, A to Z. `icon-names.test.ts` checks each still draws and none is missing.
 */
export const ICON_NAMES_TAKEN: readonly string[] = iconNames;

const TAKEN_ICONS: ReadonlySet<string> = new Set(ICON_NAMES_TAKEN);

/** The longest text a text, rich text or icon field takes: the Edit panel's input stops there too. */
export const MAX_TEXT_LENGTH = 20_000;

/** The most items a list field holds. */
export const LIST_ITEMS_MAX = 100;

/** A link for a sample, as nobody has chosen one: `withSampleLinks`, and a component's check. */
export const SAMPLE_LINK: LinkValue = { kind: "url", href: "https://example.com" };

/** The longest id a list's item has. */
export const ITEM_ID_MAX = 64;

/** The most pages a pages field names (HF-8): far more than a site has. */
const MAX_PAGE_IDS = 1000;

/** A choice of a select, a slider's step: its value is what the field stores. */
type OptionValue = { readonly value: string };

/**
 * What {@link fieldValueSchema} reads of a field: its kind, and the options, steps or item fields
 * the kind has. A component's field (`FieldDef`) and the catalogue's (`CatalogueField`) both are.
 */
export type FieldValueShape = {
  readonly responsive?: boolean | undefined;
  /** A text field's input: a date (#865) is `YYYY-MM-DD` or empty. */
  readonly inputType?: "date" | undefined;
} & (
  | {
      readonly kind:
        | "text"
        | "richtext"
        | "icon"
        | "toggle"
        | "box"
        | "media"
        | "link"
        | "slot"
        | "pages"
        | "code";
    }
  | { readonly kind: "select" | "spacing" | "color"; readonly options: readonly OptionValue[] }
  | { readonly kind: "slider"; readonly steps: readonly OptionValue[] }
  | { readonly kind: "list"; readonly fields: Readonly<Record<string, FieldValueShape>> }
);

/**
 * Field kinds whose values are design tokens (C4): a choice from the component's own options, a
 * step, on or off, a theme colour, a spacing size. Only these may style a component or differ per
 * device; free values (text, links, images) are content.
 */
export const TOKEN_KINDS: ReadonlySet<FieldValueShape["kind"]> = new Set([
  "select",
  "toggle",
  "slider",
  "color",
  "spacing",
  "box",
]);

/** A value set per device (F-ED-4), or one for all. */
const responsive = (schema: z.ZodType) =>
  z.union([
    schema,
    z.strictObject({
      $responsive: z.strictObject({
        desktop: schema,
        tablet: schema.optional(),
        mobile: schema.optional(),
      }),
    }),
  ]);

const optionValues = (options: readonly OptionValue[]) => {
  const [first, ...rest] = options.map((option) => option.value);
  return first === undefined ? z.never() : z.enum([first, ...rest]);
};

/**
 * What `field` may hold, as a zod schema: a select's value one of its options, a link a link, an
 * image an image… A slot holds elements (whose types its `allow` checks elsewhere), and `code`
 * none, as nothing outside the editor may write Custom Code.
 */
export function fieldValueSchema(field: FieldValueShape): z.ZodType {
  const value = ((): z.ZodType => {
    switch (field.kind) {
      case "text":
        return field.inputType === "date"
          ? z.string().regex(/^(?:\d{4}-\d{2}-\d{2})?$/)
          : z.string().max(MAX_TEXT_LENGTH);
      case "pages":
        // Page ids (HF-8), each once.
        return z
          .array(pageIdSchema)
          .max(MAX_PAGE_IDS)
          .refine((ids) => new Set(ids).size === ids.length, "Name each page once.");
      case "richtext":
        // How to link text as a person can in the link dialog (#1374): to the site's own pages by
        // id, so a link follows a page's rename, as the editor stores it.
        return z
          .string()
          .max(MAX_TEXT_LENGTH)
          .describe(
            "HTML: paragraphs, bold, italic, lists and links. Link to one of the site's pages with <a href=\"webforge:page/<pageId>\">, and to a section on it with webforge:page/<pageId>#<anchor> (the outline gives page ids, and a section's anchor); to a file in Media with webforge:file/<mediaId>; to an email address with mailto:, a phone number with tel:, and another website with https://. A link to a page by its id follows the page if it's renamed.",
          );
      case "icon":
        // One of the icons, or none (#1251): any other name would draw nothing.
        return z
          .string()
          .refine((name) => name === "" || TAKEN_ICONS.has(name), {
            error: "isn't one of Webforge's icons: the icons query lists their names",
          })
          .describe(
            "The name of one of Webforge's icons (Lucide's), such as phone or star; the icons query lists them.",
          );
      case "select":
      case "spacing":
        return optionValues(field.options);
      case "slider":
        return optionValues(field.steps);
      case "color":
        return z.union([optionValues(field.options), colorRefSchema]);
      case "toggle":
        return z.boolean();
      case "box":
        return boxValueSchema;
      case "media":
        return imageValueSchema;
      case "link":
        return linkValueSchema;
      case "slot":
        return z.array(z.unknown());
      case "code":
        return z.never();
      case "list": {
        const item = z.strictObject({
          id: z.string().min(1).max(ITEM_ID_MAX),
          ...Object.fromEntries(
            Object.entries(field.fields).map(([name, itemField]) => [
              name,
              fieldValueSchema(itemField).optional(),
            ]),
          ),
        });
        return z.array(item).max(LIST_ITEMS_MAX);
      }
    }
  })();
  return field.responsive === true ? responsive(value) : value;
}

/** Each field's schemas, one value and one per device: a field's options don't change. */
const schemas = new WeakMap<FieldValueShape, { one?: z.ZodType; perDevice?: z.ZodType }>();

/**
 * Whether `value` is something `field` may hold, by {@link fieldValueSchema}: what the Edit panel
 * changes and pastes, an item's field in a list, a canvas drag. With `responsive: false`, one
 * device's value, as the Edit panel and a drag set it; with `true`, what the document stores.
 *
 * Besides what an AI app may set: none, to take an image or an icon away, and Custom Code, which
 * only the person writes, in the editor.
 */
export function acceptsFieldValue(
  field: FieldValueShape,
  value: unknown,
  options: { readonly responsive: boolean },
): boolean {
  if (value === undefined) return field.kind === "media" || field.kind === "icon";
  if (field.kind === "code") return typeof value === "string";
  const cached = schemas.get(field) ?? {};
  schemas.set(field, cached);
  const which = options.responsive && field.responsive === true ? "perDevice" : "one";
  const schema =
    cached[which] ?? fieldValueSchema(which === "one" ? { ...field, responsive: false } : field);
  cached[which] = schema;
  return schema.safeParse(value).success;
}
