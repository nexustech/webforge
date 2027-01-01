/**
 * Details in a text shaped like facts about a business (#1228, WN-3): phone numbers, email and web
 * addresses, times and days, prices and postcodes. A generated text with one that appears nowhere
 * the person gave it (what they typed, Site Settings, the site as it was) made it up, and is
 * marked as holding an example. Each detail has a key, the same however it's written ("9am" and
 * "09:00", "+44 1632 960123" and "01632 960123"), to compare with.
 */

import {
  currencyAmountKeys,
  decimalPriceKeys,
  givenAmountKeys,
  hasCurrencyBeside,
  priceAmountKeys,
  pricesIn,
} from "./amounts.js";
import type { NodeDoc } from "./documents.js";
import { isExample, itemExampleKey } from "./examples.js";
import { type ItemFieldsShape, itemFieldsOfKind, listItemValues, TEXTS } from "./list-items.js";
import { plainText } from "./plain-text.js";
import type { SiteSettings } from "./settings.js";
import type { SiteDoc } from "./site-doc.js";
import { eachElement } from "./site-elements.js";

/** A kind of detail shaped like a fact. */
type FactKind = "email" | "web" | "phone" | "price" | "time" | "day" | "postcode";

/** One detail found in a text: its kind, as written there, and its key for comparing. */
export type FactDetail = {
  readonly kind: FactKind;
  readonly text: string;
  readonly key: string;
};

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** A web address: with its scheme or `www.`, or a host on a common ending (`rosas.co.uk`). */
const WEB =
  /\b(?:https?:\/\/|www\.)[^\s<>"')]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|co\.uk|org\.uk|org|net|uk|io|shop|biz|info|ie)\b(?:\/[^\s<>"')]*)?/gi;
/** A phone number: digits, with the spaces, brackets and dashes they're written with. */
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
/** A time: `9am`, `9.30 pm`, `17:30`. */
const TIME = /\b(\d{1,2})(?:[:.](\d{2}))?\s?([ap])\.?m\.?\b|\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/gi;
/** A day of the week, in full or as written short with a capital: `Monday`, `Tue`. */
const DAY =
  /\b(?:(?:[Mm]on|[Tt]ues|[Ww]ednes|[Tt]hurs|[Ff]ri|[Ss]atur|[Ss]un)day|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)s?\b/g;
/** A UK postcode: `HT1 2AB`, `SW1A 1AA`. */
const POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/g;

/** The fewest digits a phone number has: fewer is a year, a count or a date. */
const PHONE_DIGITS_MIN = 9;

/** Whether `digits`, found by {@link PHONE}, has enough of them. */
const isPhone = (digits: string) => digits.replace(/\D/g, "").length >= PHONE_DIGITS_MIN;

/** A phone number's key: its digits, a UK one written from abroad as written at home. */
function phoneKey(number: string): string {
  const digits = number.replace(/\D/g, "");
  if (number.trim().startsWith("+44")) return `0${digits.slice(2)}`;
  if (digits.startsWith("0044")) return `0${digits.slice(4)}`;
  return digits;
}

/** A time's key: 24-hour `hh:mm`. */
function timeKey(match: RegExpMatchArray): string {
  const [, hour12, minutes12, half, hour24, minutes24] = match;
  if (hour24 !== undefined) return `${hour24.padStart(2, "0")}:${minutes24 ?? "00"}`;
  const hour = (Number(hour12) % 12) + (half?.toLowerCase() === "p" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${minutes12 ?? "00"}`;
}

/** What goes in `found`'s place while other details are looked for: as long as it, and none. */
const blank = (found: string) => "·".repeat(found.length);

/** The three-letter key of a day's name: `mon`… `sun`. */
const dayKey = (day: string) => day.slice(0, 3).toLowerCase();

/**
 * Every detail shaped like a fact in `text`, plain text, in the order of kinds above. Prices are
 * read as `language`'s words have them (#3117): every currency's word without one, as where a text
 * is a price by what it's for.
 */
export function factDetailsIn(text: string, language?: string): readonly FactDetail[] {
  const found: FactDetail[] = [];
  const add = (kind: FactKind, written: string, key: string) =>
    found.push({ kind, text: written.trim(), key: `${kind}:${key}` });
  const emails = [...text.matchAll(EMAIL)].map(([email]) => email);
  for (const email of emails) add("email", email, email.toLowerCase());
  // The rest are looked for with what's found out of the way: an email address's host isn't a web
  // address, nor its digits a phone number.
  let rest = text.replace(EMAIL, blank);
  for (const [found] of rest.matchAll(WEB)) {
    // Not the full stop or colon after it.
    const web = found.replace(/[.,:;!?]+$/, "");
    add(
      "web",
      web,
      web
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/$/, ""),
    );
  }
  rest = rest.replace(WEB, blank);
  for (const { start, end, key } of pricesIn(withoutNumbersOfOtherKinds(text), language)) {
    const price = text.slice(start, end);
    // Not the full stop after it, which may be a short name's: "40 kr."
    add("price", price.replace(/[.,]+$/, ""), key);
    rest = `${rest.slice(0, start)}${blank(price)}${rest.slice(end)}`;
  }
  for (const [phone] of rest.matchAll(PHONE)) {
    if (isPhone(phone)) add("phone", phone, phoneKey(phone));
  }
  for (const time of rest.matchAll(TIME)) add("time", time[0], timeKey(time));
  for (const [day] of rest.matchAll(DAY)) add("day", day, dayKey(day));
  for (const [postcode] of rest.matchAll(POSTCODE)) {
    add("postcode", postcode, postcode.replace(/\s/g, ""));
  }
  return found;
}

/** The keys of every detail in `texts` but the prices, which are compared as amounts. */
const detailsIn = (texts: readonly string[]): readonly string[] =>
  texts.flatMap((text) =>
    factDetailsIn(text).flatMap(({ kind, key }) => (kind === "price" ? [] : [key])),
  );

/**
 * The keys of every detail in `texts`, to compare a generated text's with ({@link detailKeysOf}).
 * An amount counts only with a currency beside it: a bare number here may be an address's or a
 * name's.
 */
export const factKeysIn = (texts: Iterable<string>): ReadonlySet<string> => {
  const all = [...texts];
  return new Set([
    ...detailsIn(all),
    ...all.flatMap((text) => currencyAmountKeys(withoutNumbersOfOtherKinds(text))),
  ]);
};

/**
 * {@link factKeysIn} of `texts`, someone's own words: every number in them that isn't clearly
 * something else is an amount they gave as well (#3069), so "Flat white 4.50" gives a price of it.
 */
export const givenKeysIn = (texts: Iterable<string>): ReadonlySet<string> => {
  const said = [...texts];
  return new Set([
    ...factKeysIn(said),
    ...said.flatMap((text) => givenAmountKeys(withoutNumbersOfOtherKinds(text))),
  ]);
};

/** What may stand between two digits of one phone number: never a sentence's end, or " - ". */
const IN_PHONE = String.raw`(?:[\s().-]|\)\s|\s\()?`;
/**
 * A phone number written as one: from abroad, with its leading 0, unbroken, or as in the US.
 * {@link PHONE} takes any run of figures, which can be a list of prices, "45 - 60 - 85 - 120", or
 * start with one, "£850. 0113 496 0071" (PR 3107's review).
 */
const WRITTEN_PHONE = new RegExp(
  String.raw`(?<![\d.,'’])(?:(?:\+|00)[1-9](?:${IN_PHONE}\d){7,13}|\(?0[1-9](?:${IN_PHONE}\d){7,9}|\d{9,}|\(?\d{3}\)?[\s.-]\d{3}[.-]\d{4})(?!\d)`,
  "g",
);

/**
 * Whether the detail `text`, found as a time, says it's one: by a colon, or by "am" or "pm" after an
 * hour there is, so not "45 pm", a price a month.
 */
const saysTime = (text: string) =>
  text.includes(":") || (/[ap]\.?m/i.test(text) && Number.parseInt(text, 10) <= 12);

/**
 * `text`, as long as it was, with what holds figures and is no amount blanked: email and web
 * addresses, phone numbers, postcodes, and times that say they are. "4.50" stays, though it may be a time too, and so does
 * whatever has a currency beside it: "£9 pm" is a price a month.
 */
function withoutNumbersOfOtherKinds(text: string): string {
  let rest = text.replace(EMAIL, blank).replace(WEB, blank).replace(POSTCODE, blank);
  for (const [kind, isOne] of [
    [TIME, saysTime],
    [WRITTEN_PHONE, () => true],
  ] as const) {
    const from = rest;
    rest = Array.from(from.matchAll(kind)).reduceRight(
      (left, { 0: found, index }) =>
        isOne(found) && !hasCurrencyBeside(from, index, index + found.length)
          ? `${left.slice(0, index)}${blank(found)}${left.slice(index + found.length)}`
          : left,
      from,
    );
  }
  return rest;
}

/** What was given, to tell a made-up detail by: its keys, as the readers here make them. */
export type GivenFacts = {
  readonly has: (key: string) => boolean;
  /** The site's language, which says how a price in words is read (#3117). */
  readonly language: string;
};

/**
 * Whether `text`, plain text, holds a detail nobody gave, so one that was made up (#1228): one with
 * no key in `given`. The one answer for what an app writes, the assistant and the quick start.
 * `price` is whether the text is a price by what it's for.
 */
export const holdsMadeUp = (text: string, price: boolean, given: GivenFacts): boolean =>
  detailKeysOf(text, price, given.language).some((keys) => !keys.some((key) => given.has(key)));

/**
 * Whether `text`, plain text, is one detail and nothing else, and was given: "£30", never "Cuts from
 * £30" (#3142). In a price field, a number by itself is one too.
 */
export function isGivenDetail(text: string, price: boolean, given: GivenFacts): boolean {
  const written = text.trim();
  const details = factDetailsIn(written, price ? undefined : given.language);
  const isWhole = details.length === 1 && details[0]?.text === written;
  const isNumber = price && /^\d[\d\s.,'’]*$/.test(written);
  return (isWhole || isNumber) && !holdsMadeUp(written, price, given);
}

/**
 * The keys to look for in what the person gave (from {@link siteFactKeys} and the others here), of
 * every detail in `text`, plain text: given if any of its keys is there. Prices are compared as
 * amounts, whatever is written round them (#3069), so "£850" is given by "850". In a price field
 * (`price`) any number is one, and "4.50" is never a time; in any other text those written as a
 * price is, in the site's `language`, and "4.50" is the time or the amount it may be (#3123). What a
 * site's text gives is what would be looked for in it, or a made-up price would vouch for the next.
 */
export function detailKeysOf(
  text: string,
  price: boolean,
  language?: string,
): readonly (readonly string[])[] {
  const details = factDetailsIn(text, price ? undefined : language).filter(
    ({ kind }) => kind !== "price",
  );
  const amounts = withoutNumbersOfOtherKinds(text);
  /** Whether the detail is a number that's compared as an amount here: "4.50". */
  const maybeTime = ({ kind, text: written }: FactDetail) => kind === "time" && !saysTime(written);
  if (!price) {
    const keys = details.map((each) =>
      maybeTime(each) ? [each.key, ...priceAmountKeys(each.text)] : [each.key],
    );
    const asTimes = new Set(keys.flat());
    return [
      ...keys,
      ...currencyAmountKeys(amounts, language).map((key) => [key]),
      ...decimalPriceKeys(amounts, language).flatMap((key) => (asTimes.has(key) ? [] : [[key]])),
    ];
  }
  return [
    ...details.flatMap((each) =>
      maybeTime(each) ||
      (each.kind === "phone" && withoutNumbersOfOtherKinds(each.text) === each.text)
        ? []
        : [[each.key]],
    ),
    ...priceAmountKeys(amounts).map((key) => [key]),
  ];
}

/** Every string in `value`, at any depth. */
function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(stringsIn);
  return [];
}

/**
 * The keys of every detail Site Settings give: the business's contact details, web address and
 * profiles as written, and its opening hours' days and times as they're stored (`tue`, `07:00`).
 * Not the style brief's (AS-1): it's how the site should look, not a fact about the business, so a
 * phone number or price written there doesn't stop an invented one being marked as an example.
 * Its amounts are for the words of a new site, whose settings the person has just given:
 * {@link siteFactKeys} leaves them out.
 */
export function settingsFactKeys(settings: SiteSettings): ReadonlySet<string> {
  const { styleBrief: _, ...general } = settings.general;
  const keys = new Set(factKeysIn(stringsIn({ ...settings, general })));
  for (const { days, opens, closes } of settings.contact.openingHours) {
    for (const day of days) keys.add(`day:${day}`);
    keys.add(`time:${opens}`);
    keys.add(`time:${closes}`);
  }
  return keys;
}

/** Whether `value` is a node, which {@link eachElement} visits on its own. */
const isNode = (value: unknown) =>
  typeof value === "object" && value !== null && "type" in value && "props" in value;

/**
 * The texts of `node` that give facts: every field's, but those marked as holding an example
 * (#1228), a list item's by its id. An example someone made up gives nothing, however often it's
 * repeated or reworded. Its slots' elements are visited on their own.
 */
function givenTextsOf(node: NodeDoc): string[] {
  const { props } = node;
  const texts: string[] = [];
  for (const [field, value] of Object.entries(props)) {
    if (field === "examples") continue;
    if (typeof value === "string") {
      if (!isExample(props, field)) texts.push(value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (isNode(item) || typeof item !== "object" || item === null) continue;
        const id = (item as { id?: unknown }).id;
        for (const [name, text] of Object.entries(item as Record<string, unknown>)) {
          const marked =
            typeof id === "string" && isExample(props, itemExampleKey(field, id, name));
          if (!marked) texts.push(...stringsIn(text));
        }
      }
    } else {
      texts.push(...stringsIn(value));
    }
  }
  return texts;
}

/** What a component says of its fields, as {@link siteFactKeys} reads it: a catalogue's entry. */
type FieldsShape = {
  readonly fields: Readonly<Record<string, ItemFieldsShape>>;
  readonly prices?: readonly string[] | undefined;
};

/**
 * The keys of the amounts `node`'s own words give (#3069), but those marked as holding an example:
 * any number in its price fields, and in its other texts those written as a price is. Only from a
 * text that could have been marked: not another setting, such as a grid's `columns: "4"` or a
 * picture's alt text, or an app could write a price there and have it count as given.
 */
function givenAmountsOf(
  { props }: NodeDoc,
  component: FieldsShape,
  language: string,
): readonly string[] {
  const written = (value: string) => {
    const amounts = withoutNumbersOfOtherKinds(plainText(value));
    return [...currencyAmountKeys(amounts, language), ...decimalPriceKeys(amounts, language)];
  };
  return Object.entries(component.fields).flatMap(([name, field]) => {
    const value = Object.hasOwn(props, name) ? props[name] : undefined;
    if (typeof value === "string") {
      if (!TEXTS.has(field.kind) || isExample(props, name)) return [];
      return component.prices?.includes(name) === true
        ? priceAmountKeys(withoutNumbersOfOtherKinds(plainText(value)))
        : written(value);
    }
    return [...listItemValues(value, itemFieldsOfKind(field, TEXTS))].flatMap((each) =>
      typeof each.value !== "string" ||
      (each.id !== undefined && isExample(props, itemExampleKey(name, each.id, each.field)))
        ? []
        : written(each.value),
    );
  });
}

/** Whether `key` is of a detail other than an amount. */
const isNoAmount = (key: string) => !key.startsWith("amount:");

/**
 * The keys of every detail the site as it is gives: its Site Settings', its pages' titles and
 * descriptions, and those written in its elements, on its pages, in its Header, Footer, shared
 * sections and Blogs' designs, but never a text marked as holding an example. What a generated
 * change to it may repeat without having made it up (#1228). `components` are the site's, by type,
 * for the amounts in their texts, which a price may repeat (#3069): a number counts there only where
 * it's a price or is written as one, unlike in what the person says ({@link givenKeysIn}). None
 * counts in Site Settings or a page's title or description: an app can write those, and they hold
 * no mark, so a price it made up there would vouch for the next.
 */
export function siteFactKeys(
  site: SiteDoc,
  components: Readonly<Record<string, FieldsShape | undefined>>,
): ReadonlySet<string> {
  const keys = new Set<string>();
  const { language } = site.settings.general;
  const add = (found: Iterable<string>) => {
    for (const key of found) keys.add(key);
  };
  add([...settingsFactKeys(site.settings)].filter(isNoAmount));
  for (const { doc: _doc, ...page } of Object.values(site.pages)) {
    add(detailsIn(stringsIn(page).map(plainText)));
  }
  eachElement(site, (node) => {
    add(detailsIn(givenTextsOf(node).map(plainText)));
    const component = Object.hasOwn(components, node.type) ? components[node.type] : undefined;
    if (component !== undefined) add(givenAmountsOf(node, component, language));
  });
  return keys;
}
