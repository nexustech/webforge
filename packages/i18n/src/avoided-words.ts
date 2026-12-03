/**
 * The glossary's avoided words (`research/product/01-terminology.md`, UI rules §8.3 "One thing, one
 * name"), written once for what reads them (#1736, #1933):
 * - `pnpm ui-strings` fails one in the string catalogue, where a message has no
 *   `// words: <reason>` comment above it (`tools/src/check-ui-strings.ts`);
 * - `pnpm help-check` fails one in a help page's prose, but those `help: false` leaves out and the
 *   exceptions it lists with their reasons (`tools/src/check-help.ts`);
 * - the help's search finds a page by the glossary's word when the query has the avoided one
 *   (`searchHelp` in `@webforge/help`), so "picture" still finds what now says image.
 */
export type AvoidedWord = {
  /** The word, and its other forms, as a whole word. */
  readonly match: RegExp;
  /** What the glossary says instead, as a message reports it: "Image", or "Section, Element". */
  readonly use: string;
  /** The glossary's word or words the help's search tries in its place, in lower case. */
  readonly finds: readonly string[];
  /** Left out of the help's prose check, with the reason beside it. */
  readonly help?: false;
};

/** See {@link AvoidedWord}. */
export const AVOIDED_WORDS: readonly AvoidedWord[] = [
  { match: /\b(?:pictures?|photos?)\b/i, use: "Image", finds: ["image"] },
  { match: /\bdocuments?\b/i, use: "File", finds: ["file"] },
  { match: /\blog(?:ged|ging)?[ -]?in\b|\blogins?\b/i, use: "sign in", finds: ["sign in"] },
  {
    // "Built-in", as in Built-in themes, is the glossary's own. In the strings, "build" was the
    // export's step, now "getting … ready"; in the help's prose it is plain English for making a
    // site ("how a page is built"), so the help's check leaves it out (#1933), and the search
    // has no one word to try for it.
    match: /\bbuil(?:d|ds|ding|t)\b(?!-in)/i,
    use: "get ready",
    finds: [],
    help: false,
  },
  { match: /\bcomponents?\b/i, use: "Section, Element", finds: ["section", "element"] },
];
