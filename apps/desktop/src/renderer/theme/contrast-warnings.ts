import { t } from "@webforge/i18n/components";
import type { ColorRole } from "@webforge/model";
import type { ContrastIssue } from "@webforge/themes";
import { COLOUR_ROLE_KEYS } from "@webforge/themes";
import { shownRatio } from "../fields/index.js";

/**
 * What `role`'s contrast lacks in `palette`'s colours (below WCAG AA), from the theme's `issues`, as
 * its field says it on the Theme tab and in Theme Studio: in Site Check's words (#1174), with the
 * ratio in Advanced mode only (UI rules §8.3, #1738).
 */
export function contrastWarnings(
  issues: readonly ContrastIssue[],
  palette: ContrastIssue["palette"],
  role: ColorRole,
  advanced: boolean,
): string[] {
  return issues.flatMap((issue) => {
    if (issue.palette !== palette) return [];
    if (issue.background !== role && issue.foreground !== role) return [];
    const pair = {
      foreground: t(COLOUR_ROLE_KEYS[issue.foreground]),
      background: t(COLOUR_ROLE_KEYS[issue.background]),
    };
    return [
      advanced
        ? t("theme.contrast.hardToReadRatio", {
            ...pair,
            ratio: shownRatio(issue.ratio),
            needed: issue.required,
          })
        : t("theme.contrast.hardToRead", pair),
    ];
  });
}
