import type { AddPanelOptions } from "../add/register-add-panel.js";
import { createCommandRegistry } from "../shell/commands.js";
import { createPreferencesStore } from "../shell/preferences-store.js";

/**
 * What the Add panel is registered with (1.25), as the window gives it, for a test or a story
 * (#2011): nothing to flush, Rename and Delete that do nothing, its own command palette, no larger
 * previews, and the default preferences. `options` replaces any of them; none imports Vitest.
 */
export function addPanelOptionsForTest(options: Partial<AddPanelOptions> = {}): AddPanelOptions {
  return {
    flush: () => undefined,
    sharedActions: { rename: () => undefined, remove: () => undefined },
    preferences: createPreferencesStore(),
    commands: createCommandRegistry(),
    preview: () => null,
    ...options,
  };
}
