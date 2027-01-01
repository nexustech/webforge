/**
 * Numbers written in English words (#3117), from one to the thousands, and in other scripts' digits:
 * "two hundred", "eight hundred and fifty", "٤٥". What a price in words comes to. Other languages'
 * words aren't read.
 */

/** A number written in words: what it comes to, and where it is in the text. */
export type NumberInWords = {
  readonly value: number;
  readonly start: number;
  readonly end: number;
  /** What it starts with, before its first "hundred" or "thousand": the three of "three hundred". */
  readonly head: number;
  /** What that's counted in: 100 in "three hundred", and 1 with neither word. */
  readonly scale: number;
};

const ONES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = [
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** What each word is worth. */
const WORTH: ReadonlyMap<string, number> = new Map([
  ["a", 1],
  ...ONES.map((word, at) => [word, at + 1] as const),
  ...TEENS.map((word, at) => [word, at + 10] as const),
  ...TENS.map((word, at) => [word, (at + 2) * 10] as const),
]);

/** Ten to ninety-nine. */
const TEN_UP = `(?:(?:${TENS.join("|")})(?:[\\s-](?:${ONES.join("|")}))?|${TEENS.join("|")})`;
const UNDER_HUNDRED = `(?:${TEN_UP}|${ONES.join("|")})`;
const HUNDRED = String.raw`[\s-]hundred(?!\p{L})`;
const THOUSAND = String.raw`[\s-]thousand(?!\p{L})`;
/**
 * What finishes a number: "and fifty". Not the start of another, as in "one hundred and two
 * hundred", which are two.
 */
const REST = String.raw`\s(?:(?:and|&)\s)?${UNDER_HUNDRED}(?!\p{L}|${HUNDRED}|${THOUSAND})`;
const HUNDREDS = `(?:a|${UNDER_HUNDRED})${HUNDRED}(?:${REST})?`;
/** "Two hundred and fifty thousand", but not where "between" says they're two numbers. */
const HUNDREDS_OF = String.raw`(?<!\bbetween\s)(?:a|${UNDER_HUNDRED})${HUNDRED}\s(?:and|&)\s${UNDER_HUNDRED}`;
const THOUSANDS = String.raw`(?:${HUNDREDS_OF}|(?:a|${UNDER_HUNDRED})(?:${HUNDRED})?)${THOUSAND}(?:,?\s${HUNDREDS}|${REST})?`;
const NUMBER_WORDS = new RegExp(
  String.raw`(?<![\p{L}\d-])(?:${THOUSANDS}|${HUNDREDS}|${UNDER_HUNDRED})(?!\p{L})`,
  "giu",
);

/** The words of a number, without what joins them. */
const wordsOf = (words: string) => words.toLowerCase().split(/[^a-z]+/);

/** What `words`, one number, comes to. */
function worthOf(words: string): number {
  let total = 0;
  let group = 0;
  for (const word of wordsOf(words)) {
    if (word === "hundred") group *= 100;
    else if (word === "thousand") {
      total += group * 1000;
      group = 0;
    } else group += WORTH.get(word) ?? 0;
  }
  return total + group;
}

/** What `words`, one number, starts with, and what that's counted in. */
function headOf(words: string): Pick<NumberInWords, "head" | "scale"> {
  const all = wordsOf(words);
  const isScale = (word: string | undefined) => word === "hundred" || word === "thousand";
  const at = all.findIndex(isScale);
  if (at < 0) return { head: worthOf(words), scale: 1 };
  const past = all.findIndex((word, index) => index > at && !isScale(word));
  const scales = all.slice(at, past < 0 ? undefined : past);
  return {
    head: worthOf(all.slice(0, at).join(" ")),
    scale: scales.reduce((scale, word) => scale * (word === "hundred" ? 100 : 1000), 1),
  };
}

/** Every number written in words in `text`, in its order. */
export const numbersInWords = (text: string): readonly NumberInWords[] =>
  Array.from(text.matchAll(NUMBER_WORDS), ({ 0: words, index }) => ({
    value: worthOf(words),
    start: index,
    end: index + words.length,
    ...headOf(words),
  }));

/**
 * The pence after a price's pounds, as it's said: "four pounds fifty", "four pounds and five pence".
 * Without "pence", never after "and": that's another price, "twenty pounds and thirty pounds".
 */
const PENCE_SAID = new RegExp(
  String.raw`^\s(?:(?:and\s)?(${UNDER_HUNDRED})\s(?:pence|cents|p)|(${TEN_UP}))(?!\p{L})`,
  "iu",
);

/**
 * The pence `after`, what follows a price's pounds, says with them, and how long it is. `bare` is
 * whether it doesn't say they're pence, so what comes next may say they're something else.
 */
export function penceSaid(
  after: string,
): { readonly pence: number; readonly length: number; readonly bare: boolean } | undefined {
  const said = PENCE_SAID.exec(after);
  const words = said?.[1] ?? said?.[2];
  return said === null || words === undefined
    ? undefined
    : { pence: worthOf(words), length: said[0].length, bare: said[2] !== undefined };
}

/** A digit of a script other than Latin: Arabic's, Hindi's, full-width ones. */
const OTHER_DIGIT = /(?![0-9])[\u0660-\uffef]/gu;
const DIGIT = /^\p{Nd}$/u;

/** What the digit `char` is worth: each script's ten are in a row, from nought. */
function digitWorth(char: string): string {
  const code = char.charCodeAt(0);
  let worth = 0;
  while (worth < 9 && DIGIT.test(String.fromCharCode(code - worth - 1))) worth += 1;
  return String(worth);
}

/**
 * `text` with other scripts' digits written as ours, and the signs Arabic writes its thousands and
 * decimals with: "٤٥" is "45". As long as it was, so a place in one is the same in the other.
 */
export const withPlainDigits = (text: string): string =>
  text
    .replace(OTHER_DIGIT, (char) => (DIGIT.test(char) ? digitWorth(char) : char))
    .replace(/(?<=\d)\u066b(?=\d)/g, ".")
    .replace(/(?<=\d)\u066c(?=\d)/g, ",");
