/**
 * How a colour falls short of the contrast it needs, as Site Check's row and an element's colour
 * field say it (#1738): the ratio in Advanced mode only, Simple mode's words with no code (UI rules
 * §8.3). One place picks which of the shortfalls it is, so the two never disagree.
 */

/** A colour's contrast that falls short. */
export type Shortfall = {
  /** The ratio as the place shows it. */
  readonly ratio: string | number;
  /** The ratio it needs. */
  readonly needed: number;
  /** An icon or logo, which needs 3:1, not text (WCAG 1.4.11). */
  readonly graphic?: boolean | undefined;
  /** Text on a gradient, measured at its end where it's hardest to read (CT-13). */
  readonly gradient?: boolean | undefined;
  /**
   * A text or an icon that's hard to see only with the pointer on it, or in the boxes a Text colour
   * goes into (#2980); on its Background or gradient while not given.
   */
  readonly where?: "hovered" | "inBox" | undefined;
  /** By name, a theme colour that reads on both ends of the gradient, when one does. */
  readonly suggested?: string | undefined;
};

/** The ways a colour falls short, each worded on its own. */
type ShortfallKind =
  | "text"
  | "hovered"
  | "inBox"
  | "graphic"
  | "graphicHovered"
  | "graphicInBox"
  | "gradient"
  | "gradientSuggested";

/** For each kind, its words in Simple mode (none, to say nothing more) and in Advanced mode. */
export type ShortfallWords = {
  readonly [K in ShortfallKind]: {
    readonly simple: (shortfall: Shortfall) => string | undefined;
    readonly advanced: (shortfall: Shortfall) => string;
  };
};

/**
 * Which `shortfall` is: where the text or the icon is, then on a gradient, with a suggestion. An icon's
 * are kinds of their own (#3091), so every place that words one has to say where it is.
 */
function shortfallKind(shortfall: Shortfall): ShortfallKind {
  if (shortfall.graphic === true) {
    if (shortfall.where === undefined) return "graphic";
    return shortfall.where === "hovered" ? "graphicHovered" : "graphicInBox";
  }
  if (shortfall.where !== undefined) return shortfall.where;
  if (shortfall.gradient !== true) return "text";
  return shortfall.suggested === undefined ? "gradient" : "gradientSuggested";
}

/** `shortfall` in `words`, at the editor's level. */
export function shortfallWords(
  shortfall: Shortfall,
  advanced: boolean,
  words: ShortfallWords,
): string | undefined {
  const worded = words[shortfallKind(shortfall)];
  return advanced ? worded.advanced(shortfall) : worded.simple(shortfall);
}
