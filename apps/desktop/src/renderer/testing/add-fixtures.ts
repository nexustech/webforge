import type { ComponentId } from "@webforge/model";
import { createStore } from "zustand/vanilla";
import type { AddPanelOptions } from "../add/register-add-panel.js";
import { registriesForTest } from "./fixtures.js";

/**
 * What the Add panel is registered with (1.25), as the window gives it, for a test or a story
 * (#2011): nothing to flush, Rename and Delete that do nothing, the command palette and default
 * preferences of {@link registriesForTest}, no larger previews and no Blog. `options` replaces any of them;
 * none imports Vitest.
 */
export function addPanelOptionsForTest(options: Partial<AddPanelOptions> = {}): AddPanelOptions {
  const { commands, preferences } = registriesForTest();
  return {
    flush: () => undefined,
    sharedActions: { rename: () => undefined, remove: () => undefined },
    ownActions: {
      addFromFile: () => undefined,
      keepCode: () => undefined,
      remove: () => undefined,
    },
    notKept: createStore<ReadonlySet<ComponentId>>(() => new Set()),
    preferences,
    commands,
    preview: () => null,
    postsNow: () => undefined,
    ...options,
  };
}
