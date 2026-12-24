// A site's own component (C1, ADR 0028) as data, read from its descriptor without running its code
// (point 4). Both the editor's list (`withStoredComponents`) and main's catalogue
// (`catalogueOfStored`) read it here, so the two agree on its fields and defaults.

import type { FieldData, SnapshotComponent } from "@webforge/model";
import type { Catalogue } from "./catalogue-data.js";
import { kindIn } from "./component-facts.js";
import { acceptsFieldValue } from "./field-values.js";
import { sanitizeStoredRichText } from "./rich-text-html.js";

/**
 * The options of a field only Webforge's own components set: the Style dialog's, an option group,
 * a value drawn while unset, a CSS name, and Site Settings' values or a collection's item it may
 * show. A site's own component's field has none of them.
 */
const WEBFORGE_ONLY: ReadonlySet<string> = new Set([
  "inDialog",
  "optionGroup",
  "unset",
  "alsoCalled",
  "bindable",
  "itemBindable",
]);

/** A list item's field is the same on every device: never `responsive`. */
const ITEM_LEFT_OUT: ReadonlySet<string> = new Set([...WEBFORGE_ONLY, "responsive"]);

/** `data` without the options `left` names. */
const without = (data: object, left: ReadonlySet<string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).filter(([key]) => !left.has(key)));

/** A field as a site's own component has it: without {@link WEBFORGE_ONLY}'s options. */
function storedField(data: FieldData): FieldData {
  const field = without(data, WEBFORGE_ONLY);
  if (data.kind === "list") {
    field.fields = Object.fromEntries(
      Object.entries(data.fields).map(([name, item]) => [name, without(item, ITEM_LEFT_OUT)]),
    );
  }
  // Only options were taken away, none of which a kind needs.
  return field as FieldData;
}

/** What the list and the catalogue hold of a site's own component. */
export type StoredData = {
  readonly label: string;
  readonly place: "section" | "element";
  readonly category?: string;
  readonly fields: Readonly<Record<string, FieldData>>;
  /**
   * The defaults its fields can hold, rich text cleaned: a new one starts from a field's own empty
   * value for any other.
   */
  readonly defaults: Readonly<Record<string, unknown>>;
};

/** `component`'s {@link StoredData}, from its descriptor. */
export function storedDataOf(component: SnapshotComponent): StoredData {
  const { label, place, category, fields: data, defaults } = component.descriptor;
  const fields = Object.fromEntries(
    Object.entries(data).map(([name, field]) => [name, storedField(field)]),
  );
  return {
    label,
    place,
    ...(category === undefined ? {} : { category }),
    fields,
    defaults: Object.fromEntries(
      Object.entries(defaults).flatMap(([name, value]) => {
        const field = kindIn(fields, name);
        if (
          field === undefined ||
          !acceptsFieldValue(field, value, { responsive: field.responsive === true })
        ) {
          return [];
        }
        // Rich text from the file is cleaned as a page's is when the site opens (S23).
        return [
          [
            name,
            field.kind === "richtext" && typeof value === "string"
              ? sanitizeStoredRichText(value)
              : value,
          ],
        ];
      }),
    ),
  };
}

/**
 * `catalogue` with the site's own `components` too (C1): main's catalogue of a site it reads from
 * its file, as `catalogueOf` gives the editor's list with them (`withStoredComponents`), which a
 * test checks. Each slot that accepts a place takes those of its place after its own.
 */
export function catalogueOfStored(
  catalogue: Catalogue,
  components: readonly SnapshotComponent[],
): Catalogue {
  if (components.length === 0) return catalogue;
  const added = components.map((component) => [component.type, storedDataOf(component)] as const);
  const placed = (place: string) =>
    added.filter(([, data]) => data.place === place).map(([type]) => type);
  const withSlots = Object.entries(catalogue).map(([type, component]) => {
    const fields = Object.fromEntries(
      Object.entries(component.fields).map(([name, field]) => [
        name,
        field.kind === "slot" && field.accepts !== undefined
          ? { ...field, allow: [...(field.allow ?? []), ...placed(field.accepts)] }
          : field,
      ]),
    );
    return [type, { ...component, fields }] as const;
  });
  return Object.fromEntries([...withSlots, ...added]);
}
