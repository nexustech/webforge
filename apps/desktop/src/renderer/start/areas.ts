import { aiAppsArea } from "../ai-apps/index.js";
import { disposers } from "../editor/disposers.js";
import { shellArea } from "../shell/shell-area.js";
import type { ShellArea, ShellContext } from "../shell/shell-context.js";

/**
 * The start screen's areas (#2008): the same objects the editor's window lists, so each is wired
 * once. Nothing here may pull in the editor (#896): the dependency rule
 * `renderer-shell-area-no-editor` holds this file as it does `shellArea`'s.
 */
export const START_AREAS: readonly ShellArea[] = [
  // First, so Help and its pages head the Help menu and the command box's Help group (5.4b).
  shellArea,
  // AI apps, connected from here before any site exists, ahead of asking one for a site (#1244).
  aiAppsArea,
];

/** Registers {@link START_AREAS} on `ctx`, in order; returns what removes them, in reverse. */
export function connectStartAreas(ctx: ShellContext): () => void {
  return disposers(...START_AREAS.map((area) => area.register(ctx))).dispose;
}
