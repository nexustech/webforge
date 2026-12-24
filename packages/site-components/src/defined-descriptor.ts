// The check of a site's own component as it's defined (ADR 0028, #2803): what the hidden view reads
// from its source, which someone else's code wrote, before it's kept in the site's file. Stricter
// than the file's own schema (C1), which can't change without a new site format: it takes only what
// version 1 of the contract (`@webforge/component`) offers, and every default is a value its field
// may hold.

import {
  componentDescriptorSchema,
  type FieldData,
  LOOK_FIELDS,
  UNSAFE_KEYS,
} from "@webforge/model";
import type { z } from "zod";
import { acceptsFieldValue } from "./field-values.js";

/** The options every field may have, whatever its kind. */
export const DEFINED_COMMON_OPTIONS = ["kind", "label", "help", "group"] as const;

/**
 * The kinds of field the contract offers, and each one's own options. packages/component's tests
 * hold them to its types.
 */
export const DEFINED_FIELD_OPTIONS = {
  text: ["inputType"],
  toggle: [],
  select: ["options"],
  slider: ["steps"],
  richtext: [],
  list: ["itemLabel", "fields", "defaults"],
} as const;

/** {@link DEFINED_FIELD_OPTIONS} for the fields of a list's items. */
export const DEFINED_ITEM_OPTIONS = {
  text: [],
  toggle: [],
  select: ["options"],
  slider: ["steps"],
} as const;

type Fields = Readonly<
  Record<string, FieldData | Extract<FieldData, { readonly kind: "list" }>["fields"][string]>
>;
type Values = Readonly<Record<string, unknown>>;
type Path = readonly (string | number)[];

const LOOKS: ReadonlySet<string> = new Set(LOOK_FIELDS);

/** Checks each of `fields` has a kind and options in `offered`, and a name a site can hold. */
function checkFields(
  fields: Fields,
  offered: Readonly<Record<string, readonly string[]>>,
  path: Path,
  ctx: z.RefinementCtx,
): void {
  const refuse = (message: string, ...at: Path) =>
    ctx.addIssue({ code: "custom", message, path: [...path, ...at] });
  for (const [name, field] of Object.entries(fields)) {
    if (UNSAFE_KEYS.has(name)) refuse("A site can't hold a field of this name", name);
    const options = Object.hasOwn(offered, field.kind) ? offered[field.kind] : undefined;
    if (options === undefined) {
      refuse("A component can't have a field of this kind yet", name, "kind");
      continue;
    }
    const known: readonly string[] = [...DEFINED_COMMON_OPTIONS, ...options];
    for (const option of Object.keys(field)) {
      if (!known.includes(option)) refuse("A field of this kind has no such option", name, option);
    }
  }
}

/** Checks `values` has one for each of `fields`, and that the field may hold it. */
function checkValues(fields: Fields, values: Values, path: Path, ctx: z.RefinementCtx): void {
  for (const [name, field] of Object.entries(fields)) {
    const missing = !Object.hasOwn(values, name) || values[name] === undefined;
    if (missing || !acceptsFieldValue(field, values[name], { responsive: false })) {
      ctx.addIssue({
        code: "custom",
        message: missing ? "Every field has a default" : "A default is a value its field may hold",
        path: [...path, name],
      });
    } else if (field.kind === "list") {
      // Its items are objects, or it wouldn't have been accepted, but one may leave a field out.
      (values[name] as readonly Values[]).forEach((item, index) => {
        checkValues(field.fields, item, [...path, name, index], ctx);
      });
    }
  }
}

/**
 * What a component's source may say of it (`readComponent`, in `@webforge/component/host`): the
 * descriptor the site's file keeps, and what the comment above adds. It also refuses every name a
 * theme's look goes by (`LOOK_FIELDS`), `hover` among them, so a component's own field is never
 * taken for one.
 */
export const definedDescriptorSchema = componentDescriptorSchema.superRefine(
  ({ fields, defaults }, ctx) => {
    for (const name of Object.keys(fields)) {
      if (LOOKS.has(name)) {
        ctx.addIssue({
          code: "custom",
          message: "This name is Webforge's own",
          path: ["fields", name],
        });
      }
    }
    checkFields(fields, DEFINED_FIELD_OPTIONS, ["fields"], ctx);
    checkValues(fields, defaults, ["defaults"], ctx);
    for (const [name, field] of Object.entries(fields)) {
      if (field.kind !== "list") continue;
      checkFields(field.fields, DEFINED_ITEM_OPTIONS, ["fields", name, "fields"], ctx);
      checkValues(field.fields, field.defaults, ["fields", name, "defaults"], ctx);
    }
  },
);
