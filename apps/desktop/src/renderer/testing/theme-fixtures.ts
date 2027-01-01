import type { OwnTheme } from "../../shared/ipc/themes.js";
import { starterSite } from "../../shared/starter-site.js";
import type { ItemCssServices } from "../editor/editing/ItemCssView.js";
import { createOwnThemes, type OwnThemes } from "../editor/own-themes.js";
import type { ThemePanelDeps } from "../theme/register-theme-panel.js";
import { createStudio } from "../theme/studio/studio-state.js";
import type { ThemeStudioProps } from "../theme/studio/ThemeStudio.js";
import type { ThemePanelProps } from "../theme/ThemePanel.js";
import type { ThemeAsks } from "../theme/theme-edits.js";
import { createThemeTabState } from "../theme/theme-tab-state.js";
import { fakeFonts } from "./fake-fonts.js";
import { type SiteWideForTest, siteWideForTest } from "./fixtures.js";
import { itemPreviewsForTest } from "./item-previews.js";

/**
 * The theme's fixtures (#2011), for tests and stories of the Theme tab, Theme Studio, Style This
 * and a colour field: what a theme change asks with, My themes and the Theme tab's registration,
 * as the window gives them. None imports Vitest.
 */

/** The person's own themes (My themes, 2.23) for a test or a story: `listed`, and each one kept. */
export function ownThemesForTest(
  listed: readonly OwnTheme[] = [],
  { unread = false, damaged = false } = {},
): OwnThemes {
  return createOwnThemes(
    () => ({
      list: () =>
        unread
          ? Promise.reject(new Error("unread"))
          : Promise.resolve({ themes: [...listed], damaged }),
      keep: () => Promise.resolve("kept" as const),
      remove: () => Promise.resolve(null),
    }),
    { notify: () => undefined },
  );
}

/** A {@link themeAsksForTest}: what a theme change asks with, its confirmations to hand. */
export type ThemeAsksForTest = ThemeAsks & { readonly siteWide: SiteWideForTest };

/**
 * What a theme change asks with (D7, 2.23), as the window gives it: {@link siteWideForTest}, the
 * names of the person's own themes, so a change to a built-in theme saves their own as in the app,
 * and notices that go nowhere. *Style this ‹kind›…* applies with it too (3.13a).
 */
export function themeAsksForTest({
  agree = true,
  names = ownThemesForTest(),
}: {
  readonly agree?: boolean;
  readonly names?: ThemeAsks["names"];
} = {}): ThemeAsksForTest {
  return { siteWide: siteWideForTest({ agree }), names, notify: () => undefined };
}

/** What the Theme tab is registered with (2.3a), as the window gives it. */
export function themePanelDepsForTest(): ThemePanelDeps {
  return {
    siteWide: siteWideForTest(),
    studio: createStudio(),
    ownThemes: ownThemesForTest(),
    fonts: () => fakeFonts(),
  };
}

/**
 * The Theme tab's props but its session (2.3a), as its registration gives them, for a test drawing
 * the tab itself: its groups folded as a window opens, with nothing to reveal. A later prop replaces any of them.
 */
export function themePanelPropsForTest(): Omit<ThemePanelProps, "session"> {
  const { siteWide, studio, ownThemes, fonts } = themePanelDepsForTest();
  return {
    siteWide,
    studio,
    ownThemes,
    fonts,
    state: createThemeTabState(),
  };
}

/**
 * Theme Studio's props but its session and state (2.3b), as the window gives them, for a test or a
 * story drawing it. A later prop replaces any of them.
 */
export function themeStudioPropsForTest(): Omit<ThemeStudioProps, "session" | "studio"> {
  const { siteWide, ownThemes, fonts } = themePanelDepsForTest();
  return { siteWide, ownThemes, fonts, itemPreviews: itemPreviewsForTest };
}

/**
 * The *CSS* tab's worker and clipboard (3.14) for a test or a story: the item as one button, and
 * an empty rule for each of its classes. The clipboard takes the text and does nothing with it,
 * and *Open Stylesheet*, which the app always has, opens nothing.
 */
export function itemCssForTest(): ItemCssServices {
  return {
    api: {
      itemHtml: async () => ({ status: "html", html: '<a class="btn">Book</a>' }),
      classCss: async (_theme, classes) => ({
        status: "css",
        css: classes.map((name) => `.${name} {}`),
      }),
    },
    copyText: async () => null,
    onOpenStylesheet: () => undefined,
  };
}

/** A starter site whose brand colour is too pale to read on the page. */
export function paleBrand() {
  const site = starterSite();
  site.theme.colors.primary = { l: 0.85, c: 0.08, h: 277 };
  return site;
}
