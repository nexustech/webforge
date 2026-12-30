/** Characters that break a line, are never seen, or change the direction of what's round them. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** A letter of a script whose words are written with joiners: never the Latin, Greek or Cyrillic. */
const JOINED = String.raw`(?![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])[\p{L}\p{M}]`;

/**
 * A character of {@link UNSEEN}, but not one that joins or parts two letters where that's spelling,
 * as in Persian's \u200C. Between Latin letters it's hidden, so "Ro\u200Csa" could pass for "Rosa".
 */
const HIDDEN = new RegExp(`(?!(?<=${JOINED})[\\u200C\\u200D](?=${JOINED}))${UNSEEN.source}`, "gu");

/**
 * Every double quotation mark, and what reads as one: a sentence of Webforge's that quotes what
 * someone else wrote takes them out of it, so it can't end the quotation or seem to.
 */
export const DOUBLE_QUOTES = /["\u00AB\u00BB\u201C-\u201F\u2033\u275D\u275E\u301D-\u301F\uFF02]/g;

/**
 * `text`, which someone else wrote, as one line to show in a sentence of Webforge's: no line breaks,
 * control characters, hidden ones or changes of direction, trimmed, and `max` characters at most.
 */
export const oneLine = (text: string, max: number): string =>
  text
    // What's cut off isn't read either.
    .slice(0, 10 * max)
    .replace(HIDDEN, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, max)
    // Half a character, where the cut went through one.
    .toWellFormed()
    .replace(/\uFFFD$/u, "")
    .trim();
