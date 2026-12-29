import { type ExampleMarks, factDetailsIn, itemExampleOf, plainText } from "@webforge/model";

/** What may stand beside a price in a cell that gives a price and nothing else (#3068). */
const PRICE_WORDS = /\b(?:from|up to|about|each)\b/gi;

/** Whether `text` holds a price, and no other kind of detail: "Add an egg for £1". */
function pricesTheOnlyDetails(text: string): boolean {
  const details = factDetailsIn(text);
  return details.length > 0 && details.every(({ kind }) => kind === "price");
}

/** Whether `text` is a price and nothing else: "from £45", but not "£2m raised". */
function isPriceAlone(text: string): boolean {
  if (!pricesTheOnlyDetails(text)) return false;
  const rest = factDetailsIn(text).reduce(
    (left, { text: price }) => left.replace(price, " "),
    text,
  );
  return rest.replace(PRICE_WORDS, " ").trim() === "";
}

/**
 * Whether prices are all that's marked as an example on an element of `type`, whose component is
 * `component` (#3068): Site Check asks about those with the rest of their section's in one line, and
 * the canvas doesn't outline each. By what a text is for, not by what's found in it: a review that
 * mentions a price isn't one. So for a component with a price field, whatever is written there, with
 * other texts of its own that hold prices alone; and a Table's row whose marked cells are each a
 * price. `textOf` gives a field's stored text, asked for only where the answer needs it.
 */
export function onlyPricesMarked(
  type: string,
  component: { readonly prices?: readonly string[] | undefined } | undefined,
  examples: ExampleMarks | undefined,
  textOf: (field: string) => unknown,
): boolean {
  const marks = Object.keys(examples ?? {});
  if (marks.length === 0) return false;
  const prices = component?.prices ?? [];
  if (prices.length === 0 && type !== "TableRow") return false;
  return marks.every((mark) => {
    if (prices.includes(mark)) return true;
    if (itemExampleOf(mark) !== undefined) return false;
    const value = textOf(mark);
    if (typeof value !== "string") return false;
    const text = plainText(value);
    return prices.length > 0 ? pricesTheOnlyDetails(text) : isPriceAlone(text);
  });
}
