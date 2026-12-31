/**
 * The quote family (`catalogue/quote.tsx`): the Quote. Its words' label, `field.quote`, is shared
 * with a testimonial's.
 */
export const quote = {
  "element.quote": "Quote",
  // Read by AI apps alone, as the words are typed on the page (#1533).
  "field.quote.help":
    "Use a Quote for anything somebody said about the business, never a quotation in a Text element: its words, and who said them, are then marked as an example until they're checked.",
  "field.quoteName": "Who said it",
  "field.quoteSource": "Where from",
  "field.quoteSource.help": "Such as a book, a newspaper or their job.",
  "field.quoteStyle": "Style",
  "field.quoteStyle.line": "Line at the side",
  "field.quoteStyle.mark": "Large quotation mark",
  "starter.quoteText": "Add your quote here.",
  "starter.quoteName": "Add their name",
} as const;
