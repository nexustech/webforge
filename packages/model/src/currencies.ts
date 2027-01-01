/**
 * How a currency is written beside an amount (#3069, #3117): by its sign, its code, a short name or
 * its word.
 */

/**
 * A currency's sign, code or short name. Not every one: a price in another is read without it. Not
 * "CAD" before a word it describes, "3 CAD drawings", nor "Fr", a Friday in "Mo–Fr 9–17".
 */
const SIGN = String.raw`(?:\p{Sc}|\b(?:GBP|USD|EUR|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|AUD|CAD(?!\s+(?:animations?|courses?|designs?|drawings?|files?|jobs?|layouts?|licen[cs]es?|models?|operators?|packages?|plans?|programs?|projects?|renders?|software|work)\b)|NZD|ZAR|INR|JPY)\b|(?<!\p{L})(?:kr|zł|Kč|quid)(?!\p{L})\.?)`;

/**
 * The currencies' words read in every language. Left out, as each is an ordinary word as well: krone,
 * Kronen, krona and crown (a dentist's), peso and pesos (a weight, in a gym or a butcher's), złote
 * and złotych ("golden"), won, real, rand and grand.
 */
const WORDS = "dollars|euros|francs|franken|kroner|kronor|rupees|zlotys|yen";

/** What comes after a word that's then a weight, or part of one: "12 pounds of brisket". */
const NOT_MONEY = String.raw`(?!\p{L})(?!\s+(?:of|in\s+weight|heavier|lighter|overweight)\b)`;

/**
 * What follows a currency's word in the singular that's a price: "a fifty pound deposit". Before
 * anything else it describes: "a 20 pound sack", "a ten dollar note".
 */
const PAYMENT = String.raw`(?=\s(?:call-?out|charge|deposit|discount|fee|gift\s(?:card|voucher)|voucher)s?\b)`;

/** The currencies' words in the singular after a number, and after "one". */
type Singular = { readonly any: string; readonly one: string };

/** How a currency's word is read beside an amount. */
export type MoneyWords = {
  /** After an amount, its space or hyphen included; `one` after an amount of one. */
  readonly after: RegExp;
  readonly afterOne: RegExp;
  /** What joins the two ends of a range, "£45–60" and "850 to 1,200", with a currency or without. */
  readonly range: RegExp;
  /** What joins two prices that share a currency, "3.50 / 4.50 €" and "£3.50 or 4.50". */
  readonly either: RegExp;
};

function moneyWords(plurals: string, { any, one }: Singular): MoneyWords {
  const word = `(?:(?:${plurals})${NOT_MONEY}${any === "" ? "" : `|${any}`})`;
  const beside = String.raw`(?:${SIGN}|[\s-]?${word})?`;
  return {
    after: new RegExp(String.raw`^[\s-]?${word}`, "iu"),
    afterOne: new RegExp(String.raw`^[\s-]?(?:${word}|(?:${one})${NOT_MONEY})`, "iu"),
    range: new RegExp(String.raw`^\s*${beside}\s*(?:[-–—]|to)\s*${SIGN}?\s*$`, "iu"),
    either: new RegExp(String.raw`^\s*${beside}\s*(?:/|or)\s*${SIGN}?\s*$`, "iu"),
  };
}

const described = (names: string) => `(?:${names})${PAYMENT}`;

/**
 * Where a text is a price by what it's for, and in what a person says, which is read generously:
 * every word is a currency's, in any language.
 */
const ANY = moneyWords(`pounds|${WORDS}`, {
  any: `(?:pound|dollar|euro)${NOT_MONEY}`,
  one: "pound|dollar|euro",
});
/** English where pounds are money: British, Irish, Australian and so on. */
const POUNDS_ENGLISH = moneyWords(`pounds|${WORDS}`, {
  any: described("pound|dollar|euro"),
  one: "pound|dollar|euro",
});
/** English where they're a weight. */
const DOLLARS_ENGLISH = moneyWords(WORDS, {
  any: described("dollar|euro"),
  one: "dollar|euro",
});
/** Another language, where "pounds" is no word, and the singular "euro" is how many write a price. */
const NOT_ENGLISH = moneyWords(WORDS, { any: `euro${NOT_MONEY}`, one: "euro" });

/**
 * English where "pounds" are a weight: American and Canadian, and English of no country, which is
 * what a new site gets on an American computer.
 */
const POUNDS_WEIGH: ReadonlySet<string> = new Set(["en", "en-us", "en-ca"]);

/** How currencies' words are read in a text in `language`, a language tag: {@link ANY} without one. */
export function moneyWordsIn(language: string | undefined): MoneyWords {
  if (language === undefined) return ANY;
  const tag = language.toLowerCase();
  if (POUNDS_WEIGH.has(tag)) return DOLLARS_ENGLISH;
  return tag.startsWith("en-") ? POUNDS_ENGLISH : NOT_ENGLISH;
}

/** A currency's sign, code or short name before an amount. */
export const SIGN_BEFORE = new RegExp(String.raw`${SIGN}\s?$`, "u");
/** One after it, but not one written against the next amount: "2026 £95", "6 £12" (#3123). */
export const SIGN_AFTER = new RegExp(String.raw`^\s?${SIGN}(?!\d)`, "u");
/** One after what's another kind of number, and so not the next amount's: "9pm CHF 15" (#3123). */
export const SIGN_AFTER_ONLY = new RegExp(String.raw`^\s?${SIGN}(?!\s?\d)`, "u");
/** What a text with a price in words has in it: without one, its words aren't read for numbers. */
export const MAY_BE_MONEY = new RegExp(
  String.raw`${SIGN}|pound|dollar|euro|${WORDS}|pence|cents|\sp(?!\p{L})`,
  "iu",
);
