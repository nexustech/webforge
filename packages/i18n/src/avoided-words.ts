/**
 * The glossary's avoided words (`research/product/01-terminology.md`, UI rules §8.3 "One thing, one
 * name"), written once for what reads them (#1736, #1933):
 * - `pnpm ui-strings` fails one in the string catalogue, where a message has no
 *   `// words: <reason>` comment above it (`tools/src/ui-strings/avoided-words.ts`);
 * - `pnpm help-check` fails one in a help page's prose, but those `help: false` leaves out and the
 *   exceptions it lists with their reasons (`tools/src/check-help.ts`);
 * - the help's search finds a page by the glossary's word when the query has the avoided one
 *   (`searchHelp` in `@webforge/help`), so "picture" still finds what now says image.
 *
 * And the everyday words of the glossary's _Avoid_ column that people search by
 * ({@link EVERYDAY_WORDS}), which no check fails, but Help and the command box find by, with the
 * avoided ones, through {@link searchVariants} (#1938, UI rules §9.5 "Search forgives").
 *
 * This file imports nothing, so the checks run on it with Node's type stripping.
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

/**
 * The words a search tries for another (UI rules §9.5, "Search forgives"; #1938): a word people
 * type, and the app's own word or words it finds.
 */
export type SearchWord = {
  /** The word people type, and its other forms, as a whole word or phrase. */
  readonly match: RegExp;
  /** The app's word or words, as the glossary has them, tried in its place, in lower case. */
  readonly finds: readonly string[];
};

/**
 * Everyday words for the app's own, which Help and the command box find by: most from the _Avoid_
 * column of the glossary (`research/product/01-terminology.md`), where a person would type the
 * word to look for the thing. Unlike the glossary's avoided words (`AVOIDED_WORDS`), nothing fails
 * one in the strings or the help: "margin" or "deploy" may be the right word in a sentence. Each
 * one's `finds` is a word the glossary uses (`tools/src/glossary-words.test.ts`), so a term the glossary drops
 * fails until its line here changes. English: another language's list goes beside its catalogue.
 */
export const EVERYDAY_WORDS: readonly SearchWord[] = [
  // Phrases before the words in them: "website address" is a web address, not a site address.
  { match: /\b(?:website|site) (?:address|url)\b|\burls?\b|\bdomains?\b/i, finds: ["web address"] },
  { match: /\b(?:colou?r scheme|colou?r palette|palette)s?\b/i, finds: ["theme", "brand colours"] },
  { match: /\b(?:remove|erase|get rid of) (?:a |the |this )?page\b/i, finds: ["delete page"] },
  { match: /\bsearch and replace\b/i, finds: ["find and replace"] },
  { match: /\b(?:dark|night) mode\b/i, finds: ["appearance"] },
  { match: /\bcustom css\b/i, finds: ["stylesheet"] },
  { match: /\b(?:embed html|raw html|html code)\b/i, finds: ["custom code"] },
  { match: /\b(?:add to cart|shopping cart|checkout|payments?)\b/i, finds: ["buy button"] },
  { match: /\b(?:master page|layout regions?)\b/i, finds: ["header"] },
  { match: /\b(?:scroll effects?|fade in|reveal)\b/i, finds: ["entrance animation"] },
  // American spellings of the glossary's British words.
  { match: /\bcolors?\b/i, finds: ["colour"] },
  { match: /\bfavorites?\b/i, finds: ["favourites"] },
  // Single words.
  { match: /\bwebsites?\b/i, finds: ["site"] },
  { match: /\bupload(?:s|ed|ing)?\b/i, finds: ["publish", "image"] },
  { match: /\b(?:deploy(?:s|ed|ing)?|go live)\b/i, finds: ["publish"] },
  { match: /\b(?:snapshots?|revisions?)\b/i, finds: ["version"] },
  { match: /\bpreferences?\b/i, finds: ["settings"] },
  { match: /\b(?:typefaces?|web ?fonts?)\b/i, finds: ["font"] },
  { match: /\b(?:comments?|annotations?)\b/i, finds: ["note"] },
  { match: /\bpadding\b/i, finds: ["space inside"] },
  { match: /\bmargins?\b/i, finds: ["space outside"] },
  { match: /\b(?:breakpoints?|viewports?|responsive)\b/i, finds: ["mobile", "tablet"] },
  { match: /\b(?:calendly|scheduler|appointments?)\b/i, finds: ["booking button"] },
  { match: /\b(?:collapsibles?|dropdowns?)\b/i, finds: ["accordion"] },
  { match: /\bspreadsheets?\b/i, finds: ["table"] },
  { match: /\b(?:validation|validate|lint)\b/i, finds: ["site check"] },
  { match: /\bassets?\b/i, finds: ["media"] },
  { match: /\bunpublished\b/i, finds: ["draft"] },
  { match: /\bstarters?\b/i, finds: ["template"] },
  { match: /\b(?:symbols?|synced|reusable)\b/i, finds: ["shared section"] },
  { match: /\b(?:inspector|properties)\b/i, finds: ["edit panel", "settings"] },
  { match: /\b(?:dom tree|navigator)\b/i, finds: ["layers"] },
  { match: /\b(?:copilot|chatbot)s?\b/i, finds: ["assistant"] },
  { match: /\b(?:mcp|connectors?|integrations?)\b/i, finds: ["ai apps"] },
];

/** The most variants of one query, so a long query full of everyday words stays quick. */
const MOST_VARIANTS = 32;

/**
 * `query` as typed, then with each avoided word (`AVOIDED_WORDS`) and everyday word
 * ({@link EVERYDAY_WORDS}) put as the app's word, each once: "picture frames" is also "image
 * frames", and "deploy site" is also "publish site". Help's search and the command box try each.
 */
export function searchVariants(query: string): readonly string[] {
  let queries = [query];
  for (const { match, finds } of [...AVOIDED_WORDS, ...EVERYDAY_WORDS]) {
    if (finds.length === 0 || !match.test(query)) continue;
    const every = new RegExp(match.source, `${match.flags.replace("g", "")}g`);
    queries = [
      ...new Set([
        ...queries,
        ...finds.flatMap((word) => queries.map((each) => each.replace(every, word))),
      ]),
    ].slice(0, MOST_VARIANTS);
  }
  return queries;
}
