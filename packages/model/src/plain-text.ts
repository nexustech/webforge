/** The entities rich text's HTML writes: as the sanitiser leaves them. */
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  nbsp: " ",
};

/**
 * The text of rich text's `html`, as a visitor reads it: no tags, single spaces. Site Check reads
 * text with it, and the commands compare a generated text's facts with it (#1228).
 */
export function plainText(html: string): string {
  // Most values are plain already: no tags, no entities.
  if (!html.includes("<") && !html.includes("&")) return html.replace(/\s+/g, " ").trim();
  return html
    .replace(/<\/(p|li|h[1-6])>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits text into what a reader sees as characters: an emoji with its modifiers is one. */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * `text`'s characters as a reader counts them: an emoji or an accented letter made of several
 * code points is one. A name cut short is cut between them, never inside one: by
 * {@link shortened}, and by a file's name cut in the middle (#1452).
 */
export function graphemes(text: string): string[] {
  return Array.from(GRAPHEMES.segment(text), ({ segment }) => segment);
}

/**
 * `text`, shortened to `most` characters as a reader counts them, ending in "…" when it's cut:
 * never cut inside an emoji, which would leave half of it before the "…". A plan's titles (S30)
 * and Site Check's names for an element by its text (#1449) are shortened with it.
 */
export function shortened(text: string, most: number): string {
  // Most texts are short: no need to split them.
  if (text.length <= most) return text;
  const characters = graphemes(text);
  return characters.length <= most
    ? text
    : `${characters
        .slice(0, most - 1)
        .join("")
        .trimEnd()}…`;
}

/** How {@link editDistance} counts. */
export type EditDistanceOptions = {
  /**
   * Two letters swapped ("pgae" for "page") count as one change, not two (optimal string
   * alignment), as the help's search counts a typo (#1938). Off by default: the Classes field's
   * suggestions count plain changes.
   */
  readonly transpositions?: boolean;
};

/**
 * The edit distance between `a` and `b`: how many letters to add, remove or change, and with
 * `transpositions`, to swap with the next. The Classes field suggests a class by it, and the help's
 * search forgives a misspelt word by it (#1938).
 */
export function editDistance(a: string, b: string, options: EditDistanceOptions = {}): number {
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let least = Math.min(
        (previous[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      if (
        options.transpositions === true &&
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        least = Math.min(least, (before[j - 2] ?? 0) + 1);
      }
      row.push(least);
    }
    before = previous;
    previous = row;
  }
  return previous[b.length] ?? 0;
}
