import { type Ground, type Oklch, SHADE_STEPS, type ThemeTokens } from "@webforge/model";
import {
  contrastRatio,
  drawnColor,
  laidOver,
  oklchToSrgb,
  resolveColorRef,
  rgbToOklch,
  shownColors,
  toLab,
} from "./colors.js";

// What the names in a `Ground` look like in a theme (#3026, ADR 0031). The components say what is
// behind a text, by name (`textDownTo` in `@webforge/site-components`); only the theme knows the
// colours, which of its sections it stripes and what it fills a card with.

/** Whether the theme stripes the page: every second section on another colour (2.13d). */
export const isStriped = (tokens: Pick<ThemeTokens, "sections">): boolean =>
  tokens.sections.rhythm === "alternating";

/** The colours seen behind something, and the palette what's drawn on them takes its own from. */
export type SeenBehind = {
  readonly palette: "colors" | "inverse";
  /** One; on a gradient (CT-13), those at its ends, each of which text on it has to read on. */
  readonly colours: readonly Oklch[];
};

const OTHER = { colors: "inverse", inverse: "colors" } as const;

/** The page's surface `ground` is, where the theme's stylesheet gives it another than its own. */
function surfaceOf(theme: ThemeTokens, { on, surface }: Ground): string {
  if (surface === undefined || surface === "section") return on;
  const striped = isStriped(theme);
  if (surface === "stripe") return striped ? "base-200" : on;
  // A flat card is on the second surface; on a stripe, which is that, on the first.
  const flat = theme.cards.style === "flat" && !(surface === "stripedCard" && striped);
  return flat ? "base-200" : "base-100";
}

/** `over` at `opacity` (0–1) on `under`, as a browser draws it. */
function seenThrough(over: Oklch, under: Oklch, opacity: number): Oklch {
  const { r, g, b } = laidOver(oklchToSrgb(over), opacity, oklchToSrgb(under));
  return rgbToOklch(r * 255, g * 255, b * 255);
}

/**
 * The colours seen where `ground` is in `theme`, in the page's `palette` or a Reversed section's:
 * its own, laid over what shows through it. None where that can't be known: a picture, or one of the
 * person's colours the theme no longer has.
 */
function groundColours(
  theme: ThemeTokens,
  ground: Ground,
  palette: SeenBehind["palette"],
): readonly Oklch[] | undefined {
  const { to, behind } = ground;
  const ends = [surfaceOf(theme, ground), ...(to === undefined ? [] : [to])];
  const seen: Oklch[] = [];
  for (const end of ends) {
    const own = resolveColorRef(theme, end, "ground", palette);
    if (own === undefined) return undefined;
    if (own.opacity === 1) {
      seen.push(own.color);
      continue;
    }
    if (behind === "picture") return undefined;
    const under =
      typeof behind === "object"
        ? groundColours(theme, behind, palette)
        : [shownColors(theme, behind === "otherPalette" ? OTHER[palette] : palette)["base-100"]];
    if (under === undefined) return undefined;
    seen.push(...under.map((each) => seenThrough(own.color, each, own.opacity)));
  }
  return seen;
}

/** What `ground` shows, for {@link contrastOn}; none where {@link groundColours} knows none. */
export function seenBehind(
  theme: ThemeTokens,
  ground: Ground,
  palette: SeenBehind["palette"],
): SeenBehind | undefined {
  const colours = groundColours(theme, ground, palette);
  return colours === undefined ? undefined : { palette, colours };
}

/**
 * The contrast of `color` (at `opacity`) on what's `behind` it (#670): on a gradient, the lower of
 * its two ends', where the text is hardest to read (CT-13).
 */
export const contrastOn = ({ colours }: Pick<SeenBehind, "colours">, color: Oklch, opacity = 1) =>
  Math.min(...colours.map((each) => contrastRatio(color, each, opacity)));

/** Of the places something is drawn in, what's behind it where `color` is hardest to read. */
export const hardestBehind = (
  places: readonly [SeenBehind, ...SeenBehind[]],
  color: Oklch,
  opacity?: number,
): SeenBehind =>
  places.reduce((worst, each) =>
    contrastOn(each, color, opacity) < contrastOn(worst, color, opacity) ? each : worst,
  );

/**
 * How far apart in OKLab two colours can be and still look the same, for a button's edge (#3015). Not
 * a contrast: a theme keeps its colours about as light as each other, so two that look nothing alike
 * have next to none. Measured on every curated theme.
 */
export const SAME_COLOUR = 0.1;

/**
 * Whether a button filled with `fill` is lost on `ground` (#3015): somewhere on the two, their colours
 * are less than {@link SAME_COLOUR} apart, as a screen draws them. A gradient is every colour between
 * its ends, through OKLab, as browsers draw it; a see-through colour is what's seen there. No where
 * either can't be known.
 */
export function looksSame(
  theme: ThemeTokens,
  fill: Ground,
  ground: Ground,
  palette: SeenBehind["palette"],
): boolean {
  const [filled, under] = [fill, ground].map((each) =>
    seenBehind(theme, each, palette)?.colours.map((colour) => pointOf(drawnColor(colour))),
  );
  if (filled === undefined || under === undefined) return false;
  const lines = pairsOf(under);
  return pairsOf(filled)
    .flatMap(alongLine)
    .some((point) => lines.some((line) => distanceTo(line, point) < SAME_COLOUR));
}

/** A colour's place in OKLab, where a distance is how different two look. */
type Point = readonly [number, number, number];
type Line = readonly [Point, Point];

const pointOf = (colour: Oklch): Point => {
  const { l, a, b } = toLab(colour);
  return [l, a, b];
};

/** The lines between `points`, each with every one after it; one colour is a line to itself. */
const pairsOf = (points: readonly Point[]): readonly Line[] =>
  points.length === 1
    ? points.map((point) => [point, point])
    : points.flatMap((from, at) => points.slice(at + 1).map((to): Line => [from, to]));

const mixed = ([from, to]: Line, share: number): Point => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
];

/** Points along a line close enough together that none between them matters. */
const alongLine = (line: Line): readonly Point[] =>
  line[0] === line[1] ? [line[0]] : Array.from({ length: 33 }, (_, at) => mixed(line, at / 32));

/** How far `point` is from the nearest point of a line. */
function distanceTo(line: Line, point: Point): number {
  const [from, to] = line;
  const along = to.map((each, at) => each - (from[at] ?? 0));
  const length = along.reduce((sum, each) => sum + each * each, 0);
  const share = along.reduce(
    (sum, each, at) => sum + each * ((point[at] ?? 0) - (from[at] ?? 0)),
    0,
  );
  const nearest = mixed(line, length === 0 ? 0 : Math.min(1, Math.max(0, share / length)));
  return Math.hypot(...point.map((each, at) => each - (nearest[at] ?? 0)));
}

/**
 * The theme's text colours, in the order {@link readableTextColour} prefers them: Text, then
 * Brand, Accent and Second accent, each plain and then by shade, as the colour field offers them.
 */
const TEXT_CANDIDATES: readonly string[] = [
  "base-content",
  ...(["primary", "secondary", "accent"] as const).flatMap((role) => [
    role,
    ...SHADE_STEPS.map((step) => `${role}-${step}`),
  ]),
];

/**
 * A theme text colour, as a colour ref, that reads on every colour `behind` it at `needed`
 * (ADR 0009, decision 4): Text if it does, else the one that reads best; none when none does.
 * What the warning and Site Check suggest for text on a gradient (CT-13).
 */
export function readableTextColour(
  theme: ThemeTokens,
  behind: SeenBehind,
  needed: number,
): string | undefined {
  let best: { readonly ref: string; readonly ratio: number } | undefined;
  for (const ref of TEXT_CANDIDATES) {
    const shown = resolveColorRef(theme, ref, "mark", behind.palette);
    if (shown === undefined) continue;
    const ratio = contrastOn(behind, shown.color);
    if (ratio < needed) continue;
    if (ref === "base-content") return ref;
    if (best === undefined || ratio > best.ratio) best = { ref, ratio };
  }
  return best?.ref;
}
