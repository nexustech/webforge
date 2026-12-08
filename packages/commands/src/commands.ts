import { t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import { themeContrast } from "@webforge/themes";
import { ELEMENT_COMMANDS } from "./element-commands.js";
import { PAGE_COMMANDS } from "./page-commands.js";
import { type Failure, failed, type Plan, type PlanSummary } from "./plan.js";
import { planCommand } from "./plan-command.js";
import { updateSettings } from "./settings-command.js";
import { nextTheme, themeTokensInput } from "./theme-change.js";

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
  setThemeTokens: {
    description:
      "Sets theme tokens, as theme gives them. It changes every page, so it waits for the person to allow it. A group named in part keeps the values it doesn't name, at any depth: { typeScale: { h1: { leading: \"normal\" } } } changes only h1's leading. A font is replaced whole, with its family and fallback, and so is a look's value per screen size ({ $responsive: { desktop, tablet, mobile } }). null removes a value that may be left out. A list, such as ownColors, is the whole list: one of your colours the site still uses can't be left out, so change its uses first. Its answer's contrast lists the pairs of the theme's colours it leaves hard to read, as checkThemeTokens does (not your own colours, which Site Check checks where they're used as text), each with a fix whose tokens this command takes as they are; the fixes are meant to be sent together. A fix for a reversed colour, on a theme without reversed colours of its own, gives it them all: they stop following the page's colours. To see what a change would do first, without making it, use checkThemeTokens.",
    input: themeTokensInput,
    summarize(summary: PlanSummary) {
      summary.theme = true;
    },
    plan(site: SiteDoc, input: { tokens: Record<string, unknown> }): Plan | Failure {
      const next = nextTheme(site, input.tokens);
      if (failed(next)) return next;
      // What it leaves hard to read, and a shade that reads, for the app to put right (AS-6).
      const contrast = themeContrast(site.theme, next);
      return {
        action: t("ai.history.theme"),
        structural: true,
        kind: "props",
        confirm: (app) => ({
          action: t("ai.confirm.theme", { app }),
          confirm: t("ai.confirm.allow"),
          affectedPages: site.pageOrder.length,
        }),
        recipe: (draft) => {
          draft.theme = structuredClone(next);
        },
        ...(contrast === undefined ? {} : { contrast }),
      };
    },
  },
} as const;

/**
 * The commands AI apps can run (F-AI-1): each takes its input and plans one undo step; a plan runs
 * several as one (4.12a).
 */
export const COMMANDS = { ...STEPS, plan: planCommand(STEPS) };

/** The name of a command. */
export type CommandName = keyof typeof COMMANDS;
