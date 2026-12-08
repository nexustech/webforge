import {
  COLOR_ROLES,
  type ColorRole,
  type Oklch,
  oklchSchema,
  type ThemeTokens,
} from "@webforge/model";
import { z } from "zod";
import { hexOf, inverseColors } from "./colors.js";
import {
  type ContrastIssue,
  type ContrastPair,
  contrastIssues,
  nearestReadable,
} from "./contrast.js";

/** The most pairs a theme change's answer lists (AS-6): a palette chosen badly can fail dozens. */
export const MOST_CONTRAST_PAIRS = 20;

const paletteSchema = z.enum(["colors", "inverse"]);
const roleSchema = z.enum(COLOR_ROLES);
/** A fix's key: the palette and the colour it changes, `colors.primary` or `inverse.base-100`. */
const fixKeySchema = z
  .string()
  .regex(new RegExp(`^(colors|inverse)\\.(${COLOR_ROLES.join("|")})$`));
const someColors = z.partialRecord(roleSchema, oklchSchema);

/**
 * What a theme change tells an AI about contrast (AS-6, #2110): the pairs of the theme's colours
 * below WCAG AA once it's made, as Site Check's contrast rule finds them (`contrastIssues`), those
 * the change made first, at most {@link MOST_CONTRAST_PAIRS} of them; and for each colour to
 * change, the nearest shade that reads with all its pairs, as the tokens to send.
 */
export const themeContrastSchema = z.strictObject({
  /** How many pairs fail, listed or not. */
  total: z.number().int().min(1),
  pairs: z
    .array(
      z.strictObject({
        palette: paletteSchema,
        background: roleSchema,
        foreground: roleSchema,
        ratio: z.number(),
        required: z.number(),
        /** Whether this change made it fail: it read before. */
        new: z.boolean(),
        /** The key in `fixes` of the colour to change, when a lightness of it reads. */
        fix: fixKeySchema.optional(),
      }),
    )
    .min(1)
    .max(MOST_CONTRAST_PAIRS),
  /** More pairs fail than are listed. */
  more: z.literal(true).optional(),
  /** Each colour's shade that reads, by its key, with the tokens that set it. */
  fixes: z.record(
    fixKeySchema,
    z.strictObject({
      color: oklchSchema,
      hex: z.string().regex(/^#[0-9a-f]{6}$/),
      tokens: z.union([
        z.strictObject({ colors: someColors }),
        z.strictObject({ inverse: someColors }),
      ]),
    }),
  ),
});

/** See {@link themeContrastSchema}. */
export type ThemeContrast = z.infer<typeof themeContrastSchema>;

type Palette = ContrastIssue["palette"];

const colorsOf = (tokens: ThemeTokens, palette: Palette) =>
  palette === "colors" ? tokens.colors : inverseColors(tokens);

const keyOf = (pair: ContrastPair) => `${pair.palette}/${pair.background}/${pair.foreground}`;

/**
 * The colour of `issue`'s pair to change: the one the change set, where it set just one of them,
 * else the text's, as the Theme tab suggests a shade for the colour it shows.
 */
function colourToFix(before: ThemeTokens, after: ThemeTokens, issue: ContrastIssue): ColorRole {
  const was = colorsOf(before, issue.palette);
  const now = colorsOf(after, issue.palette);
  const changed = (role: ColorRole) => hexOf(was[role]) !== hexOf(now[role]);
  return changed(issue.background) && !changed(issue.foreground)
    ? issue.background
    : issue.foreground;
}

/**
 * `tokens` with `palette`'s `role` set to `shade`. A reversed colour on a theme without reversed
 * colours of its own gives it them all, as they're shown now: a theme's own are used whole.
 */
const withShade = (tokens: ThemeTokens, palette: Palette, role: ColorRole, shade: Oklch) =>
  palette === "colors"
    ? { ...tokens, colors: { ...tokens.colors, [role]: shade } }
    : { ...tokens, inverse: { ...inverseColors(tokens), [role]: shade } };

/**
 * The shade of `palette`'s `role` nearest to it that reads with every colour it is paired with,
 * as Site Check pairs them (`contrastIssues`); none when no lightness does.
 *
 * On a theme without reversed colours of its own, a page colour is also copied into reversed
 * sections (as their ground or text, `inverseColors`), so the shade makes its pairs there read too.
 * Where no lightness does that (a reversed pair can fail whatever this colour is), it makes the
 * page's read, and every reversed pair that read before the change, or that an earlier shade of
 * this answer put right: one may fail again only if it failed before and nothing here fixed it.
 */
function shadeFor(
  before: ThemeTokens,
  after: ThemeTokens,
  tokens: ThemeTokens,
  palette: Palette,
  role: ColorRole,
): Oklch | undefined {
  const now = colorsOf(tokens, palette)[role];
  // The reversed colours that follow this one: any that move when it does.
  const moved = withShade(tokens, palette, role, { ...now, l: now.l > 0.5 ? 0 : 1 });
  const shown = inverseColors(tokens);
  const follows = new Set(
    COLOR_ROLES.filter((each) => hexOf(inverseColors(moved)[each]) !== hexOf(shown[each])),
  );
  const own = (pair: ContrastPair) =>
    pair.palette === palette && (pair.background === role || pair.foreground === role);
  const copied = (pair: ContrastPair) =>
    palette === "colors" &&
    pair.palette === "inverse" &&
    (follows.has(pair.background) || follows.has(pair.foreground));
  const involved = (pair: ContrastPair) => own(pair) || copied(pair);
  // Reversed pairs it may leave failing, if it must: those that failed before the change, unless
  // an earlier shade here put them right (they failed in `after` and read in `tokens`).
  const failingNow = new Set(contrastIssues(tokens, copied).map(keyOf));
  const failingAfter = new Set(contrastIssues(after, copied).map(keyOf));
  const mayFail = new Set(
    contrastIssues(before, copied)
      .map(keyOf)
      .filter((pair) => failingNow.has(pair) || !failingAfter.has(pair)),
  );
  const issuesWith = (shade: Oklch) =>
    contrastIssues(withShade(tokens, palette, role, shade), involved);
  // One pass: the nearest shade that reads everywhere, or else the nearest that reads where it
  // must. If the colour as it is reads where it must, there's no second: it changes nothing.
  let fallback: Oklch | undefined;
  let settled = false;
  const best = nearestReadable(now, (shade) => {
    const failing = issuesWith(shade);
    if (failing.length === 0) return true;
    if (!settled && failing.every((each) => mayFail.has(keyOf(each)))) {
      settled = true;
      if (shade !== now) fallback = shade;
    }
    return false;
  });
  return best ?? fallback;
}

/**
 * What `after`, the theme a change leaves, tells an AI about contrast (AS-6): see
 * {@link themeContrastSchema}. The pairs `before` already failed are listed after those the change
 * made.
 *
 * Each colour's shade is found with the shades before it in place, so the fixes, sent together or
 * in turn, never undo each other. A reversed colour's fix on a theme with reversed colours of its
 * own sends that colour alone; on one without, every reversed fix sends the same whole palette,
 * with all this answer's reversed shades in it, which from then on is the theme's own. None when
 * every pair reads.
 */
export function themeContrast(before: ThemeTokens, after: ThemeTokens): ThemeContrast | undefined {
  const failing = contrastIssues(after);
  if (failing.length === 0) return undefined;
  const failed = new Set(contrastIssues(before).map(keyOf));
  const marked = failing.map((issue) => ({ issue, new: !failed.has(keyOf(issue)) }));
  const listed = [
    ...marked.filter((each) => each.new),
    ...marked.filter((each) => !each.new),
  ].slice(0, MOST_CONTRAST_PAIRS);
  const keyed = listed.map(({ issue, new: made }) => {
    const role = colourToFix(before, after, issue);
    return { issue, made, role, key: `${issue.palette}.${role}` };
  });
  // Page colours first: on a theme without reversed colours of its own, they're copied into
  // reversed sections until a reversed fix gives it its own.
  const order = [
    ...keyed.filter((each) => each.issue.palette === "colors"),
    ...keyed.filter((each) => each.issue.palette === "inverse"),
  ];
  const listedPairs = new Set(listed.map(({ issue }) => keyOf(issue)));
  const isListed = (pair: ContrastPair) => listedPairs.has(keyOf(pair));
  const shades = new Map<string, { palette: Palette; role: ColorRole; shade: Oklch }>();
  // Each listed pair's fix: its own colour's, or an earlier one that made it read too.
  const fixOf = new Map<string, string>();
  let fixed = after;
  for (const { issue, role, key } of order) {
    if (fixOf.has(keyOf(issue)) || shades.has(key)) continue;
    const shade = shadeFor(before, after, fixed, issue.palette, role);
    if (shade === undefined) continue;
    shades.set(key, { palette: issue.palette, role, shade });
    fixed = withShade(fixed, issue.palette, role, shade);
    const still = new Set(contrastIssues(fixed, isListed).map(keyOf));
    for (const each of keyed) {
      const pair = keyOf(each.issue);
      if (!fixOf.has(pair) && !still.has(pair)) fixOf.set(pair, key);
    }
  }
  // A pair a later shade left failing again names no fix: none of these puts it right.
  const unread = new Set(contrastIssues(fixed, isListed).map(keyOf));
  const pairs = keyed.map(({ issue, made }) => {
    const fix = unread.has(keyOf(issue)) ? undefined : fixOf.get(keyOf(issue));
    return { ...issue, new: made, ...(fix === undefined ? {} : { fix }) };
  });
  const fixes: ThemeContrast["fixes"] = {};
  for (const [key, { palette, role, shade }] of shades) {
    fixes[key] = {
      color: shade,
      hex: hexOf(shade),
      tokens:
        palette === "colors"
          ? { colors: { [role]: shade } }
          : { inverse: after.inverse === undefined ? inverseColors(fixed) : { [role]: shade } },
    };
  }
  return {
    total: failing.length,
    pairs,
    ...(failing.length > listed.length ? { more: true as const } : {}),
    fixes,
  };
}
