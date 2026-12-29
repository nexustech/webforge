import { factDetailsIn, itemExampleKey, shortened, shortHash } from "@webforge/model";
import { elementPlace, type PlacedValue } from "./fields.js";
import type { ConfirmedExamples, Finding } from "./types.js";

// The rows Site Check has for the texts in a list's items that are marked as holding an example
// (#2942). A row names each made-up detail in its texts, and a text with none by its start; *This Is
// Correct* clears those texts' marks and no others. A text with a detail isn't shown whole, so its
// other words are confirmed with it.

/** The most characters of an example's text a Site Check row shows (#1449). */
export const EXAMPLE_TEXT_SHOWN = 40;

/** The most details one row names. */
const NAMED_MAX = 10;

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

type Named = NonNullable<ConfirmedExamples["named"]>[number];

/** What `plain`, a marked text, is named by: each detail in it, or how it starts. */
function namesOf(plain: string): Named[] {
  const details = [...new Set(factDetailsIn(plain).map(({ text }) => text))];
  return details.length > 0
    ? details.map((text) => ({ text }))
    : [{ text: shortened(plain, EXAMPLE_TEXT_SHOWN), words: true }];
}

/** `named` with those of `more` it doesn't have. */
const together = (named: readonly Named[], more: readonly Named[]): readonly Named[] => [
  ...named,
  ...more.filter((each) => !named.some(({ text }) => text === each.text)),
];

/** One row as it's filled: its texts, the items they're in, and what they're named by. */
type Row = {
  readonly texts: MarkedInItem[];
  readonly items: Set<number>;
  named: readonly Named[];
};

/**
 * The findings for `list`: its texts in order, each row as many as it has room to name. A text with
 * no room starts the next row, so it's never cleared unseen. Only one text with more details than a
 * row holds has some counted, as it has one mark for them all.
 */
export function exampleRows({ texts, byItem, known }: MarkedInList): Finding[] {
  const rows: Row[] = [];
  const itemsMax = byItem ? 1 : CHOICES_MAX;
  for (const text of texts) {
    const { index } = text.placed.item;
    const names = namesOf(text.plain);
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
          marks,
          named: named.slice(0, NAMED_MAX),
          ...(more > 0 ? { more } : {}),
        },
      },
    ];
  });
}
