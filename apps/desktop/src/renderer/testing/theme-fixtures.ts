import { createStore } from "zustand/vanilla";
import type { OwnTheme } from "../../shared/ipc/themes.js";
import type { ItemCssServices } from "../editor/ItemCssView.js";
import { createOwnThemes, type OwnThemes } from "../editor/own-themes.js";
import { createPreferencesStore, type PreferencesStore } from "../shell/preferences-store.js";
import type { ThemePanelDeps } from "../theme/register-theme-panel.js";
import { createStudio } from "../theme/studio/studio-state.js";
import type { ThemePanelProps } from "../theme/ThemePanel.js";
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
  return createOwnThemes(
    () => ({
      list: () => Promise.resolve([...listed]),
      keep: () => Promise.resolve("kept" as const),
      remove: () => Promise.resolve(null),
    }),
    { notify: () => undefined },
  );
}

/** A {@link themeAsksForTest}: what a theme change asks with, its confirmations and notices to hand. */
export type ThemeAsksForTest = ThemeAsks & {
  readonly siteWide: SiteWideForTest;
  /** Each notice `notify` gave, in order ("Not changed"). */
  readonly said: readonly string[];
};

/**
 * What a theme change asks with (D7, 2.23), as the window gives it: {@link siteWideForTest}, the
 * names of the person's own themes, so a change to a built-in theme saves their own as in the app,
 * and its notices, kept in `said`. *Style this ‹kind›…* applies with it too (3.13a).
 */
export function themeAsksForTest({
  agree = true,
  names = ownThemesForTest(),
}: {
  readonly agree?: boolean;
  readonly names?: ThemeAsks["names"];
} = {}): ThemeAsksForTest {
  const said: string[] = [];
  return {
    siteWide: siteWideForTest({ agree }),
    names,
    said,
    notify: (message) => said.push(message),
  };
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

/**
 * The Theme tab's props but its session (2.3a), as its registration gives them, for a test drawing
 * the tab itself: in Simple mode, with nothing to reveal. A later prop replaces any of them.
 */
export function themePanelPropsForTest(): Omit<ThemePanelProps, "session"> {
  const { siteWide, studio, ownThemes, fonts } = themePanelDepsForTest();
  return {
    siteWide,
    studio,
    ownThemes,
    fonts,
    reveal: createStore<{ readonly field?: string | undefined }>()(() => ({})),
    advanced: false,
  };
}

/**
 * The *CSS* tab's worker and clipboard (3.14) for a test or a story: the item as one button, and
 * an empty rule for each of its classes. The clipboard takes the text and does nothing with it.
 */
export function itemCssForTest(): Omit<ItemCssServices, "onOpenStylesheet"> {
  return {
    api: {
      itemHtml: async () => ({ status: "html", html: '<a class="btn">Book</a>' }),
      classCss: async (_theme, classes) => ({
        status: "css",
        css: classes.map((name) => `.${name} {}`),
      }),
    },
    copyText: async () => null,
  };
}
