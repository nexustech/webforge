import {
  isResponsiveValue,
  oklchSchema,
  type SiteDoc,
  sameJson,
  type ThemeTokens,
  themeTokensSchema,
} from "@webforge/model";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import { z } from "zod";
import { APP_PARSE } from "./app-errors.js";
import { droppedOwnColourInUse, shortName } from "./command-checks.js";
import { type Invalid, invalidInput, type Refused, refused } from "./plan.js";

/** What `setThemeTokens` takes, and `checkThemeTokens` checks without changing anything (AS-6). */
export const themeTokensInput = z.strictObject({
  tokens: z
    .record(z.string(), z.unknown())
    .describe(
      "The tokens to change. Groups (fonts, radius, typeScale and each text style in it, " +
        "looks…) are merged at every depth: what a group leaves out stays as it is.",
    ),
});

/**
 * Whether `value` is a group of tokens (`fonts`, `radius`…): an object, not a list. A look's value
 * set per screen size (`{ $responsive: … }`) is one value, not a group (#1384).
 */
const isGroup = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  !isResponsiveValue(value as Record<string, unknown>);

/**
 * `before` with `after` over it: a group both have is merged, as deep as `depth` says for its key;
 * `null` removes a value, and anything else (a list, a value) replaces what was there. Only
 * `before`'s own groups are merged, and the rest spread, so a `__proto__` key never sets a
 * prototype.
 */
function merged(
  before: object,
  after: Record<string, unknown>,
  depth: (key: string) => number,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...before, ...after };
  for (const [key, value] of Object.entries(after)) {
    const was: unknown = Object.hasOwn(before, key) ? Reflect.get(before, key) : undefined;
    if (value === null) {
      Reflect.deleteProperty(result, key);
    } else if (depth(key) > 0 && isGroup(was) && isGroup(value)) {
      const below = depth(key) - 1;
      result[key] = merged(was, value, () => below);
    }
  }
  return result;
}

/**
 * `theme` with `tokens` over it (#645, #1369): every group is merged at every depth, so a partial
 * `fonts`, or one text style's `leading` in `typeScale`, keeps the values it doesn't name. But a
 * font is one value, its family with its fallback, so it's replaced whole: Lora never keeps the
 * sans-serif fallback of the font before it. So is a look's value per screen size (#1384).
 */
const withTokens = (theme: object, tokens: Record<string, unknown>) =>
  merged(theme, tokens, (key) => (key === "fonts" ? 1 : Number.POSITIVE_INFINITY));

/**
 * The theme `site`'s would be with `tokens` over it (AS-6): what `setThemeTokens` sets, and
 * `checkThemeTokens` checks, from one place so a check never differs from the change. Refused
 * when it isn't a theme, or drops one of the person's colours the site still uses (#1308): its
 * uses would draw nothing. Refused too for another theme's `preset` (#2109): it's only the name the
 * theme is listed under, so the site would say it has a theme it doesn't look like.
 */
export function nextTheme(
  catalogue: Catalogue,
  site: SiteDoc,
  tokens: Record<string, unknown>,
): ThemeTokens | Invalid | Refused {
  const { preset } = tokens;
  if (typeof preset === "string" && preset !== site.theme.preset) {
    return refused(
      // pieces: an answer to an AI app, in English
      `preset is only the theme's name: setting it to "${shortName(preset)}" would leave its look as it is. To change to another theme, use switchTheme; to change only these tokens, leave preset out.`,
    );
  }
  const theme = themeTokensSchema.safeParse(withTokens(site.theme, tokens), APP_PARSE);
  if (!theme.success) return invalidInput(theme.error);
  const dropped = droppedOwnColourInUse(catalogue, site, theme.data);
  return dropped ?? theme.data;
}

/** One theme value a change sets: where it is, as setThemeTokens names it, and its value either side. */
export type ThemeValueChange = {
  readonly path: string;
  /** Its value now; `null` when the theme has none. */
  readonly now: unknown;
  /** Its value after the change; `null` when the change removes it. */
  readonly after: unknown;
};

/**
 * Whether the value at `path` is one value to an AI, not a group to look inside: a font, a colour
 * (in `colors`, `inverse` or anywhere else), a list, a value per screen size.
 */
const isOneValue = (path: readonly string[], value: unknown) =>
  !isGroup(value) ||
  oklchSchema.safeParse(value).success ||
  (path.length === 2 && path[0] === "fonts");

/**
 * Each value `before` and `after` hold differently, by its path (`colors.primary`,
 * `fonts.heading`, `typeScale.h1.leading`), in the theme's own order: what a theme change would
 * change (AS-6).
 */
export function themeChanges(before: ThemeTokens, after: ThemeTokens): ThemeValueChange[] {
  const found: ThemeValueChange[] = [];
  const walk = (path: readonly string[], was: unknown, now: unknown) => {
    if (sameJson(was, now)) return;
    if (path.length > 0 && (isOneValue(path, was) || isOneValue(path, now))) {
      found.push({ path: path.join("."), now: was ?? null, after: now ?? null });
      return;
    }
    const groupBefore = isGroup(was) ? was : {};
    const groupAfter = isGroup(now) ? now : {};
    for (const key of new Set([...Object.keys(groupBefore), ...Object.keys(groupAfter)])) {
      walk([...path, key], groupBefore[key], groupAfter[key]);
    }
  };
  walk([], before, after);
  return found;
}
