/** Characters that break a line, are never seen, or change the direction of what's round them. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * Every double quotation mark, and what reads as one: a sentence of Webforge's that quotes what
 * someone else wrote takes them out of it, so it can't end the quotation or seem to.
 */
export const DOUBLE_QUOTES = /["\u00AB\u00BB\u201C-\u201F\u2033\u275D\u275E\u301D-\u301F\uFF02]/g;

/**
 * `text`, which someone else wrote, as one line to show in a sentence of Webforge's: no line breaks,
 * control characters or changes of direction, trimmed, and `max` characters at most.
 */
export const oneLine = (text: string, max: number): string =>
  text
    // What's cut off isn't read either.
    .slice(0, 10 * max)
    .replace(UNSEEN, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, max)
    // Half a character, where the cut went through one.
    .toWellFormed()
    .replace(/\uFFFD$/u, "")
    .trim();
