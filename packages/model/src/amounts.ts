/**
 * The amounts in a text (#3069): what a price comes to, however it's written, so "850", "£850",
 * "from 850.00" and "850 kr" are one amount. The currency isn't compared. Used where a text is a
 * price by what it's for, and for the numbers a person gave, which a price may repeat.
 */

/** An amount found in a text: what it comes to, and whether a currency is written beside it. */
type Amount = {
  readonly value: number;
  readonly currency: boolean;
  /** Where it is in the text, with its `k` or `p` but not its currency. */
  readonly start: number;
  readonly end: number;
  /** Whether a letter touches it, as in "A4" or "2nd": part of a word, not a number of its own. */
  readonly inWord: boolean;
  /** How many decimals it's written with: two in "4.50". */
  readonly decimals: number;
  /** Whether what's after it says it's no price ({@link COUNTS}), with no currency to settle it. */
  readonly counts: boolean;
};

/**
 * A number: thousands grouped by a comma, dot, space or apostrophe with three digits after each, or
 * none; then a comma or dot and one or two digits, its decimals.
 */
const NUMBER =
  /(?<!\d)(?:(?<grouped>[1-9]\d{0,2}(?<by>[ \u00a0\u202f'’.,])\d{3}(?:\k<by>\d{3})*)|(?<whole>\d+))(?:[.,](?<decimals>\d{1,2}))?(?!\d)/gu;

/**
 * A currency's sign, code or short name. Not every one: a price in another is read without it. Not
 * "CAD" before a word it describes, "3 CAD drawings", nor "Fr", a Friday in "Mo–Fr 9–17".
 */
const CURRENCY = String.raw`(?:\p{Sc}|\b(?:GBP|USD|EUR|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|AUD|CAD(?!\s+(?:animations?|courses?|designs?|drawings?|files?|jobs?|layouts?|licen[cs]es?|models?|operators?|packages?|plans?|programs?|projects?|renders?|software|work)\b)|NZD|ZAR|INR|JPY)\b|(?<!\p{L})(?:kr|zł|Kč|quid)(?!\p{L})\.?)`;
const CURRENCY_BEFORE = new RegExp(String.raw`${CURRENCY}\s?$`, "u");
const CURRENCY_AFTER = new RegExp(String.raw`^\s?${CURRENCY}`, "u");
/** What joins the two ends of a range, "£45–60" and "850 to 1,200", with a currency or without. */
const RANGE = new RegExp(String.raw`^\s*${CURRENCY}?\s*(?:[-–—]|to)\s*${CURRENCY}?\s*$`, "iu");

/** What joins two prices that share a currency, "3.50 / 4.50 €" and "£3.50 or 4.50". */
const EITHER = new RegExp(String.raw`^\s*${CURRENCY}?\s*(?:/|or)\s*${CURRENCY}?\s*$`, "iu");

/** "85p" and "85 pence", but not the "p" of "9 p.m." or "9pm". */
const PENCE = /^(?:p(?!\p{L}|\.?m)|\s?pence\b)/u;
/** The least number with a "p" that's no price in pence: a video is 480p or more. */
const PENCE_MAX = 480;
/**
 * What comes after a number that counts something, measures it or says how long it takes.
 * English only, and short on purpose: a number it lets through is taken for an amount.
 */
const COUNTS =
  /^\+?[\s-]?(?:%|(?:years?|months?|weeks?|days?|nights?|hours?|hrs?|h|minutes?|mins?|miles?|people|staff|seats?|rooms?|customers?|reviews?|stars?|points?|(?:milli|centi|kilo)?(?:met(?:re|er)s?|grams?|grammes?)|(?:milli|centi)?lit(?:re|er)s?|inch(?:es)?|f(?:oo|ee)t|yards?|acres?|ounces?|pints?|gallons?|tons?|tonnes?|[mck]?m|[mc]?l|k?g|ft|oz|lbs?)\b)/i;

/** What a price is for, written against it: "85pp", "85ph" and "£850pcm" are no words. */
const PER = String.raw`(?:pp|pppn|pn|ph|pd|pw|pm|pcm|pa)(?!\p{L})`;
const LETTER_AFTER = new RegExp(String.raw`^(?!${PER})\p{L}`, "iu");
/** A unit of time in the singular, as in "250 day rate": what a price is for, not how many. */
const RATE = /^\s(?:year|month|week|day|night|hour)\b/i;

/** The most characters a currency beside a number takes, its space included. */
const CURRENCY_ROOM = 6;
/** How far after a number its currency is looked for, with the start of the word after it. */
const AFTER_ROOM = 24;

/** Whether a currency is beside what's from `start` to `end` of `text`, so it's an amount. */
export const hasCurrencyBeside = (text: string, start: number, end: number): boolean =>
  CURRENCY_BEFORE.test(text.slice(Math.max(0, start - CURRENCY_ROOM), start)) ||
  CURRENCY_AFTER.test(text.slice(end, end + AFTER_ROOM));

/** Every amount in `text`, in its order. */
function amountsIn(text: string): readonly Amount[] {
  const found: Amount[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const { grouped, whole, decimals } = match.groups ?? {};
    const start = match.index;
    let end = start + match[0].length;
    let value = Number(`${(grouped ?? whole ?? "").replace(/\D/g, "")}.${decimals ?? "0"}`);
    const after = text.slice(end, end + CURRENCY_ROOM);
    const thousands = /^k(?!\p{L})/iu.test(after);
    // Not a video's "1080p".
    const pence = value < PENCE_MAX ? PENCE.exec(after)?.[0] : undefined;
    if (thousands) value *= 1000;
    if (pence !== undefined) value /= 100;
    end += thousands ? 1 : (pence?.length ?? 0);
    const rest = text.slice(end, end + AFTER_ROOM);
    const before = text.slice(Math.max(0, start - CURRENCY_ROOM), start);
    const signed = CURRENCY_BEFORE.test(before);
    const named = CURRENCY_AFTER.test(rest);
    const currency = pence !== undefined || signed || named;
    found.push({
      value,
      currency,
      start,
      end,
      inWord: (/\p{L}$/u.test(before) && !signed) || (LETTER_AFTER.test(rest) && !named),
      decimals: decimals?.length ?? 0,
      counts: !currency && COUNTS.test(text.slice(end)),
    });
  }
  // Both ends of a range with a currency at either. Of two prices, only if both have decimals, as
  // "£45/60 mins" gives one.
  const sharesCurrency = (first: Amount, second: Amount) => {
    const between = text.slice(first.end, second.start);
    return (
      RANGE.test(between) || (first.decimals > 0 && second.decimals > 0 && EITHER.test(between))
    );
  };
  return found.map((amount, at) => {
    if (amount.counts) return amount;
    const [previous, next] = [found[at - 1], found[at + 1]];
    const withPrevious = previous?.currency === true && sharesCurrency(previous, amount);
    const withNext = next?.currency === true && sharesCurrency(amount, next);
    return withPrevious || withNext ? { ...amount, currency: true } : amount;
  });
}

/** An amount's key, the same however it's written, to compare with. */
const amountKey = ({ value }: Amount) => `amount:${value.toFixed(2)}`;

/** The keys of the amounts in `text` with a currency beside them. */
export const currencyAmountKeys = (text: string): readonly string[] =>
  amountsIn(text)
    .filter(({ currency }) => currency)
    .map(amountKey);

/**
 * The keys of the amounts in `text`, a price field's: those beside a currency, so that "£24, serves
 * 10" is about 24, or every one in a price written without any, but what it's for: the 60 minutes
 * of "85 for 60 minutes". All of them if that leaves none: "250 day rate" is a price of 250.
 */
export function priceAmountKeys(text: string): readonly string[] {
  const amounts = amountsIn(text);
  const priced = amounts.filter(({ currency }) => currency);
  const uncounted = amounts.filter(({ counts }) => !counts);
  return [priced, uncounted, amounts].find((some) => some.length > 0)?.map(amountKey) ?? [];
}

const MONTH =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
/** A date with figures in it: "2026-12-30", "30/12/2026", "30 December 2026", "Dec 30". */
const DATE = new RegExp(
  String.raw`\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}([/.])\d{1,2}\1\d{2,4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s${MONTH}\b(?:\s\d{4}\b)?|\b${MONTH}\s\d{1,2}\b(?:,?\s\d{4}\b)?`,
  "g",
);
/** What comes before a year that says it's one. */
const YEAR_AFTER = /(?:\b(?:since|in|until|established|est\.?)|©)\s*$/i;
const YEAR = /^(?:19|20)\d{2}$/;
/**
 * The amounts `text` states: those with a currency, and every other number, unless what's round it
 * says it's something else (a date, a year, a count, part of a word).
 */
function amountsSaid(text: string): readonly Amount[] {
  const said = text.replace(DATE, " · ");
  return amountsIn(said).filter(({ currency, counts, inWord, start, end }) => {
    if (currency) return true;
    const year = YEAR.test(said.slice(start, end)) && YEAR_AFTER.test(said.slice(0, start));
    return !(inWord || year || (counts && !RATE.test(said.slice(end))));
  });
}

/**
 * The keys of the amounts `text`, someone's own words, gives. When in doubt a number counts: a price
 * the person gave is never marked as made up.
 */
export const givenAmountKeys = (text: string): readonly string[] =>
  amountsSaid(text).map(amountKey);

/**
 * The keys of the amounts in `text` that are written as a price is: with a currency
 * ({@link currencyAmountKeys}), or with two
 * decimals, "Flat white 4.50". A bare whole number in a sentence, a list or a title counts something
 * as often as not ("60 edited photos"), so it's none (PR 3107's review).
 */
export const writtenPriceKeys = (text: string): readonly string[] => [
  ...currencyAmountKeys(text),
  ...amountsSaid(text)
    .filter(({ currency, decimals }) => !currency && decimals === 2)
    .map(amountKey),
];
