import type { IpcMain } from "electron";
import { z } from "zod";
import {
  applyPreferencesChange,
  DEFAULT_PREFERENCES,
  type Preferences,
  type PreferencesChange,
  preferencesSchema,
  prefsChannels,
} from "../shared/ipc/prefs.js";
import type { AppFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";
import { createJsonStore } from "./json-store.js";

/** The person's editor preferences, kept in one JSON file. */
export type PreferencesStore = {
  get(): Preferences;
  /** Applies `change`, saves the file and returns all preferences. */
  set(change: PreferencesChange): Promise<Preferences>;
  /**
   * Resolves once every save asked so far is written: awaited before Webforge exits, so a panel
   * resized just before quitting keeps its size (#740).
   */
  idle(): Promise<void>;
};

/**
 * Reads the preferences in `file` (e.g. `<userData>/preferences.json`). A missing, unreadable or
 * invalid file gives the defaults, and so does each invalid field of an otherwise good file:
 * a damaged preference never stops the editor from opening. Saves go through
 * {@link createJsonStore}, one after another, so an older write can never land after a newer one;
 * a file that isn't JSON is written over, as the defaults lose nothing.
 */
export async function openPreferencesStore(file: string): Promise<PreferencesStore> {
  const store = createJsonStore(file, z.unknown().transform(parsePreferences), {
    empty: DEFAULT_PREFERENCES,
    onDamaged: "reset",
  });
  let current = await store.read().catch(() => DEFAULT_PREFERENCES);

  return {
    get: () => current,
    set(change) {
      current = preferencesSchema.parse(applyPreferencesChange(current, change));
      const snapshot = current;
      // A failed write doesn't block later ones; its caller still sees the error.
      return store.update(() => snapshot).then(() => snapshot);
    },
    idle: () => store.idle(),
  };
}

/** The preferences in `raw`, field by field, with defaults for anything missing or invalid. */
export function parsePreferences(raw: unknown): Preferences {
  if (typeof raw !== "object" || raw === null) {
    return DEFAULT_PREFERENCES;
  }
  const record = raw as Record<string, unknown>;
  const field = <K extends keyof Preferences>(key: K): Preferences[K] => {
    const parsed = preferencesSchema.shape[key].safeParse(record[key]);
    return parsed.success ? (parsed.data as Preferences[K]) : DEFAULT_PREFERENCES[key];
  };
  // Only a choice the person made: none, or an invalid one, leaves the default to the version.
  const updateChannel = field("updateChannel");
  return {
    theme: field("theme"),
    editorLevel: field("editorLevel"),
    panelLayout: field("panelLayout"),
    window: field("window"),
    canvas: field("canvas"),
    add: field("add"),
    editPanel: field("editPanel"),
    versionsKept: field("versionsKept"),
    onboarding: field("onboarding"),
    interfaceZoom: field("interfaceZoom"),
    reportDraft: field("reportDraft"),
    ...(updateChannel === undefined ? {} : { updateChannel }),
  };
}

/**
 * Serves `prefs:get` and `prefs:set`. `onChange` runs after each change, e.g. to recolour the
 * native window controls when the theme changes.
 */
export function registerPreferencesHandlers(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  store: Pick<PreferencesStore, "get" | "set">,
  onChange: (preferences: Preferences) => void,
): void {
  registerDomain(ipc, isTrustedSender, prefsChannels, {
    get: () => store.get(),
    set: async (change) => {
      const preferences = await store.set(change);
      onChange(preferences);
      return preferences;
    },
  });
}

/** What the preferences' feature is built from. */
export type PreferencesFeatureDeps = {
  /** The preferences, once read: Electron is ready, before any IPC handler is registered. */
  readonly preferences: () => PreferencesStore | undefined;
  /** Starts the windows following the preferences from these (`MainWindows.follow`, #1169). */
  readonly follow: (initial: Preferences) => (next: Preferences) => void;
  /** Anything else a change reaches, such as the update channel the person chose (5.2). */
  readonly onChange: (next: Preferences) => void;
};

/**
 * The person's preferences as a feature (#2003): their calls, the windows following them from the
 * start, and their last writes before Webforge exits, so a panel resized just before quitting
 * keeps its size (#740). Registered once they've been read, which `startApp` does first.
 */
export function preferencesFeature(deps: PreferencesFeatureDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      const store = deps.preferences();
      if (store === undefined) {
        throw new Error("The preferences' calls were registered before the preferences were read");
      }
      const followWindows = deps.follow(store.get());
      registerPreferencesHandlers(ipc, isTrustedSender, store, (next) => {
        deps.onChange(next);
        followWindows(next);
      });
    },
    quit: async () => {
      await deps.preferences()?.idle();
    },
  };
}
