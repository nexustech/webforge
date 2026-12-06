// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import { createPreferencesStore } from "./preferences-store.js";
import { useShownTheme } from "./shown-theme.js";

/** The computer's light or dark setting, `dark` to begin with, which `flip` changes. */
function computer(dark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return dark;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.spyOn(window, "matchMedia").mockReturnValue(query as unknown as MediaQueryList);
  return {
    flip() {
      dark = !dark;
      for (const listener of listeners) listener();
    },
  };
}

const storeWith = (theme: "system" | "dark" | "light") =>
  createPreferencesStore(
    { preferences: { ...DEFAULT_PREFERENCES, theme } },
    { preferences: async () => undefined },
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useShownTheme (#1169, #1970)", () => {
  it("shows the appearance chosen, whatever the computer's, in the window too", () => {
    computer(true);
    const { result } = renderHook(() => useShownTheme(storeWith("light")));
    expect(result.current).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("follows the computer's setting for Same as my computer, as it changes", () => {
    const setting = computer(true);
    const { result } = renderHook(() => useShownTheme(storeWith("system")));
    expect(result.current).toBe("dark");
    act(() => setting.flip());
    expect(result.current).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("shows a new choice at once", () => {
    computer(false);
    const store = storeWith("light");
    const { result } = renderHook(() => useShownTheme(store));
    act(() => store.change({ theme: "dark" }));
    expect(result.current).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
