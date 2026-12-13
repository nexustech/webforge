import type { OwnTheme } from "../../shared/ipc/themes.js";
import { createOwnThemes, type OwnThemes } from "../editor/own-themes.js";
import { createPreferencesStore, type PreferencesStore } from "../shell/preferences-store.js";
import type { ThemePanelDeps } from "../theme/register-theme-panel.js";
import { createStudio } from "../theme/studio/studio-state.js";
import type { ThemeAsks } from "../theme/theme-edits.js";
import { fakeFonts } from "./fake-fonts.js";
import { type SiteWideForTest, siteWideForTest } from "./fixtures.js";

/**
 * The theme's fixtures (#2011), for tests and stories of the Theme tab, Theme Studio, Style This
 * and a colour field: what a theme change asks with, My themes and the Theme tab's registration,
 * as the window gives them. None imports Vitest.
 */

/** The person's own themes (My themes, 2.23) for a test or a story: `listed`, and each one kept. */
export function ownThemesForTest(listed: readonly OwnTheme[] = []): OwnThemes {
  return createOwnThemes(() => ({
    list: () => Promise.resolve([...listed]),
    keep: () => Promise.resolve("kept" as const),
    remove: () => Promise.resolve(null),
  }));
}

/**
 * What a theme change asks with (D7, 2.23), as the window gives it: {@link siteWideForTest}, and the
 * names of the person's own themes, so a change to a built-in theme saves their own as in the app.
 * *Style this ‹kind›…* applies with it too (3.13a).
 */
export function themeAsksForTest({
  agree = true,
  names = ownThemesForTest(),
}: {
  readonly agree?: boolean;
  readonly names?: ThemeAsks["names"];
} = {}): ThemeAsks & { readonly siteWide: SiteWideForTest } {
  return { siteWide: siteWideForTest({ agree }), names };
}

/** What the Theme tab is registered with (2.3a), as the window gives it, in Simple mode unless told. */
export function themePanelDepsForTest({
  preferences = createPreferencesStore(),
}: {
  readonly preferences?: PreferencesStore;
} = {}): ThemePanelDeps {
  return {
    siteWide: siteWideForTest(),
    studio: createStudio(),
    ownThemes: ownThemesForTest(),
    fonts: () => fakeFonts(),
    preferences,
  };
}
