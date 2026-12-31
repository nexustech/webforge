import { CATALOGUE_LANGUAGE } from "./lookup.js";
import { plural, t } from "./translate.js";

/** How a list's last two items are joined: "A, B and C", or "A, B or C". */
type ListType = "and" | "or";

/** The catalogue's language's lists, by how they end (no comma before "and" in British English). */
const LISTS: Readonly<Record<ListType, Intl.ListFormat>> = {
  and: new Intl.ListFormat(CATALOGUE_LANGUAGE, { type: "conjunction" }),
  or: new Intl.ListFormat(CATALOGUE_LANGUAGE, { type: "disjunction" }),
};

/**
 * `items` as one list a person reads, joined as the catalogue's language joins one (#1754):
 * "“Home”, “About” and “Contact”". With `more`, the count of those left out ends it: "“Home”,
 * “About” and 3 more". Never `.join(", ")`, which `pnpm ui-strings` fails.
 *
 * @example formatList(["Claude", "Cursor"]) // "Claude and Cursor"
 */
export function formatList(
  items: readonly string[],
  { type = "and", more = 0 }: { readonly type?: ListType; readonly more?: number } = {},
): string {
  return LISTS[type].format(more > 0 ? [...items, plural("list.more", more)] : items);
}

/**
 * `names` as one list a person reads, each in quotation marks (T7): with `max`, that many of them,
 * and the count of the rest.
 *
 * @example formatNames(["Home", "About", "Contact"], { max: 2 }) // "“Home”, “About” and 1 more"
 */
export function formatNames(
  names: readonly string[],
  { max = names.length }: { readonly max?: number } = {},
): string {
  return formatList(
    names.slice(0, max).map((name) => t("history.namedItem", { name })),
    { more: Math.max(0, names.length - max) },
  );
}

/** A part of a list of things that aren't text: the index of an item, or the words between two. */
type ListPart = { readonly item: number } | { readonly words: string };

/**
 * A list of `count` things that aren't text (keys, links), as {@link formatList} would join them:
 * each item's index in order, and the words the language puts between them.
 *
 * @example listParts(2, "or") // [{ item: 0 }, { words: " or " }, { item: 1 }]
 */
export function listParts(count: number, type: ListType = "and"): ListPart[] {
  const indices = Array.from({ length: count }, (_, index) => String(index));
  return LISTS[type]
    .formatToParts(indices)
    .map((part) =>
      part.type === "element" ? { item: Number(part.value) } : { words: part.value },
    );
}

/**
 * A line of separate facts, each in words of its own: "Restaurant · 5 pages · Warm". No sentence
 * and no list, so no language joins them otherwise: one mark between them, the one place it's
 * written.
 */
export function formatFacts(facts: readonly string[]): string {
  return facts.join(" · ");
}
