// The values a site's own component is drawn with (6.23, ADR 0028 point 5): the hidden view, and the
// component in it, take for granted that each is one its field may hold, so they're made so here.

import {
  type FieldData,
  hasLink,
  isRecord,
  plainText,
  type StoredComponent,
} from "@webforge/model";
import { acceptsFieldValue, ITEM_ID_MAX, LIST_ITEMS_MAX } from "./field-values.js";
import { sanitizeStoredRichText } from "./rich-text-html.js";

type Values = Readonly<Record<string, unknown>>;
type ListField = Extract<FieldData, { kind: "list" }>;

/** `value` when `field` may hold it, or `fallback`, its default. */
const heldOr = (field: FieldData, value: unknown, fallback: unknown): unknown =>
  value !== undefined && acceptsFieldValue(field, value, { responsive: false }) ? value : fallback;

/** The kinds of field a component has only a place for: `@webforge/component`'s `placed.tsx`. */
const PLACED_KINDS: ReadonlySet<FieldData["kind"]> = new Set(["richtext", "media", "link"]);

/**
 * What goes in the place of `field`, one of a site's own component's, for a placed element's value
 * `given`: rich text, cleaned as a page's is, a picture or a link. Undefined for one that's empty,
 * and for any other kind of field. The one rule of what's empty: a component is told by it whether
 * there is one ({@link drawnValues}), and it's put in by it (`filledDrawing`).
 */
export function placedValue(field: FieldData, given: unknown, fallback: unknown): unknown {
  if (!PLACED_KINDS.has(field.kind)) return undefined;
  const value = heldOr(field, given, fallback);
  if (field.kind !== "richtext") {
    return field.kind === "link" && !hasLink(value) ? undefined : value;
  }
  const html = typeof value === "string" ? sanitizeStoredRichText(value) : "";
  return plainText(html) === "" ? undefined : html;
}

/** `items` as `field` may hold them: each with a value for each field, and an id of its own. */
function drawnItems(field: ListField, items: readonly unknown[]): readonly Values[] {
  const kept = items.filter(isRecord).slice(0, LIST_ITEMS_MAX);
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
 * each time, since React draws a list by them. Of rich text, a picture and a link it's told only
 * whether there is one, so changing one for another draws nothing again.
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
      return [
        name,
        PLACED_KINDS.has(field.kind)
          ? placedValue(field, given, defaults[name]) !== undefined
          : heldOr(field, given, defaults[name]),
      ];
    }),
  );
}
