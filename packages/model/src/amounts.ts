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
  /** Whether it's written with decimals, as "4.50". */
  readonly decimals: boolean;
};

/**
 * A number: thousands grouped by a comma, dot, space or apostrophe with three digits after each, or
 * none; then a comma or dot and one or two digits, its decimals.
 */
const NUMBER =
  /(?<!\d)(?:(?<grouped>[1-9]\d{0,2}(?<by>[ \u00a0\u202f'’.,])\d{3}(?:\k<by>\d{3})*)|(?<whole>\d+))(?:[.,](?<decimals>\d{1,2}))?(?!\d)/gu;

/** A currency's sign, code or short name. Not every one: a price in another is read without it. */
const CURRENCY = String.raw`(?:\p{Sc}|\b(?:GBP|USD|EUR|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|AUD|CAD|NZD|ZAR|INR|JPY)\b|(?<!\p{L})(?:kr|zł|Kč|Fr)(?!\p{L})\.?)`;
const CURRENCY_BEFORE = new RegExp(String.raw`${CURRENCY}\s?$`, "u");
const CURRENCY_AFTER = new RegExp(String.raw`^\s?${CURRENCY}`, "u");
/** What joins the two ends of a range, "£45–60" and "850 to 1,200", with a currency or without. */
const RANGE = new RegExp(String.raw`^\s*${CURRENCY}?\s*(?:[-–—]|to)\s*${CURRENCY}?\s*$`, "iu");

/** What joins two prices that share a currency, "3.50 / 4.50 €" and "£3.50 or 4.50". */
const EITHER = new RegExp(String.raw`^\s*${CURRENCY}?\s*(?:/|or)\s*${CURRENCY}?\s*$`, "iu");

/** The most characters a currency beside a number takes, its space included. */
const CURRENCY_ROOM = 6;

/** Every amount in `text`, in its order. */
function amountsIn(text: string): readonly Amount[] {
  const found: Amount[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const { grouped, whole, decimals } = match.groups ?? {};
    const start = match.index;
    let end = start + match[0].length;
    let value = Number(`${(grouped ?? whole ?? "").replace(/\D/g, "")}.${decimals ?? "0"}`);
    const after = text.slice(end, end + CURRENCY_ROOM);
    // "£2k" and "85p", but not the "p" of "9 p.m." or "9pm".
    const thousands = /^k(?!\p{L})/iu.test(after);
    const pence = /^p(?!\p{L}|\.?m)/u.test(after);
    if (thousands) value *= 1000;
    if (pence) value /= 100;
    if (thousands || pence) end += 1;
    const rest = text.slice(end, end + CURRENCY_ROOM);
    const before = text.slice(Math.max(0, start - CURRENCY_ROOM), start);
    const signed = CURRENCY_BEFORE.test(before);
    const named = CURRENCY_AFTER.test(rest);
    found.push({
      value,
      currency: pence || signed || named,
      start,
      end,
      inWord: (/\p{L}$/u.test(before) && !signed) || (/^\p{L}/u.test(rest) && !named),
      decimals: decimals !== undefined,
    });
  }
  // Both ends of a range with a currency at either. Of two prices, only if both have decimals, as
  // "£45/60 mins" gives one.
  const sharesCurrency = (first: Amount, second: Amount) => {
    const between = text.slice(first.end, second.start);
    return RANGE.test(between) || (first.decimals && second.decimals && EITHER.test(between));
  };
  return found.map((amount, at) => {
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
 * 10" is about 24, or every one in a price written without any.
 */
export function priceAmountKeys(text: string): readonly string[] {
  const amounts = amountsIn(text);
  const priced = amounts.filter(({ currency }) => currency);
  return (priced.length > 0 ? priced : amounts).map(amountKey);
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
 * What comes after a number that counts something, so it's no price. English only, and short on
 * purpose: a number it lets through is taken as given, which only matters to a made-up price that
 * comes to exactly the same.
 */
const COUNTS =
  /^\+?[\s-]?(?:%|(?:years?|weeks?|days?|hours?|minutes?|miles?|people|staff|seats?|rooms?|customers?|reviews?)\b)/i;

/**
 * The keys of the amounts `text`, someone's own words, gives: those with a currency, and every
 * other number, unless what's round it says it's something else (a date, a year, a count). When in
 * doubt it counts: a price the person gave is never marked as made up.
 */
export function givenAmountKeys(text: string): readonly string[] {
  const said = text.replace(DATE, " · ");
  return amountsIn(said).flatMap((amount) => {
    if (!amount.currency) {
      const written = said.slice(amount.start, amount.end);
      const year = YEAR.test(written) && YEAR_AFTER.test(said.slice(0, amount.start));
      if (amount.inWord || year || COUNTS.test(said.slice(amount.end))) return [];
    }
    return [amountKey(amount)];
  });
}
