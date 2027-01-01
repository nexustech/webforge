/** Characters that break a line, are never seen, or change the direction of what's round them. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * {@link UNSEEN}, but for a joiner that's part of the text, which it finds as its group: between two
 * letters, where it's spelling, as in Persian, or between two emoji it makes one of, as a cook is a
 * woman and a pan. One at either end, or beside a space, joins nothing.
 */
const UNSEEN_BUT_JOINERS =
  /((?<=[\p{L}\p{M}])[\u200C\u200D](?=[\p{L}\p{M}])|(?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]?)\u200D(?=\p{Extended_Pictographic}))|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * Every double quotation mark, and what reads as one: a sentence of Webforge's that quotes what
 * someone else wrote takes them out of it, so it can't end the quotation or seem to.
 */
export const DOUBLE_QUOTES = /["\u00AB\u00BB\u201C-\u201F\u2033\u275D\u275E\u301D-\u301F\uFF02]/g;

/**
 * `text`, which someone else wrote, as one line to show in a sentence of Webforge's: no line breaks,
 * control characters or changes of direction, trimmed, and `max` characters at most. Joiners go too,
 * so no two names look the same and differ; {@link oneLineAsSpelt} keeps them.
 */
export const oneLine = (text: string, max: number): string => cut(text, max, UNSEEN);

/**
 * {@link oneLine}, with the joiners that are part of the text: for what a person typed, shown back
 * as they spelt it, where two that look the same may differ.
 */
export const oneLineAsSpelt = (text: string, max: number): string =>
  cut(text, max, UNSEEN_BUT_JOINERS);

/** `text` on one line of `max` characters at most, a space for what `unseen` finds but its group. */
const cut = (text: string, max: number, unseen: RegExp): string =>
  text
    // What's cut off isn't read either.
    .slice(0, 10 * max)
    .replace(unseen, (_, joiner: unknown) => (typeof joiner === "string" ? joiner : " "))
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, max)
    // Half a character, where the cut went through one, and a joiner left with nothing to join.
    .toWellFormed()
    .replace(/[\u200C\u200D]?\uFFFD?$/u, "")
    .trim();
