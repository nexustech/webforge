/**
 * The amounts in a text (#3069): what a price comes to, however it's written, so "850", "£850",
 * "from 850.00", "850 kr" and "eight hundred and fifty pounds" are one amount. The currency isn't
 * compared. Used where a text is a price by what it's for, for a price in a sentence, and for the
 * numbers a person gave, which a price may repeat.
 */

import {
  MAY_BE_MONEY,
  moneyWordsIn,
  SIGN_AFTER,
  SIGN_AFTER_ONLY,
  SIGN_BEFORE,
} from "./currencies.js";
import { type NumberInWords, numbersInWords, penceSaid, withPlainDigits } from "./number-words.js";

/** An amount found in a text: what it comes to, and whether a currency is written beside it. */
type Amount = {
  readonly value: number;
  readonly currency: boolean;
  /** Where it is in the text, with its `k` or `p` but not its currency. */
  readonly start: number;
  readonly end: number;
  /** How long the currency beside it is, before it and after: 0 for none there. */
  readonly signBefore: number;
  readonly signAfter: number;
  /** Whether it shares the currency of the amount before it or after it, having none of its own. */
  readonly shares?: "before" | "after" | undefined;
  /** The words it's written in, if it is: "two hundred" (#3117). */
  readonly words: NumberInWords | undefined;
  /** Whether a letter touches it, as in "A4" or "2nd": part of a word, not a number of its own. */
  readonly inWord: boolean;
  /** How many decimals it's written with: two in "4.50". */
  readonly decimals: number;
  /** Whether what's after it says it's no price ({@link COUNTS}), with no currency to settle it. */
  readonly counts: boolean;
};

/**
 * A number: thousands grouped by a comma, dot, space or apostrophe with three digits after each, or
 * none; then a comma or dot and one or two digits, its decimals. The 250 of "£3 250ml" is another.
 */
const NUMBER =
  /(?<!\d)(?:(?<grouped>[1-9]\d{0,2}(?<by>[ \u00a0\u202f'’.,])\d{3}(?:\k<by>\d{3})*(?!(?<=[ \u00a0\u202f]\d{3})\s?(?:[mc]?l|k?g|[mc]m|k?cal)\b))|(?<whole>\d+))(?:[.,](?<decimals>\d{1,2}))?(?!\d)/gu;

/** "85p", "85 pence" and "85 cents", but not the "p" of "9 p.m." or "9pm". */
const PENCE = /^(?:p(?!\p{L}|\.?m)|\s?(?:pence|cents)\b)/u;
/** The same after a number in words: "fifty p". */
const PENCE_AFTER_WORDS = /^\s(?:p(?!\p{L}|\.?m)|pence\b|cents\b)/iu;
/** The least number with a "p" that's no price in pence: a video is 480p or more. */
const PENCE_MAX = 480;
/**
 * What comes after a number that counts something, measures it or says how long it takes.
 * English only, and short on purpose: a number it lets through is taken for an amount.
 */
const COUNTS =
  /^\+?[\s-]?(?:%|(?:per\s?cent|years?|months?|weeks?|days?|nights?|hours?|hrs?|h|minutes?|mins?|miles?|people|staff|seats?|rooms?|customers?|reviews?|stars?|points?|(?:milli|centi|kilo)?(?:met(?:re|er)s?|grams?|grammes?)|(?:milli|centi)?lit(?:re|er)s?|inch(?:es)?|f(?:oo|ee)t|yards?|acres?|ounces?|pints?|gallons?|tons?|tonnes?|[mck]?m|[mc]?l|k?g|ft|oz|lbs?)\b)/i;

/** What a price is for, written against it: "85pp", "85ph" and "£850pcm" are no words. */
const PER = String.raw`(?:pp|pppn|pn|ph|pd|pw|pm|pcm|pa)(?!\p{L})`;
const LETTER_AFTER = new RegExp(String.raw`^(?!${PER})\p{L}`, "iu");
/** A unit of time in the singular, as in "250 day rate": what a price is for, not how many. */
const RATE = /^\s(?:year|month|week|day|night|hour)\b/i;

/**
 * A thing that's counted, straight after a number: it's no end of a range and no pence, "40 Euro – 30
 * Minuten", "ten pounds twenty guests". Beside {@link COUNTS}, in the languages sites are often in.
 * Known ones only: before any other word the number is a price, as one missed is published unseen
 * and one too many costs a click (PR 3238's review).
 */
const COUNTED =
  /^(?:\s+|-)(?:persons?|guests|adults|children|kids|students|pupils|players|coats|photos|prints|images|lessons|classes|sessions|visits|appointments|treatments|courses|dogs|cats|cupcakes|cakes|slices|bottles|glasses|portions|servings|items|pieces|places|spaces|tables|chairs|beds|bedrooms|personnes|heures|jours|nuits|semaines|mois|ans|séances|chambres|minutos|personas|horas|días|noches|semanas|meses|años|sesiones|minuti|persone|ore|giorni|uur|dagen|weken|pessoas)(?!\p{L})/u;
/**
 * The same in German, whose nouns have a capital. One in {@link COUNTED} starts the next sentence:
 * "Massages £40 – 65 Sessions last an hour".
 */
const COUNTED_IN_GERMAN =
  /^(?:\s+|-)(?:min|minuten|std|stunden|tage|nächte|wochen|monate|jahre|personen|gäste|kinder|plätze|fotos|bilder|zimmer|stück|sitzungen|termine)(?!\p{L})/iu;
/** A word that numbers what's after it, "Phase two – nine pounds". Not "for": "für 45 – 60 €". */
const NUMBERS_IT = /\b(?:phase|package|stage|step|option|level|menu|paket|menü|kurs)\s+$/iu;
/** The most such a word numbers: "Kurs 2 – 45 €", but "Yoga-Kurs 80 – 120 €" is a range. */
const NUMBERED_MAX = 10;
/** How far before a number that's looked for. */
const NUMBERS_ROOM = 16;
/**
 * How many times its start a range's end is at most, with a currency's word after the end alone:
 * "dinner for two – ninety pounds". Not with its sign, "5 – 60 €", which is as often a range.
 */
const SPACED_RANGE_MAX = 5;

/** The most characters a currency beside a number takes, its space included. */
const CURRENCY_ROOM = 6;
/** How far after a number its currency is looked for, with the start of the word after it. */
const AFTER_ROOM = 32;

/** Whether what's after `end` in `text` says the number there counts something. */
function isCounted(text: string, end: number): boolean {
  const after = text.slice(end, end + AFTER_ROOM);
  return COUNTS.test(after) || COUNTED.test(after) || COUNTED_IN_GERMAN.test(after);
}

/** What's just before `start` in `text`, where a currency would be. */
const beforeIn = (text: string, start: number) =>
  text.slice(Math.max(0, start - CURRENCY_ROOM), start);

/**
 * Whether what's from `start` to `end` of `text`, which may be a time or a phone number, has a
 * currency of its own beside it, so it's an amount: not the next amount's, "9pm CHF 15" (#3123).
 */
export const hasCurrencyBeside = (text: string, start: number, end: number): boolean =>
  SIGN_BEFORE.test(beforeIn(text, start)) ||
  SIGN_AFTER_ONLY.test(text.slice(end, end + AFTER_ROOM));

/** A number as it's found in a text, before what's round it is read. */
type Found = Pick<Amount, "value" | "start" | "end" | "decimals" | "words">;

/** Every number in `text`, in figures, its decimals with it. */
const numbersInFigures = (text: string): readonly Found[] =>
  Array.from(text.matchAll(NUMBER), ({ 0: number, index, groups = {} }) => {
    const { grouped, whole, decimals } = groups;
    return {
      value: Number(`${(grouped ?? whole ?? "").replace(/\D/g, "")}.${decimals ?? "0"}`),
      start: index,
      end: index + number.length,
      decimals: decimals?.length ?? 0,
      words: undefined,
    };
  });

/** The amount `number` is in `text`, by what's beside it there. */
function amountOf(text: string, number: Found, language: string | undefined): Amount {
  const { start, words } = number;
  let { value, end, decimals } = number;
  const beside = text.slice(end, end + CURRENCY_ROOM);
  if (words === undefined && /^k(?!\p{L})/iu.test(beside)) {
    value *= 1000;
    end += 1;
  }
  // Not a video's "1080p".
  const pence =
    value < PENCE_MAX
      ? (words === undefined ? PENCE : PENCE_AFTER_WORDS).exec(beside)?.[0]
      : undefined;
  if (pence !== undefined) {
    value /= 100;
    end += pence.length;
  }
  const before = beforeIn(text, start);
  const signBefore = SIGN_BEFORE.exec(before)?.[0].length ?? 0;
  const rest = text.slice(end, end + AFTER_ROOM);
  const money = moneyWordsIn(language);
  const word = (value === 1 ? money.afterOne : money.after).exec(rest)?.[0].length ?? 0;
  let signAfter = word || (SIGN_AFTER.exec(rest)?.[0].length ?? 0);
  const currency = pence !== undefined || signBefore > 0 || signAfter > 0;
  const said =
    words !== undefined && word > 0
      ? penceSaid(text.slice(end + word, end + word + AFTER_ROOM))
      : undefined;
  const afterSaid = end + word + (said?.length ?? 0);
  // Not the twenty of "ten pounds twenty guests", or of "ten pounds twenty pounds".
  const isPence =
    said?.bare !== true ||
    !(
      isCounted(text, afterSaid) || money.after.test(text.slice(afterSaid, afterSaid + AFTER_ROOM))
    );
  if (said !== undefined && isPence) {
    // "Four pounds fifty": its currency is within it.
    value += said.pence / 100;
    decimals = 2;
    end += word + said.length;
    signAfter = 0;
  }
  return {
    value,
    currency,
    start,
    end,
    signBefore,
    signAfter,
    words,
    inWord:
      (/\p{L}$/u.test(before) && signBefore === 0) || (LETTER_AFTER.test(rest) && signAfter === 0),
    decimals,
    counts: !currency && COUNTS.test(text.slice(end)),
  };
}

/** What joins two numbers in words that are counted in the same: "two to three hundred". */
const TO_WORDS = /^(?:\sto\s|[-–—])$/iu;

/**
 * `number`, counted in what `next` is where that's said once for both: the two of "two to three
 * hundred pounds" is two hundred. Not the fifty of "fifty to two hundred".
 */
function scaledAs(text: string, number: Found, next: Found | undefined): Found {
  const [first, second] = [number.words, next?.words];
  return first?.scale === 1 &&
    second !== undefined &&
    first.value < second.head &&
    TO_WORDS.test(text.slice(first.end, second.start))
    ? { ...number, value: first.value * second.scale }
    : number;
}

/** What's between the two ends of a range whose dash has spaces round it. */
const SPACED_DASH = /\s[-–—]\s+$/u;
const DASH = /[-–—]\s*$/u;

/**
 * Whether `first` and `second`, with a range's dash or "to" between them and a currency at one, are
 * its two ends: "£45–60", "850 to 1,200 €". They are unless what's round them, where the dash has
 * spaces or it's a "to", says that one is another number: "40 Euro – 30 Minuten", "Kurs 2 – 45 €".
 */
function isRange(text: string, first: Amount, second: Amount): boolean {
  const between = text.slice(first.end, second.start);
  const isSpaced = SPACED_DASH.test(between);
  if (DASH.test(between) && !isSpaced) return true;
  if (!second.currency && isCounted(text, second.end)) return false;
  if (!isSpaced || first.currency) return true;
  const before = text.slice(Math.max(0, first.start - NUMBERS_ROOM), first.start);
  const isSigned = SIGN_AFTER.test(text.slice(second.end, second.end + AFTER_ROOM));
  const isWide = !isSigned && second.value > first.value * SPACED_RANGE_MAX;
  return !isWide && !(first.value <= NUMBERED_MAX && NUMBERS_IT.test(before));
}

/**
 * Every amount in `written`, in its order, its currencies' words read as `language` has them
 * (`moneyWordsIn`). Numbers in words are among them where there may be a currency beside one, and
 * `bare` ones too where asked.
 */
function amountsIn(
  written: string,
  language: string | undefined,
  { bare }: { readonly bare: boolean },
): readonly Amount[] {
  const text = withPlainDigits(written);
  const inWords = bare || MAY_BE_MONEY.test(text) ? numbersInWords(text) : [];
  const numbers = [
    ...numbersInFigures(text),
    ...inWords.map((words) => ({
      value: words.value,
      start: words.start,
      end: words.end,
      decimals: 0,
      words,
    })),
  ];
  const found = numbers
    .toSorted((a, b) => a.start - b.start)
    .map((number, at, all) => scaledAs(text, number, all[at + 1]))
    .map((number) => amountOf(text, number, language))
    // Not the "fifty" of "four pounds fifty" again.
    .filter(({ start }, at, all) =>
      all.slice(Math.max(0, at - 1), at).every(({ end }) => end <= start),
    );
  const { range, either } = moneyWordsIn(language);
  // Both ends of a range with a currency at either. Of two prices, only if both have decimals, as
  // "£45/60 mins" gives one. Never one in figures and one in words: "two – £45".
  const sharesCurrency = (first: Amount, second: Amount) => {
    if ((first.words === undefined) !== (second.words === undefined)) return false;
    const between = text.slice(first.end, second.start);
    return (
      (range.test(between) && isRange(text, first, second)) ||
      (first.decimals > 0 && second.decimals > 0 && either.test(between))
    );
  };
  return found.map((amount, at) => {
    if (amount.counts || amount.currency) return amount;
    const [previous, next] = [found[at - 1], found[at + 1]];
    const withPrevious = previous?.currency === true && sharesCurrency(previous, amount);
    const withNext = next?.currency === true && sharesCurrency(amount, next);
    if (withPrevious) return { ...amount, currency: true, shares: "before" };
    return withNext ? { ...amount, currency: true, shares: "after" } : amount;
  });
}

/** An amount's key, the same however it's written, to compare with. */
const amountKey = ({ value }: Amount) => `amount:${value.toFixed(2)}`;

/** A price as it's written in a text, its currency with it, and its key: both ends' of a range. */
type WrittenPrice = { readonly start: number; readonly end: number; readonly key: string };

/**
 * The prices in `text` as they're written, each whole: "two hundred pounds", "850 €", and a range as
 * one, "£45–60". Those with a currency, which a text in `language` may say in words.
 */
export function pricesIn(text: string, language?: string): readonly WrittenPrice[] {
  const prices: WrittenPrice[] = [];
  let sharesNext = false;
  for (const amount of amountsIn(text, language, { bare: false })) {
    if (!amount.currency) continue;
    const previous = prices.at(-1);
    const from = amount.start - amount.signBefore;
    // "45 CHF 60 CHF": the sign before the second is the first's.
    const isFree = previous === undefined || from >= previous.end;
    const start = isFree ? from : amount.start;
    const hasOwnBefore = isFree && amount.signBefore > 0;
    const end = amount.end + (hasOwnBefore ? 0 : amount.signAfter);
    const key = amount.value.toFixed(2);
    if (previous !== undefined && (sharesNext || amount.shares === "before")) {
      prices.splice(-1, 1, { start: previous.start, end, key: `${previous.key}-${key}` });
    } else prices.push({ start, end, key });
    sharesNext = amount.shares === "after";
  }
  return prices;
}

/** The keys of the amounts in `text`, a text in `language`, with a currency beside them. */
export const currencyAmountKeys = (text: string, language?: string): readonly string[] =>
  amountsIn(text, language, { bare: false })
    .filter(({ currency }) => currency)
    .map(amountKey);

/** What may stand beside a number in words that's a price by itself: "from two hundred each". */
const ALONE =
  /^(?:[\s.,–—-]|\b(?:from|up to|to|about|only|just|each|(?:per|a) (?:person|head|hour|day|night|week|month|year))\b)*$/iu;

/**
 * The keys of the amounts in `text`, a price field's: those beside a currency, so that "£24, serves
 * 10" is about 24, or every one in a price written without any, but what it's for: the 60 minutes
 * of "85 for 60 minutes". All of them if that leaves none: "250 day rate" is a price of 250. A
 * number in words without a currency only where nothing else is said: not "One price for all".
 */
export function priceAmountKeys(text: string): readonly string[] {
  const all = amountsIn(text, undefined, { bare: true });
  const isBareWords = ({ words, currency }: Amount) => words !== undefined && !currency;
  const rest = all
    .filter(isBareWords)
    .reduceRight((left, { start, end }) => `${left.slice(0, start)} ${left.slice(end)}`, text);
  const isAlone = ALONE.test(rest);
  const amounts = all.filter((amount) => isAlone || !isBareWords(amount));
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
/** The least number in words that's an amount without a currency: "our two chairs" gives none. */
const WORDS_MIN = 20;

/**
 * The amounts in `text` that may be prices without a currency: every number, unless what's round it
 * says it's something else (a date, a year, a count, part of a word).
 */
function bareAmountsIn(
  text: string,
  language: string | undefined,
  { words: bare }: { readonly words: boolean },
) {
  const said = text.replace(DATE, " · ");
  return amountsIn(said, language, { bare }).filter(
    ({ value, currency, counts, inWord, words, start, end }) => {
      if (currency) return false;
      if (words !== undefined) return bare && value >= WORDS_MIN && !counts;
      const year = YEAR.test(said.slice(start, end)) && YEAR_AFTER.test(said.slice(0, start));
      return !(inWord || year || (counts && !RATE.test(said.slice(end))));
    },
  );
}

/**
 * The keys of the amounts `text`, someone's own words, gives. When in doubt a number counts: a price
 * the person gave is never marked as made up.
 */
export const givenAmountKeys = (text: string): readonly string[] => [
  ...currencyAmountKeys(text),
  ...bareAmountsIn(text, undefined, { words: true }).map(amountKey),
];

/**
 * The keys of the amounts in `text`, a text in `language`, that have no currency and are written as
 * a price is, with two decimals: "Flat white 4.50". A bare whole number in a sentence, a list or a
 * title counts something as often as not ("60 edited photos"), so it's none (PR 3107's review).
 */
export const decimalPriceKeys = (text: string, language?: string): readonly string[] =>
  bareAmountsIn(text, language, { words: false })
    .filter(({ decimals }) => decimals === 2)
    .map(amountKey);
