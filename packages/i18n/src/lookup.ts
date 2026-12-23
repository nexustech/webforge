/** A catalogue of messages by key. */
type Catalogue = Readonly<Record<string, string>>;

/** Values substituted into `{placeholder}`s of a message. */
type MessageParams = Readonly<Record<string, string | number>>;

/**
 * A message's `{placeholder}`, its name the first group: what {@link filled} fills, and what the
 * strings check reads a message's placeholders with (`pnpm ui-strings`, #1754).
 */
export const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * The language the catalogue is written in, British English (Q8): what its plurals are chosen by,
 * and its lists joined in.
 */
export const CATALOGUE_LANGUAGE = "en-GB";

/**
 * `message` with its `{placeholder}`s replaced by `params`; one without a matching param is left
 * as is, so a missing value shows instead of silently disappearing.
 */
export function filled(message: string, params: MessageParams | undefined): string {
  if (params === undefined) {
    return message;
  }
  return message.replace(PLACEHOLDER, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** A part of a message: its words, or the name of a placeholder an element fills. */
export type MessagePart = { readonly text: string } | { readonly placeholder: string };

/**
 * `message` split at its `{placeholders}`, in order, for a message with an element inside it (a
 * link, a key) that a string can't fill: "See {link} before you visit." gives its words before, the
 * placeholder `link`, and its words after. Empty words are left out.
 */
export function partsOf(message: string): MessagePart[] {
  // Split at a pattern with a group, the group's matches come between the words: names at odd places.
  return message
    .split(PLACEHOLDER)
    .flatMap((piece, index): MessagePart[] =>
      index % 2 === 1 ? [{ placeholder: piece }] : piece === "" ? [] : [{ text: piece }],
    );
}

/**
 * The plural categories a count can fall in, as `Intl.PluralRules` names them: a plural's forms
 * are its base and one of these (`pages.one`, `pages.other`), and the strings check reads them so.
 */
export const PLURAL_CATEGORIES = ["zero", "one", "two", "few", "many", "other"] as const;

/** The catalogue's plural rules: "1 page", "2 pages". */
const RULES = new Intl.PluralRules(CATALOGUE_LANGUAGE);

/** A count as the catalogue's language writes it: "10,000". */
const NUMBERS = new Intl.NumberFormat(CATALOGUE_LANGUAGE);

/**
 * A number as the catalogue's language writes it, "10,000", as `plural` writes its `{count}`: for
 * a number beside a count in the same message (AS-1, 5.54: "1,847 of 2,000 characters").
 */
export function formatNumber(value: number): string {
  return NUMBERS.format(value);
}

/**
 * The lookups over `catalogue`, untyped: each entry point (`@webforge/i18n`, its `/components`
 * and its `/main`) declares them with its own catalogue's keys. `catalogue` holds `app.name`.
 */
export function lookups(catalogue: Catalogue) {
  // `{appName}` is the app's name, `app.name`: the one place the name is written (#450), so a
  // rename changes it there, and `productName` for the installers, and nothing else. `pnpm
  // ui-strings` refuses a message that spells the name out.
  const appName = catalogue["app.name"] ?? "";
  // A key the types allow is always there; the key itself, should one not be, shows where.
  const message = (key: string) => (catalogue[key] ?? key).replaceAll("{appName}", appName);
  const t = (key: string, params?: MessageParams) => filled(message(key), params);
  return {
    t,
    template: message,
    has: (key: string) => Object.hasOwn(catalogue, key),
    plural: (base: string, count: number, params?: MessageParams) => {
      const category = RULES.select(count);
      const key =
        PLURAL_CATEGORIES.includes(category) && Object.hasOwn(catalogue, `${base}.${category}`)
          ? `${base}.${category}`
          : `${base}.other`;
      return t(key, { ...(params ?? {}), count: formatNumber(count) });
    },
  };
}
