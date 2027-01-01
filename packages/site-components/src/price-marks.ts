import { type ExampleMarks, factDetailsIn, itemExampleOf, plainText } from "@webforge/model";

/** What may stand beside a price in a cell that gives a price and nothing else (#3068). */
const PRICE_WORDS = /\b(?:from|up to|about|each)\b/gi;

/** Whether `text` is a price and nothing else: "from £45", but not "£2m raised". */
function isPriceAlone(text: string, language: string | undefined): boolean {
  const details = factDetailsIn(text, language);
  if (details.length === 0 || details.some(({ kind }) => kind !== "price")) return false;
  const rest = details.reduce((left, { text: price }) => left.replace(price, " "), text);
  return rest.replace(PRICE_WORDS, " ").trim() === "";
}

/** What says which of a component's fields are for a price. */
type Priced = { readonly prices?: readonly string[] | undefined } | undefined;

/** Whether `field` of `component` is for a price, whatever it says. */
export const isPriceField = (component: Priced, field: string): boolean =>
  component?.prices?.includes(field) === true;

/**
 * Whether the text `value`, marked as an example in `mark` on an element of `type`, whose component
 * is `component`, is a price (#3068): Site Check asks about it with its section's other prices in
 * one line, which names it, and the canvas doesn't outline it. By what the text is for: whatever a
 * price field says. A priced element's other text, or a Table's cell, is one only when it's a price
 * alone, so a claim beside a price is never cleared unseen with it (PR 3107's review).
 * `language` is the site's, which says how a price in words is read (#3117).
 */
export function isPriceMark(
  type: string,
  component: Priced,
  mark: string,
  value: unknown,
  language: string | undefined,
): boolean {
  if (isPriceField(component, mark)) return true;
  if ((component?.prices ?? []).length === 0 && type !== "TableRow") return false;
  if (itemExampleOf(mark) !== undefined || typeof value !== "string") return false;
  return isPriceAlone(plainText(value), language);
}

/**
 * Whether prices are all that's marked as an example on an element ({@link isPriceMark}): the canvas
 * doesn't outline it. `textOf` gives a field's stored text, asked for only where the answer needs it.
 */
export function onlyPricesMarked(
  type: string,
  component: Priced,
  examples: ExampleMarks | undefined,
  textOf: (field: string) => unknown,
  language: string | undefined,
): boolean {
  const marks = Object.keys(examples ?? {});
  return (
    marks.length > 0 &&
    marks.every(
      (mark) =>
        isPriceField(component, mark) || isPriceMark(type, component, mark, textOf(mark), language),
    )
  );
}
