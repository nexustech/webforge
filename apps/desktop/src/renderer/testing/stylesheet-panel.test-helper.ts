import { vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import { registerStylesheetPanel } from "../stylesheet/register-stylesheet-panel.js";
import { preferencesForTest, registriesForTest, sessionWith } from "./fixtures.js";
import { fakePreloadApi } from "./preload.js";

/** The panel as the area registers it, in `level` mode. */
export function stylesheetPanelForTest(
  level: "simple" | "advanced",
  canvas: Partial<WebforgeApi["canvas"]> = {},
) {
  const session = sessionWith();
  const { panels, commands } = registriesForTest();
  const preferences = preferencesForTest({
    preferences: { editorLevel: level },
  });
  const show = vi.spyOn(panels, "show");
  const api = fakePreloadApi({ canvas });
  const remove = registerStylesheetPanel({
    session,
    panels,
    commands,
    preferences,
    canvas: () => api.canvas,
    allowListConfirmed: createStore(() => false),
  });
  return { session, panels, commands, preferences, show, remove };
}
