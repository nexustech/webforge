import { t } from "@webforge/i18n";
import type { SiteDoc, ThemeTokens } from "@webforge/model";
import {
  FONT_PAIRINGS,
  pairedFonts,
  sameLook,
  switchedTheme,
  THEME_PRESETS,
  themeContrast,
  themePreset,
} from "@webforge/themes";
import { z } from "zod";
import { colorFieldsOf } from "./command-checks.js";
import { CODE_COMMANDS } from "./component-commands.js";
import { defineCommand } from "./define.js";
import { ELEMENT_COMMANDS } from "./element-commands.js";
import { PAGE_COMMANDS } from "./page-commands.js";
import { failed, invalid, type Plan, refused } from "./plan.js";
import { planCommand } from "./plan-command.js";
import { updateSettings } from "./settings-command.js";
import { nextTheme, themeTokensInput } from "./theme-change.js";
import { pairingWords, presetWords } from "./theme-words.js";

/** The plan that makes `next` the site's theme: it asks `question`, on every page. */
function themePlan(
  site: SiteDoc,
  next: ThemeTokens,
  action: string,
  question: (app: string) => { readonly action: string; readonly description?: string },
): Plan {
  // What it leaves hard to read, and a shade that reads, for the app to put right (AS-6).
  const contrast = themeContrast(site.theme, next);
  return {
    action,
    structural: true,
    kind: "props",
    confirm: (app) => ({
      ...question(app),
      confirm: t("ai.confirm.allow"),
      affectedPages: site.pageOrder.length,
    }),
    recipe: (draft) => {
      draft.theme = structuredClone(next);
    },
    ...(contrast === undefined ? {} : { contrast }),
  };
}

/** The commands a plan can hold: every command but a plan, in the order AI apps list them. */
const STEPS = {
  ...ELEMENT_COMMANDS,
  ...PAGE_COMMANDS,
  updateSettings,
  /**
   * Sets theme tokens: colours, fonts, corners, spacing… Changes every page (D7). A group it names
   * in part (`{ fonts: { heading } }`) keeps the values it doesn't name (#645), at any depth: one
   * heading's leading alone (`{ typeScale: { h1: { leading } } }`) keeps its size and weight (#1369).
   */
  setThemeTokens: defineCommand({
    description:
      "Sets theme tokens, as theme gives them and themeSettings explains them; to change to another theme, use switchTheme. It changes every page, so it waits for the person to allow it. A group named in part keeps the values it doesn't name, at any depth: { typeScale: { h1: { leading: \"normal\" } } } changes only h1's leading. A font is replaced whole, with its family and fallback, and so is a look's value per screen size ({ $responsive: { desktop, tablet, mobile } }). null removes a value that may be left out. A list, such as ownColors, is the whole list: one of your colours the site still uses can't be left out, so change its uses first. Its answer's contrast lists the pairs of the theme's colours it leaves hard to read, as checkThemeTokens does (not your own colours, which Site Check checks where they're used as text), each with a fix whose tokens this command takes as they are; the fixes are meant to be sent together. A fix for a reversed colour, on a theme without reversed colours of its own, gives it them all: they stop following the page's colours. To see what a change would do first, without making it, use checkThemeTokens.",
    input: themeTokensInput,
    summarize(summary) {
      summary.theme = true;
    },
    plan(site, input, { catalogue }) {
      const next = nextTheme(catalogue, site, input.tokens);
      if (failed(next)) return next;
      return themePlan(site, next, t("ai.history.theme"), (app) => ({
        action: t("ai.confirm.theme", { app }),
      }));
    },
  }),
  /**
   * Switches to another built-in theme (#2109), by the one rule for it, `switchedTheme`: what the
   * person's own switch gives. With a pairing, as switching and then choosing it gives.
   */
  switchTheme: defineCommand({
    description:
      "Switches the site to another of the built-in themes: its colours, fonts and styles, on every page. It waits for the person to allow it, and is one undo step. The site keeps the person's own colours (ownColors) and its Animations. pairing, if given, sets one of themeChoices' font pairings on the new theme: name it here rather than send its tokens after, as those are worked out for the theme the site has now. themeChoices describes each theme and pairing. It takes only those: themes the person made themselves (My themes) aren't listed to you, so ask them to choose one in the Theme tab. Its answer's contrast is as setThemeTokens'.",
    input: z.strictObject({
      theme: z.enum(THEME_PRESETS.map(({ preset }) => preset)),
      pairing: z.enum(FONT_PAIRINGS.map(({ id }) => id)).optional(),
    }),
    summarize(summary) {
      summary.theme = true;
    },
    plan(site, input, { catalogue }) {
      const preset = themePreset(input.theme);
      if (preset === undefined) return invalid(`There is no theme "${input.theme}".`);
      const { name } = presetWords(input.theme);
      const pairing = FONT_PAIRINGS.find(({ id }) => id === input.pairing);
      const next = switchedTheme(site, preset, colorFieldsOf(catalogue));
      if (pairing !== undefined) next.fonts = pairedFonts(next.fonts, pairing);
      if (site.theme.own === undefined && sameLook(site.theme, next)) {
        return refused(`The site has the theme "${name}" already, so nothing would change.`);
      }
      return themePlan(site, next, t("theme.history.preset", { name }), (app) => ({
        action: t("ai.confirm.switchTheme", { app, name }),
        description: [
          t("theme.preset.confirmDescription"),
          ...(pairing === undefined
            ? []
            : [t("ai.confirm.switchThemePairing", { name: pairingWords(pairing.id).name })]),
        ].join(" "),
      }));
    },
  }),
} as const;

/**
 * The commands AI apps can run (F-AI-1): each takes its input and plans one undo step; a plan runs
 * several as one (4.12a), but none that writes code, which is checked first (#2169).
 */
export const COMMANDS = { ...STEPS, ...CODE_COMMANDS, plan: planCommand(STEPS) };

/** The name of a command. */
export type CommandName = keyof typeof COMMANDS;
