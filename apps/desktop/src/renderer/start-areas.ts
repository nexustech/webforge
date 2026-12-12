import { aiAppsArea } from "./ai-apps/area.js";
import { disposers } from "./editor/disposers.js";
import { settingsArea } from "./settings/area.js";
import { shellArea } from "./shell/shell-area.js";
import type { ShellArea, StartContext } from "./shell/shell-context.js";
import { siteCommandsArea } from "./start/register-site-commands.js";

/**
 * The start screen's areas (#2008), its composition root as `areas.ts` is the editor's window's: the
 * same objects that lists, so each is wired once. Nothing here may pull in the editor (#896):
 * `e2e/app/startup.spec.ts` holds the start screen's first load in the built app. The dependency
 * rule holds `shellArea` alone, as Settings and the site commands reach the editor only through an
 * area's index and type-only imports, which it follows and the bundler doesn't.
 */
export const START_AREAS: readonly ShellArea<StartContext>[] = [
  // First, so Help and its pages head the Help menu and the command box's Help group (5.4b).
  shellArea,
  // New Site, Open Site, Open Recent and the rest, and Try an Example (3.18, PG-3).
  siteCommandsArea,
  // Settings' app parts: its look, devices and updates can be set before any site is open (#1016).
  settingsArea,
  // AI apps, connected from here before any site exists, ahead of asking one for a site (#1244).
  // After Settings, as in `WINDOW_AREAS`: the command box lists commands as they're registered.
  aiAppsArea,
];

/** Registers {@link START_AREAS} on `ctx`, in order; returns what removes them, in reverse. */
export function connectStartAreas(ctx: StartContext): () => void {
  return disposers(...START_AREAS.map((area) => area.register(ctx))).dispose;
}
