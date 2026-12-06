import { useEffect, useSyncExternalStore } from "react";
import { type ShownTheme, shownTheme } from "../../shared/editor-theme.js";
import { applyTheme, computerDark, onComputerThemeChange } from "../startup.js";
import { type PreferencesStore, usePreferences } from "./preferences-store.js";

/**
 * The appearance the window shows, dark or light: the one chosen in Settings, or the computer's
 * while the person follows it, followed as it changes (#1169). Shows it in the window too. The
 * editor and the start screen each take it once, and pass it to what draws apart from the page's
 * own theme, such as the toasts (#1970).
 */
export function useShownTheme(preferences: PreferencesStore): ShownTheme {
  const choice = usePreferences(preferences, (state) => state.preferences.theme);
  const dark = useSyncExternalStore(
    (listener) => onComputerThemeChange(window, listener),
    () => computerDark(window),
  );
  const theme = shownTheme(choice, dark);
  useEffect(() => {
    applyTheme(theme, window);
  }, [theme]);
  return theme;
}
