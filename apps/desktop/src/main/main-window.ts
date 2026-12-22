import { t } from "@webforge/i18n/main";
import type { BrowserWindow } from "electron";
import { shownTheme } from "../shared/editor-theme.js";
import type { Preferences } from "../shared/ipc/prefs.js";
import type { HelpWindows } from "./help-window.js";
import { applyInterfaceZoom, fitWindowToZoom } from "./interface-zoom.js";
import { logFailure } from "./log.js";
import type { PreferencesStore } from "./preferences.js";
import { createSecureWebPreferences } from "./security.js";
import { installContextMenu, spellCheckAvailable } from "./spellcheck.js";
import { markStartup } from "./startup-timing.js";
import { markStep, STEP_TIMINGS_ON } from "./step-timings.js";
import {
  editorPageAddress,
  MIN_WINDOW_SIZE,
  mainWindowPlacement,
  titleBarOptions,
  titleBarOverlay,
  windowBackground,
} from "./window-options.js";
import { type PageEvents, tellPage, watchPage } from "./window-pages.js";
import { rememberWindowState } from "./window-state.js";

/** What the editor's window is made with (#985): the parts of Electron, and the app's own. */
export type MainWindowDeps = {
  readonly electron: Pick<typeof import("electron"), "BrowserWindow" | "Menu" | "screen">;
  readonly platform: NodeJS.Platform;
  /** The editor's preload script. */
  readonly preload: string;
  /** The editor's page: the app's scheme, or the dev server. */
  readonly appUrl: string;
  readonly helpWindows: Pick<HelpWindows, "is" | "close" | "setTheme">;
  /** Hooks the window's close to the renderer's last save (P2). */
  readonly installFlush: (window: BrowserWindow) => void;
  /** The window came to the front: something copied elsewhere may have replaced the copy (R13d). */
  readonly onFocus: () => void;
  /** Whether the computer is set to dark (Electron's `nativeTheme.shouldUseDarkColors`). */
  readonly computerDark: () => boolean;
  /** Calls `listener` when the computer's light or dark setting changes (`nativeTheme`). */
  readonly onComputerThemeChange: (listener: () => void) => void;
};

/** The editor's window: opened, and following the theme and zoom the person chooses. */
export type MainWindows = {
  /** Opens the editor's window, as the person left it, in their theme and at their zoom. */
  open(preferences: PreferencesStore): void;
  /**
   * Starts following `preferences` as they change: every window zooms with the interface zoom, and
   * the editor's window controls take the theme's colours, the computer's too while the person
   * follows it (#1169). Returns what to call on each change.
   */
  follow(preferences: Pick<Preferences, "theme" | "interfaceZoom">): (next: Preferences) => void;
  /**
   * Tells `events` of the editor's page from then on, in every window it opens, from each one's
   * first load (#2682): as `ProjectSession.listen` tells of sites. Told in the order added; one
   * that throws is logged, and the others are still told.
   */
  listen(events: PageEvents): void;
};

/** The editor's window (#985), out of `startApp`. */
export function createMainWindows(deps: MainWindowDeps): MainWindows {
  const { electron, platform, helpWindows } = deps;
  const { BrowserWindow, screen } = electron;
  const workAreaOf = (window: BrowserWindow) =>
    screen.getDisplayMatching(window.getBounds()).workArea;
  /** The editor's look as shown for the person's `choice` (#1169). */
  const shown = (choice: Preferences["theme"]) => shownTheme(choice, deps.computerDark());
  /** What hears of the editor's page: the app's features' `page` (#2682). */
  const pageListeners: PageEvents[] = [];
  /** The window opened last, until its page has gone: the editor's. */
  let openedLast: BrowserWindow | undefined;
  return {
    open(preferences) {
      const { window: saved, interfaceZoom } = preferences.get();
      const theme = shown(preferences.get().theme);
      const placement = mainWindowPlacement(
        saved,
        screen.getAllDisplays().map((display) => display.workArea),
      );
      const window = new BrowserWindow({
        title: t("app.name"),
        ...placement.bounds,
        minWidth: MIN_WINDOW_SIZE.width,
        minHeight: MIN_WINDOW_SIZE.height,
        // The renderer draws the title bar (1.2), in the person's theme, at the interface zoom.
        ...titleBarOptions(platform, theme, interfaceZoom),
        backgroundColor: windowBackground(theme),
        show: false,
        webPreferences: {
          ...createSecureWebPreferences(deps.preload, spellCheckAvailable(platform)),
          // The interface zoom (View › Zoom In Interface) from the first paint.
          zoomFactor: interfaceZoom,
        },
      });
      // Before its page starts loading (#891); only the first window's is logged.
      markStartup("window-created");
      // Its page, from its first load (#2682): what waits on a page, or runs for it, ends as it
      // goes. Only this window's, while it's the one opened last: Electron may destroy an old
      // window's page after a new window has opened (a hand-off, or macOS's Dock, with none
      // open), and its going would end the new page's work.
      openedLast = window;
      const tell = (event: keyof PageEvents) => {
        if (window === openedLast) tellPage(pageListeners, event);
      };
      watchPage(window, { loading: () => tell("loading"), gone: () => tell("gone") });
      // Let go of it once its going has been told (listeners run in the order they're added).
      window.webContents.once("destroyed", () => {
        if (openedLast === window) openedLast = undefined;
      });
      // Zoomed in, the smallest window grows, capped by the screen the window opens on.
      fitWindowToZoom(window, interfaceZoom, workAreaOf(window));
      // The canvas's frame loading, for the E2E tests' step times only (#1560): no listener otherwise.
      if (STEP_TIMINGS_ON) {
        window.webContents.on("did-frame-finish-load", (_event, isMainFrame) => {
          if (!isMainFrame) markStep("a frame finished loading");
        });
      }
      // Spelling suggestions, Add to Dictionary, Cut, Copy and Paste on right-clicks (F-ED-19).
      installContextMenu(window, (template) => electron.Menu.buildFromTemplate(template));
      // Maximised the first time, so the canvas gets the room (ADR 0008). Maximising shows the
      // window at once, in the theme's background colour; the editor then lays out at its final
      // size, instead of at 1280 × 800 and again when the window grows.
      if (placement.maximized) window.maximize();
      window.once("ready-to-show", () => {
        window.show();
      });
      rememberWindowState(window, preferences);
      window.on("focus", deps.onFocus);
      // Autosave writes the last changes before the window closes (P2).
      deps.installFlush(window);
      // Help goes with the editor, so the app quits with it (5.4b).
      window.on("closed", () => helpWindows.close());
      // In the person's theme from the first paint: the page's start-up screen reads it (#887).
      // A failed or aborted load (e.g. a reload while loading) is not fatal; the window stays open.
      window.loadURL(editorPageAddress(deps.appUrl, theme)).catch((error: unknown) => {
        logFailure("Webforge could not load the editor window", error);
      });
    },
    listen(events) {
      pageListeners.push(events);
    },
    follow(initial) {
      let windowTheme = shown(initial.theme);
      let windowZoom = initial.interfaceZoom;
      let current: Pick<Preferences, "theme" | "interfaceZoom"> = initial;
      const apply = ({
        theme: choice,
        interfaceZoom,
      }: Pick<Preferences, "theme" | "interfaceZoom">) => {
        const theme = shown(choice);
        if (interfaceZoom !== windowZoom) {
          windowZoom = interfaceZoom;
          // Every window of the app zooms (View › Zoom In Interface): Help's page only, as it has
          // the system's own title bar.
          for (const window of BrowserWindow.getAllWindows()) {
            if (helpWindows.is(window)) window.webContents.setZoomFactor(interfaceZoom);
            else {
              applyInterfaceZoom(window, interfaceZoom, {
                platform,
                theme,
                workArea: workAreaOf(window),
              });
            }
          }
        }
        if (theme === windowTheme) return;
        windowTheme = theme;
        // The native window controls follow the theme (macOS's traffic lights need nothing). The
        // Help window has the system's own title bar, and follows the theme in its page.
        for (const window of BrowserWindow.getAllWindows()) {
          if (helpWindows.is(window)) continue;
          window.setBackgroundColor(windowBackground(theme));
          if (platform !== "darwin")
            window.setTitleBarOverlay(titleBarOverlay(theme, interfaceZoom));
        }
        helpWindows.setTheme(theme);
      };
      // Following the computer, the windows change with it, while the app is open (#1169).
      deps.onComputerThemeChange(() => apply(current));
      return (next) => {
        current = next;
        apply(next);
      };
    },
  };
}
