/** Characters that break a line, are never seen, or change the direction of what's round them. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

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
