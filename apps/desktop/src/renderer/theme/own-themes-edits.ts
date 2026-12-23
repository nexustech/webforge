import { t } from "@webforge/i18n/components";
import { copyTheme, newId, sameJson, type ThemeTokens } from "@webforge/model";
import type { OwnTheme } from "../../shared/ipc/themes.js";
import { confirmed, type ThemeAsks, type ThemeSession, theme, themeTaken } from "./theme-edits.js";

/** Whether `a` and `b` look the same on the page: the same tokens, whatever they're named (2.23). */
function looksTheSame(a: ThemeTokens, b: ThemeTokens): boolean {
  // No list of the person's own colours is an empty one, as a site from before they had them has.
  const { own: _a, ownColors: aColours = [], ...aTokens } = a;
  const { own: _b, ownColors: bColours = [], ...bTokens } = b;
  return sameJson({ ...aTokens, aColours }, { ...bTokens, aColours: bColours });
}

/**
 * Creates one of the person's own themes (Theme Studio's *New theme*, 2.23): `base`'s tokens under
 * `name`, as the site's theme, keeping what taking any theme keeps ({@link themeTaken}): the site's
 * own colours (#2788) and Animations (5.44). Asked first when that changes how every page looks
 * (D7), not when it leaves the site's look as it is; then one step, "Created theme “Shop”".
 */
export async function createOwnTheme(
  session: ThemeSession,
  asks: ThemeAsks,
  base: ThemeTokens,
  name: string,
): Promise<boolean> {
  const ok =
    looksTheSame(themeTaken(session, base), theme(session)) ||
    (await confirmed(session, asks, {
      action: t("theme.preset.confirm", { name }),
      description: t("theme.preset.confirmDescription"),
      confirm: t("theme.preset.confirmButton"),
    }));
  if (!ok) return false;
  // Read after the question: the site as it is when the change is made.
  const created = { ...themeTaken(session, base), own: { id: newId("theme"), name } };
  session.edit("props", t("theme.history.created", { name }), (draft) => {
    draft.theme = created;
  });
  return true;
}

/**
 * Renames one of the person's own themes (2.23). The site's theme, if it's that one, is renamed in
 * one step, "Renamed theme to “Shop”", which the window keeps in My themes as it keeps every change
 * to it; another of theirs is renamed in My themes only (`keep`).
 */
export function renameOwnTheme(
  session: ThemeSession,
  own: OwnTheme,
  name: string,
  keep: (theme: OwnTheme) => void,
): void {
  if (name === own.own.name) return;
  if (theme(session).own?.id === own.own.id) {
    session.edit("props", t("theme.history.renamed", { name }), (draft) => {
      if (draft.theme.own !== undefined) draft.theme.own.name = name;
    });
    return;
  }
  keep({ ...copyTheme(own), own: { ...own.own, name } });
}
