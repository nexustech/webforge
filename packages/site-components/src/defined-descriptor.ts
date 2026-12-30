// The check of a site's own component as it's defined (ADR 0028, #2803): what the hidden view reads
// from its source, which someone else's code wrote, before it's kept in the site's file. Stricter
// than the file's own schema (C1), which can't change without a new site format: it takes only what
// version 1 of the contract (`@webforge/component`) offers, and every default is a value its field
// may hold.

import {
  type ComponentProblemCode,
  componentDescriptorSchema,
  type FieldData,
  isRecord,
  type ListItemFieldData,
  LOOK_FIELDS,
  problemParams,
  RESERVED_COMPONENT_FIELDS,
  UNSAFE_KEYS,
} from "@webforge/model";
import { acceptsFieldValue } from "./field-values.js";

/** The options every field may have, whatever its kind. */
export const DEFINED_COMMON_OPTIONS = ["kind", "label", "help"] as const;

/**
 * The kinds of field the contract offers, and each one's own options. Only a design token may be in
 * the Style tab (C4), so only those kinds have a `group`: Copy Style takes what's there.
 * packages/component's tests hold them to its types.
 */
export const DEFINED_FIELD_OPTIONS = {
  text: ["inputType"],
  toggle: ["group"],
  select: ["options", "group"],
  slider: ["steps", "group"],
  richtext: [],
  media: [],
  link: [],
  list: ["itemLabel", "fields", "defaults"],
} as const;

/** The kinds with no default, as a component can't know a site's pictures or pages (#2163). */
const WITHOUT_DEFAULT: ReadonlySet<FieldData["kind"]> = new Set(["media", "link"]);

/** {@link DEFINED_FIELD_OPTIONS} for the fields of a list's items. */
export const DEFINED_ITEM_OPTIONS = {
  text: [],
  toggle: [],
  select: ["options"],
  slider: ["steps"],
  richtext: [],
  media: [],
  link: [],
} as const;

type Fields = Readonly<Record<string, FieldData | ListItemFieldData>>;
type Values = Readonly<Record<string, unknown>>;
type Path = readonly (string | number)[];
type Refuse = (problem: ComponentProblemCode, message: string, path: Path) => void;

const LOOKS: ReadonlySet<string> = new Set(LOOK_FIELDS);

/**
 * The names this check refuses for a component's own field, besides every `look…`: `contract.d.ts`
 * lists them, and packages/component's tests hold the two to each other.
 */
export const REFUSED_FIELD_NAMES: ReadonlySet<string> = new Set([
  ...RESERVED_COMPONENT_FIELDS,
  ...LOOK_FIELDS,
  ...UNSAFE_KEYS,
]);

/** Checks each of `fields` has a kind and options in `offered`, and a name a site can hold. */
function checkFields(
  fields: Fields,
  offered: Readonly<Record<string, readonly string[]>>,
  path: Path,
  refuse: Refuse,
): void {
  for (const [name, field] of Object.entries(fields)) {
    if (UNSAFE_KEYS.has(name))
      refuse("own-name", "A site can't hold a field of this name", [...path, name]);
    const options = offered[field.kind];
    if (options === undefined) {
      refuse("field-kind", "A component can't have a field of this kind yet", [
        ...path,
        name,
        "kind",
      ]);
      continue;
    }
    const known: readonly string[] = [...DEFINED_COMMON_OPTIONS, ...options];
    for (const option of Object.keys(field)) {
      if (known.includes(option)) continue;
      refuse("field-option", "A field of this kind has no such option", [...path, name, option]);
    }
  }
}

/** Whether `values` has one of its own called `name`. */
const has = (values: Values, name: string): boolean =>
  Object.hasOwn(values, name) && values[name] !== undefined;

/** The places in `items`, a list's value or something else, of those with no id: a common mistake. */
const withoutId = (items: unknown): readonly number[] =>
  Array.isArray(items)
    ? items.flatMap((item, index) => (isRecord(item) && typeof item.id !== "string" ? index : []))
    : [];

/**
 * Checks `values` has one for each of `fields`, and that the field may hold it, and none for a
 * picture or a link, which start empty.
 */
function checkValues(fields: Fields, values: Values, path: Path, refuse: Refuse): void {
  for (const [name, field] of Object.entries(fields)) {
    const unnamed = field.kind === "list" ? withoutId(values[name]) : [];
    if (WITHOUT_DEFAULT.has(field.kind)) {
      if (has(values, name))
        refuse("placed-default", "A picture or a link has no default", [...path, name]);
    } else if (!has(values, name)) {
      refuse("no-default", "Every field has a default", [...path, name]);
    } else if (unnamed.length > 0) {
      for (const index of unnamed) {
        refuse("item-id", "Each item has an id of its own", [...path, name, index]);
      }
    } else if (!acceptsFieldValue(field, values[name], { responsive: false })) {
      refuse("default-value", "A default is a value its field may hold", [...path, name]);
    } else if (field.kind === "list") {
      checkItems(field.fields, values[name] as readonly Values[], [...path, name], refuse);
    }
  }
}

/**
 * Checks what a list's value may lack and still be one its field holds: each of `items` has an id
 * of its own, and a value for each of the list's `fields` but a picture or a link, which start empty.
 */
function checkItems(fields: Fields, items: readonly Values[], path: Path, refuse: Refuse): void {
  const ids = new Set<unknown>();
  items.forEach((item, index) => {
    if (ids.has(item.id))
      refuse("item-id", "Each item has an id of its own", [...path, index, "id"]);
    ids.add(item.id);
    for (const [name, field] of Object.entries(fields)) {
      const given = has(item, name);
      if (WITHOUT_DEFAULT.has(field.kind)) {
        if (given)
          refuse("placed-default", "A picture or a link has no default", [...path, index, name]);
      } else if (!given) {
        refuse("no-default", "An item has each of its list's fields", [...path, index, name]);
      }
    }
  });
}

/**
 * What a component's source may say of it (`readComponent`, in `@webforge/component/host`): the
 * descriptor the site's file keeps, and what the comment above adds. It also refuses every name a
 * theme's look goes by (`LOOK_FIELDS`), `hover` among them, so a component's own field is never
 * taken for one.
 */
export const definedDescriptorSchema = componentDescriptorSchema.superRefine(
  ({ fields, defaults }, ctx) => {
    // The file's schema has refused it already, for its size maybe: no more work on it.
    if (ctx.issues.length > 0) return;
    const refuse: Refuse = (problem, message, path) =>
      ctx.addIssue({ code: "custom", message, ...problemParams(problem), path: [...path] });
    checkFields(fields, DEFINED_FIELD_OPTIONS, ["fields"], refuse);
    checkValues(fields, defaults, ["defaults"], refuse);
    for (const [name, field] of Object.entries(fields)) {
      const path = ["fields", name];
      if (LOOKS.has(name)) refuse("own-name", "This name is Webforge's own", path);
      if (field.kind !== "list") continue;
      checkFields(field.fields, DEFINED_ITEM_OPTIONS, [...path, "fields"], refuse);
      checkValues(field.fields, field.defaults, [...path, "defaults"], refuse);
    }
  },
);
