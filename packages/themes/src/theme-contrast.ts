import { COLOR_ROLES, type ColorRole, oklchSchema, type ThemeTokens } from "@webforge/model";
import { z } from "zod";
import { hexOf, inverseColors } from "./colors.js";
import { type ContrastIssue, contrastIssues, readableShade } from "./contrast.js";

/** The most pairs a theme change's answer lists (AS-6): a palette chosen badly can fail dozens. */
export const MOST_CONTRAST_PAIRS = 20;

const paletteSchema = z.enum(["colors", "inverse"]);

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
        background: z.enum(COLOR_ROLES),
        foreground: z.enum(COLOR_ROLES),
        ratio: z.number(),
        required: z.number(),
        /** Whether this change made it fail: it read before. */
        new: z.boolean(),
        /** The key in `fixes` of the colour to change, when a lightness of it reads. */
        fix: z.string().optional(),
      }),
    )
    .min(1),
  /** More pairs fail than are listed. */
  more: z.literal(true).optional(),
  /** Each colour's shade that reads, by `‹palette›.‹role›`, with the tokens that set it. */
  fixes: z.record(
    z.string(),
    z.strictObject({
      color: oklchSchema,
      hex: z.string(),
      tokens: z.record(z.string(), z.unknown()),
    }),
  ),
});

/** See {@link themeContrastSchema}. */
export type ThemeContrast = z.infer<typeof themeContrastSchema>;

type Palette = ContrastIssue["palette"];

const colorsOf = (tokens: ThemeTokens, palette: Palette) =>
  palette === "colors" ? tokens.colors : inverseColors(tokens);

const keyOf = (issue: ContrastIssue) => `${issue.palette}/${issue.background}/${issue.foreground}`;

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
 * The tokens that set `role` to `shade` in `palette`. A reversed colour is sent with the whole
 * reversed palette: a theme's own is used whole once it has one (`inverseColors`), so one colour
 * alone would leave a theme that had none with just that one.
 */
function tokensFor(
  after: ThemeTokens,
  palette: Palette,
  role: ColorRole,
  shade: ThemeTokens["colors"][ColorRole],
) {
  return palette === "colors"
    ? { colors: { [role]: shade } }
    : { inverse: { ...inverseColors(after), [role]: shade } };
}

/**
 * What `after`, the theme a change leaves, tells an AI about contrast (AS-6): see
 * {@link themeContrastSchema}. The pairs `before` already failed are listed after those the change
 * made. None when every pair reads.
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
  const fixes: ThemeContrast["fixes"] = {};
  const pairs = listed.map(({ issue, new: made }) => {
    const role = colourToFix(before, after, issue);
    const key = `${issue.palette}.${role}`;
    if (!Object.hasOwn(fixes, key)) {
      const shade = readableShade(after, role, issue.palette);
      if (shade !== undefined) {
        fixes[key] = {
          color: shade,
          hex: hexOf(shade),
          tokens: tokensFor(after, issue.palette, role, shade),
        };
      }
    }
    return { ...issue, new: made, ...(Object.hasOwn(fixes, key) ? { fix: key } : {}) };
  });
  return {
    total: failing.length,
    pairs,
    ...(failing.length > listed.length ? { more: true as const } : {}),
    fixes,
  };
}
