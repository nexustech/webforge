// The values a site's own component is drawn with (6.23, ADR 0028 point 5): the hidden view, and the
// component in it, take for granted that each is one its field may hold, so they're made so here.

import type { FieldData, StoredComponent } from "@webforge/model";
import { acceptsFieldValue } from "./field-values.js";
import { sanitizeStoredRichText } from "./rich-text-html.js";

type Values = Readonly<Record<string, unknown>>;
type ListField = Extract<FieldData, { kind: "list" }>;

const isValues = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The most items a list is drawn with: the most its field may hold. */
const ITEMS_MAX = 100;

/** The longest id an item has, as its field holds it. */
const ITEM_ID_MAX = 64;

/** `value` when `field` may hold it, or `fallback`, its default. */
const heldOr = (field: FieldData, value: unknown, fallback: unknown): unknown =>
  value !== undefined && acceptsFieldValue(field, value, { responsive: false }) ? value : fallback;

/** `items` as `field` may hold them: each with a value for each field, and an id of its own. */
function drawnItems(field: ListField, items: readonly unknown[]): readonly Values[] {
  const kept = items.filter(isValues).slice(0, ITEMS_MAX);
  // The ids there are, so one made up is never one a later item has.
  const taken = new Set(kept.map((item) => item.id));
  const used = new Set<string>();
  let made = 0;
  const idOf = ({ id }: Values): string => {
    if (typeof id === "string" && id !== "" && id.length <= ITEM_ID_MAX && !used.has(id)) return id;
    do made += 1;
    while (taken.has(`item-${made}`));
    return `item-${made}`;
  };
  return kept.map((item) => {
    const id = idOf(item);
    used.add(id);
    const values = Object.entries(field.fields).map(([name, itemField]) => [
      name,
      heldOr(itemField, Object.hasOwn(item, name) ? item[name] : undefined, field.defaults[name]),
    ]);
    return { ...Object.fromEntries(values), id };
  });
}

/**
 * What a component of `descriptor` (one `definedDescriptorSchema` takes) is drawn with, from
 * `props`, a placed element's: one value for each of its fields and nothing else, `props`' own where
 * the field may hold it, or its default. A list is taken item by item, so one bad value loses no
 * other; an item without an id, or with one an item before it has, gets one of its own, the same
 * each time, since React draws a list by them. Rich text is cleaned, as a page's is.
 */
export function drawnValues(
  { fields, defaults }: Pick<StoredComponent["descriptor"], "fields" | "defaults">,
  props: Values,
): Values {
  return Object.fromEntries(
    Object.entries(fields).map(([name, field]) => {
      const given = Object.hasOwn(props, name) ? props[name] : undefined;
      if (field.kind === "list") {
        return [
          name,
          drawnItems(field, (Array.isArray(given) ? given : defaults[name]) as readonly unknown[]),
        ];
      }
      const value = heldOr(field, given, defaults[name]);
      return [
        name,
        field.kind === "richtext" && typeof value === "string"
          ? sanitizeStoredRichText(value)
          : value,
      ];
    }),
  );
}
