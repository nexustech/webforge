import {
  factDetailsIn,
  findNode,
  firstTextOf,
  itemExampleKey,
  type NodeDoc,
  shortened,
  shortHash,
} from "@webforge/model";
import { type Catalogue, isPriceField } from "@webforge/site-components/catalogue-data";
import { elementPlace, type PlacedValue } from "./fields.js";
import type { ConfirmedExamples, Finding } from "./types.js";

// The rows Site Check has for the texts in a list's items that are marked as holding an example
// (#2942), and for a section's marked prices (#3068). A row names each made-up detail in its texts,
// and a text with none by its start; *This Is Correct* clears those texts' marks and no others. A
// text with a detail isn't shown whole, so its other words are confirmed with it.

/** The most characters of an example's text a Site Check row shows (#1449). */
export const EXAMPLE_TEXT_SHOWN = 40;

/** The most details one row names. */
const NAMED_MAX = 10;

/** The most prices one row names: a small business's menu is one row, not two (#3068). */
const PRICES_MAX = 20;

/** The most items one row is about, in a list of short choices. */
const CHOICES_MAX = 5;

/** A marked text in a list's item: where it is, and what it says without its formatting. */
type MarkedInItem = {
  readonly placed: PlacedValue & { readonly item: NonNullable<PlacedValue["item"]> };
  readonly plain: string;
};

/** The marked texts of one list, in its order. */
export type MarkedInList = {
  readonly texts: MarkedInItem[];
  /** Whether each item has rows of its own, else one is about up to {@link CHOICES_MAX}. */
  readonly byItem: boolean;
  /** What the element is known by, for a row not of one card: a form field's label. */
  readonly known?: string | undefined;
};

/** The name of the mark on the text `placed` holds: a list's item's by its id, if it has one. */
export const markOf = ({ field, item }: Pick<PlacedValue, "field" | "item">): string =>
  item?.id === undefined ? field : itemExampleKey(item.list, item.id, item.field);

/**
 * A detail a row names, and what it says however it's written, to tell "£4" and "£4.00" are one: the
 * detail's key where it was found, or the text itself for one with none.
 */
type Named = NonNullable<ConfirmedExamples["named"]>[number] & { readonly key: string };

/** The first `max` of `named`, as a finding has them. */
const shown = (named: readonly Named[], max: number): NonNullable<ConfirmedExamples["named"]> =>
  named.slice(0, max).map(({ key: _, ...each }) => each);

/**
 * What `plain`, a marked text, is named by: each detail in it, or how it starts. `language` is the
 * site's, or none for a price field, where any currency's word is one (#3117).
 */
function namesOf(plain: string, language: string | undefined): Named[] {
  const details = new Map(factDetailsIn(plain, language).map(({ text, key }) => [text, key]));
  const text = shortened(plain, EXAMPLE_TEXT_SHOWN);
  return details.size > 0
    ? Array.from(details, ([written, key]) => ({ text: written, key }))
    : [{ text, words: true, key: text }];
}

/** `named` with those of `more` it doesn't have. */
function together(named: readonly Named[], more: readonly Named[]): readonly Named[] {
  const had = new Set(named.flatMap(({ text, key }) => [text, key]));
  return [...named, ...more.filter(({ text, key }) => !had.has(text) && !had.has(key))];
}

/** One row as it's filled: its texts, the items they're in, and what they're named by. */
type Row = {
  readonly texts: MarkedInItem[];
  readonly items: Set<number>;
  named: readonly Named[];
};

/**
 * The findings for `list`: its texts in order, each row as many as it has room to name. A text with
 * no room starts the next row, so it's never cleared unseen. Only one text with more details than a
 * row holds has some counted, as it has one mark for them all. `language` is the site's.
 */
export function exampleRows({ texts, byItem, known }: MarkedInList, language: string): Finding[] {
  const rows: Row[] = [];
  const itemsMax = byItem ? 1 : CHOICES_MAX;
  for (const text of texts) {
    const { index } = text.placed.item;
    const names = namesOf(text.plain, language);
    const row = rows.at(-1);
    const named = together(row?.named ?? [], names);
    if (
      row !== undefined &&
      named.length <= NAMED_MAX &&
      (row.items.has(index) || row.items.size < itemsMax)
    ) {
      row.texts.push(text);
      row.items.add(index);
      row.named = named;
    } else {
      rows.push({ texts: [text], items: new Set([index]), named: names });
    }
  }
  return rows.flatMap(({ texts: [first, ...rest], items, named }) => {
    if (first === undefined) return [];
    const { on, node, item } = first.placed;
    const marks = [first, ...rest].map(({ placed }) => markOf(placed));
    const more = named.length - NAMED_MAX;
    return [
      {
        // By every text it's about: ignored, it stays so until one of them is dealt with, and then
        // what's left is a row not ignored, so none joins an ignored one unseen. In any order, so
        // moving items within the row leaves it ignored.
        key: `${on}/${node.props.id}/${item.list}#${shortHash([...marks].sort().join("\n"))}`,
        place: elementPlace(items.size === 1 ? first.placed : { on, node }),
        ...(known === undefined ? {} : { values: { exampleText: known } }),
        examples: {
          elements: [{ nodeId: node.props.id, marks }],
          named: shown(named, NAMED_MAX),
          ...(more > 0 ? { more } : {}),
        },
      },
    ];
  });
}

/** A marked text that's a price (`isPriceMark`). */
type MarkedPrice = {
  readonly placed: Pick<PlacedValue, "on" | "node" | "field">;
  readonly plain: string;
};

/** The marked prices of one section, in its order. */
export type MarkedPrices = {
  /** The outermost element holding them, or the one there is. */
  readonly section: NodeDoc;
  readonly prices: MarkedPrice[];
};

/**
 * What `section` is known by: its own title or name, else the first text of a heading in it, as a
 * section laid out by hand has no title of its own.
 */
function knownBy(section: NodeDoc, catalogue: Catalogue): string | undefined {
  const own = firstTextOf(section.props, [
    { name: "title", kind: "text" },
    { name: "name", kind: "text" },
  ]);
  if (own !== undefined) return own;
  const heading = findNode([section], ({ type }) => type === "Heading");
  return heading === undefined
    ? undefined
    : firstTextOf(
        heading.props,
        Object.entries(catalogue.Heading?.fields ?? {}).map(([name, { kind }]) => ({ name, kind })),
      );
}

/**
 * The findings for a section's marked prices (#3068): one row naming each of them, a second only for
 * more than {@link PRICES_MAX}. An element's texts are always in one row. `language` is the site's.
 */
export function priceRows(
  { section, prices }: MarkedPrices,
  catalogue: Catalogue,
  language: string,
): Finding[] {
  const namesIn = ({ placed: { node, field }, plain }: MarkedPrice) =>
    namesOf(plain, isPriceField(catalogue[node.type], field) ? undefined : language);
  const byElement = new Map<string, MarkedPrice[]>();
  for (const price of prices) {
    const { id } = price.placed.node.props;
    byElement.set(id, [...(byElement.get(id) ?? []), price]);
  }
  const rows: { readonly elements: MarkedPrice[][]; named: readonly Named[] }[] = [];
  for (const texts of byElement.values()) {
    const names = texts.reduce<readonly Named[]>(
      (named, price) => together(named, namesIn(price)),
      [],
    );
    const row = rows.at(-1);
    const named = together(row?.named ?? [], names);
    if (row !== undefined && named.length <= PRICES_MAX) {
      row.elements.push(texts);
      row.named = named;
    } else {
      rows.push({ elements: [texts], named: names });
    }
  }
  const known = knownBy(section, catalogue);
  return rows.flatMap(({ elements: held, named }) => {
    const on = held[0]?.[0]?.placed.on;
    if (on === undefined) return [];
    const elements = held.flatMap((texts) => {
      const nodeId = texts[0]?.placed.node.props.id;
      return nodeId === undefined
        ? []
        : [{ nodeId, marks: texts.map(({ placed }) => placed.field) }];
    });
    const marks = elements.flatMap(({ nodeId, marks: own }) =>
      own.map((mark) => `${nodeId}/${mark}`),
    );
    const more = named.length - PRICES_MAX;
    return [
      {
        // By every price it's about, as a list's row is: ignored, until one of them is dealt with.
        key: `${on}/${section.props.id}/prices#${shortHash(marks.sort().join("\n"))}`,
        place: elementPlace({ on, node: section }),
        ...(known === undefined
          ? {}
          : { values: { exampleText: shortened(known, EXAMPLE_TEXT_SHOWN) } }),
        examples: {
          elements,
          named: shown(named, PRICES_MAX),
          ...(more > 0 ? { more } : {}),
        },
      },
    ];
  });
}
