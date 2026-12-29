import { isRecord } from "./is-record.js";
import { plainText } from "./plain-text.js";

// A list field's items, read one way (#2942): what's in them is a field's value as any other is, so
// whatever looks for a picture, a link or a text in an element's fields looks here too.

/** A field as these read it: its kind, and a list's own fields. */
export type ItemFieldsShape = {
  readonly kind: string;
  readonly fields?: Readonly<Record<string, { readonly kind: string }>>;
};

/** The kinds of field that hold a picture, for {@link itemFieldsOfKind}. */
export const PICTURES: ReadonlySet<string> = new Set(["media"]);

/** The kinds of field that hold rich text, for {@link itemFieldsOfKind}. */
export const RICH_TEXT: ReadonlySet<string> = new Set(["richtext"]);

/** The kinds of field that hold words, plain or rich, for {@link itemFieldsOfKind}. */
export const TEXTS: ReadonlySet<string> = new Set(["text", "richtext"]);

/** A field of a list's item, and where the item is, so what's found in one can be told from another's. */
export type ItemPlace = {
  /** The element's field that holds the list. */
  readonly list: string;
  /** The item's place in it, and its id, if it has one no item before it has. */
  readonly index: number;
  readonly id: string | undefined;
  /** The item's field. */
  readonly field: string;
};

/** One value in a list's item: which item's, and which of its fields'. */
export type ListItemValue = {
  /** The item's place in the list, as stored. */
  readonly index: number;
  /** The item's id, by {@link itemIds}: a file the editor didn't write may have none, or one twice. */
  readonly id: string | undefined;
  readonly field: string;
  readonly value: unknown;
};

/** The names of the fields of `field`'s items of one of `kinds`: none unless it's a list. */
export function itemFieldsOfKind(field: ItemFieldsShape, kinds: ReadonlySet<string>): string[] {
  if (field.kind !== "list" || field.fields === undefined) return [];
  return Object.entries(field.fields)
    .filter(([, { kind }]) => kinds.has(kind))
    .map(([name]) => name);
}

/**
 * What tells a list's items apart, asked of each in turn: an item's id, if it has one that no item
 * before it has. What's looked for by an id is the first item with it, never a later one.
 */
export function itemIds(): (item: Readonly<Record<string, unknown>>) => string | undefined {
  const seen = new Set<string>();
  return ({ id }) => {
    if (typeof id !== "string" || seen.has(id)) return undefined;
    seen.add(id);
    return id;
  };
}

/**
 * What a list's `item` is known by, in its row and where a message names it: the first text it has
 * with something in it, of its `fields` in their order, without its formatting. Undefined for none.
 */
export function firstTextOf(
  item: Readonly<Record<string, unknown>>,
  fields: readonly { readonly name: string; readonly kind: string }[],
): string | undefined {
  for (const { name, kind } of fields) {
    const value = Object.hasOwn(item, name) ? item[name] : undefined;
    if (typeof value !== "string" || !TEXTS.has(kind)) continue;
    const text = (kind === "richtext" ? plainText(value) : value).trim();
    if (text !== "") return text;
  }
  return undefined;
}

/**
 * Each value `list`, a list field's as it's stored, has in the item fields `names`: item by item,
 * those of an item in `names`' order. A field an item has no value for is left out, and so is
 * anything in the list that's no item.
 */
export function* listItemValues(
  list: unknown,
  names: readonly string[],
): Generator<ListItemValue, void, undefined> {
  if (names.length === 0 || !Array.isArray(list)) return;
  const idOf = itemIds();
  for (const [index, item] of list.entries()) {
    if (!isRecord(item)) continue;
    const id = idOf(item);
    for (const field of names) {
      const value = Object.hasOwn(item, field) ? item[field] : undefined;
      if (value !== undefined) yield { index, id, field, value };
    }
  }
}

/**
 * `list` with each value {@link listItemValues} finds as `change` makes it. Only what changes is
 * new: `list` itself, and each item, when nothing in it does.
 */
export function mapListItemValues(
  list: unknown,
  names: readonly string[],
  change: (each: ListItemValue) => unknown,
): unknown {
  let changed: unknown[] | undefined;
  for (const each of listItemValues(list, names)) {
    const next = change(each);
    if (next === each.value) continue;
    changed ??= [...(list as readonly unknown[])];
    changed[each.index] = {
      ...(changed[each.index] as Readonly<Record<string, unknown>>),
      [each.field]: next,
    };
  }
  return changed ?? list;
}
