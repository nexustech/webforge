// The values a site's own component is drawn with (6.23, ADR 0028 point 5): the hidden view, and the
// component in it, take for granted that each is one its field may hold, so they're made so here.

import {
  type FieldData,
  hasLink,
  isRecord,
  itemFieldsOfKind,
  listItemValues,
  plainText,
  type StoredComponent,
  unescapeHtml,
} from "@webforge/model";
import { acceptsFieldValue, ITEM_ID_MAX, LIST_ITEMS_MAX } from "./field-values.js";
import { rememberedByText, sanitizeStoredRichText } from "./rich-text-html.js";

type Values = Readonly<Record<string, unknown>>;
type ListField = Extract<FieldData, { kind: "list" }>;

/** `value` when `field` may hold it, or `fallback`, its default. */
const heldOr = (field: FieldData, value: unknown, fallback: unknown): unknown =>
  value !== undefined && acceptsFieldValue(field, value, { responsive: false }) ? value : fallback;

/** The kinds of field a component has only a place for: `@webforge/component`'s `placed.tsx`. */
const PLACED_KINDS: ReadonlySet<FieldData["kind"]> = new Set(["richtext", "media", "link"]);

/** Rich text cleaned as a page's is, or undefined for one with nothing in it to read. */
const textToPlace = rememberedByText((given) => {
  const html = sanitizeStoredRichText(given);
  return plainText(html) === "" ? undefined : html;
});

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
  return typeof value === "string" ? textToPlace(value) : undefined;
}

/** Half of a character of two, which no address, and so no place's name, can hold. */
const HALF_CHARACTER = /\p{Surrogate}/u;

/** Whether `id` can name an item's places: an id with half a character in it can't (#2942). */
const canName = (id: unknown): id is string =>
  typeof id === "string" && id !== "" && id.length <= ITEM_ID_MAX && !HALF_CHARACTER.test(id);

/** An item of a list as it's drawn: its values, as they're stored, and its id. */
type DrawnItem = Values & { readonly id: string };

/**
 * `given`, a list's value, as `field` may hold it, or `fallback`, its default, for none: the first
 * {@link LIST_ITEMS_MAX} items, each with a value for each field, its own or the field's default,
 * and an id of its own. Every reader of what's drawn of a list goes by these, and its places are
 * named by their ids.
 */
function drawnItems(field: ListField, given: unknown, fallback: unknown): readonly DrawnItem[] {
  const items = Array.isArray(given) ? given : fallback;
  const kept = (Array.isArray(items) ? items : []).filter(isRecord).slice(0, LIST_ITEMS_MAX);
  // The ids there are, so one made up is never one a later item has.
  const taken = new Set(kept.map((item) => item.id));
  const used = new Set<string>();
  let made = 0;
  const idOf = ({ id }: Values): string => {
    if (canName(id) && !used.has(id)) return id;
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

/** A component's fields and their defaults, as its descriptor has them. */
export type DrawnFields = {
  readonly fields: Readonly<Record<string, FieldData>>;
  readonly defaults: Values;
};

/** The value of `props`' own called `name`. */
const ownValue = (props: Values, name: string): unknown =>
  Object.hasOwn(props, name) ? props[name] : undefined;

/**
 * `field`'s value `given` as a component is told it: of a kind it has only a place for, whether there
 * is one.
 */
const toldValue = (field: FieldData, given: unknown, fallback: unknown): unknown =>
  PLACED_KINDS.has(field.kind)
    ? placedValue(field, given, fallback) !== undefined
    : heldOr(field, given, fallback);

type ItemFieldsOf = Parameters<typeof itemFieldsOfKind>[0];

/**
 * Each value an element with `values` is drawn with of a field of one of `kinds`: its own, as
 * stored, and those in its lists' items, as {@link drawnItems} has them, so nothing is exported or
 * asked for that no page shows. `name` is the element's field.
 */
export function* drawnFieldValues(
  {
    fields,
    defaults,
  }: { readonly fields: Readonly<Record<string, ItemFieldsOf>>; readonly defaults: Values },
  values: Values,
  kinds: ReadonlySet<string>,
): Generator<{ readonly name: string; readonly kind: string; readonly value: unknown }> {
  for (const [name, field] of Object.entries(fields)) {
    if (kinds.has(field.kind)) yield { name, kind: field.kind, value: values[name] };
    const inItems = itemFieldsOfKind(field, kinds);
    if (inItems.length === 0) continue;
    // A list by its kind: a component's fields and its descriptor's differ by `undefined` alone.
    const items = drawnItems(field as ListField, ownValue(values, name), defaults[name]);
    for (const each of listItemValues(items, inItems)) {
      yield { name, kind: field.fields?.[each.field]?.kind ?? "", value: each.value };
    }
  }
}
/**
 * What goes in each place of an element's drawing, of a component with `fields`, by the place's name
 * as cleaned HTML has it, and the kind of field its tag holds: a field of the component's own, or
 * `list/item/field` for one in a list's item (#2942), the item by the id it's drawn with. Undefined
 * for one that's empty, and for a name that isn't a field of that kind, so a component that writes a
 * place by hand gets no more than the element's own values. Made once for an element: each value is
 * worked out once, however many places it has.
 */
export function valueByPlace(
  { fields, defaults }: DrawnFields,
  values: Values,
): (hole: string, kind: FieldData["kind"]) => unknown {
  const lists = new Map<string, ReadonlyMap<string, DrawnItem>>();
  const itemsOf = (list: string, field: ListField) => {
    const known = lists.get(list);
    if (known !== undefined) return known;
    const items = drawnItems(field, ownValue(values, list), defaults[list]);
    // By the id as a place's name has it, so a name is never decoded: a bad one would throw.
    const made = new Map(items.map((item) => [encodeURIComponent(item.id), item]));
    lists.set(list, made);
    return made;
  };
  const find = (hole: string, kind: FieldData["kind"]): unknown => {
    const [name = "", item, itemField, ...rest] = unescapeHtml(hole).split("/");
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined;
    if (item === undefined) {
      if (field?.kind !== kind) return undefined;
      return placedValue(field, ownValue(values, name), defaults[name]);
    }
    if (field?.kind !== "list" || itemField === undefined || rest.length > 0) return undefined;
    const inItem = Object.hasOwn(field.fields, itemField) ? field.fields[itemField] : undefined;
    const held = itemsOf(name, field).get(item);
    // Its default is in the item already.
    return inItem?.kind === kind ? placedValue(inItem, held?.[itemField], undefined) : undefined;
  };
  const found = new Map<string, unknown>();
  return (hole, kind) => {
    const key = `${kind}/${hole}`;
    if (!found.has(key)) found.set(key, find(hole, kind));
    return found.get(key);
  };
}

/**
 * What a component of `descriptor` (one `definedDescriptorSchema` takes) is drawn with, from
 * `props`, a placed element's: one value for each of its fields and nothing else, `props`' own where
 * the field may hold it, or its default. A list is taken item by item ({@link drawnItems}), so one
 * bad value loses no other; an item without an id its places can be named by, or with one an item
 * before it has, gets one of its own, the same each time, since React draws a list by them. Of rich
 * text, a picture and a link, in an item too, it's told only whether there is one, so changing one
 * for another draws nothing again.
 */
export function drawnValues(
  { fields, defaults }: Pick<StoredComponent["descriptor"], "fields" | "defaults">,
  props: Values,
): Values {
  return Object.fromEntries(
    Object.entries(fields).map(([name, field]) => {
      const given = ownValue(props, name);
      if (field.kind !== "list") return [name, toldValue(field, given, defaults[name])];
      const items = drawnItems(field, given, defaults[name]).map((item) => ({
        ...Object.fromEntries(
          Object.entries(field.fields).map(([each, itemField]) => [
            each,
            // A default is in the item already, and each value is one its field may hold.
            PLACED_KINDS.has(itemField.kind)
              ? toldValue(itemField, item[each], undefined)
              : item[each],
          ]),
        ),
        id: item.id,
      }));
      return [name, items];
    }),
  );
}
