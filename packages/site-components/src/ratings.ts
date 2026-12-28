/** The most stars a rating has (#1532). */
export const MOST_STARS = 5;

/**
 * The rating `value`, a stored rating field's, stands for: none for *None*, or for anything that
 * isn't one. React-free, as Site Check and the commands read it too.
 */
export function ratingOf(value: unknown): number | undefined {
  const rating = typeof value === "string" ? Number(value) : Number.NaN;
  return rating >= 1 && rating <= MOST_STARS ? rating : undefined;
}

/**
 * `rating` as `language` writes a number: "4,9" in German, and a whole one without a decimal. As
 * stored when there is no language, or one the browser or Node doesn't know.
 */
export function ratingText(rating: number, language: string | undefined): string {
  if (language === undefined) return String(rating);
  try {
    return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(rating);
  } catch {
    return String(rating);
  }
}
