import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import type { ReadonlyStore } from "@webforge/history";
import { t } from "@webforge/i18n";
import type { EditorMode } from "@webforge/model";
import { useStoreWithEqualityFn } from "zustand/traditional";
import { createStore } from "zustand/vanilla";
import { applyPreferencesChange } from "../../shared/ipc/prefs.js";
import type { Preferences, PreferencesChange } from "../../shared/ipc-contract.js";
import { reportFailure } from "../log.js";

/** The person's preferences (theme, panels, canvas, Add panel) and the open site's editor mode. */
export type EditorPreferences = {
  readonly preferences: Preferences;
  /** Design or Content (M3): remembered with the open site, never an undo step. */
  readonly mode: EditorMode;
};

/**
 * The editor's preferences (R9): read by the window, the canvas toolbar, the editor, the Add panel
 * and commands alike, and changed only with {@link PreferencesStore.change} and
 * {@link PreferencesStore.changeMode}, which save what they change.
 */
export type PreferencesStore = ReadonlyStore<EditorPreferences> & {
  /** Changes some groups of preferences at once, and saves them. */
  change(update: PreferencesChange): void;
  /** Switches Design or Content mode, and remembers it with the open site. */
  changeMode(mode: EditorMode): void;
};

/**
 * Where {@link createPreferencesStore} saves changes: the preferences always, the mode with the open
 * site, and nowhere without one (the start window).
 */
export type PreferencesSaving = {
  readonly preferences: (change: PreferencesChange) => Promise<unknown>;
  readonly mode?: (mode: EditorMode) => Promise<unknown>;
};

/** The one notice that changes to the preferences aren't saved, by its words' key. */
const SAVE_FAILED = "preferences.saveFailed";

/**
 * A store for `initial`, in Design mode unless it says, that saves with `save`. Tests and stories
 * take `preferencesForTest()` (#2011).
 */
export function createPreferencesStore(
  initial: { readonly preferences: Preferences; readonly mode?: EditorMode | undefined },
  save: PreferencesSaving,
): PreferencesStore {
  const store = createStore<EditorPreferences>()(() => ({
    preferences: initial.preferences,
    mode: initial.mode ?? "design",
  }));
  // Main keeps every change, and writes them all with each save, one after another: the answer to
  // the newest save says whether they're kept, and an older one that comes late says nothing.
  let asked = 0;
  let answered = 0;
  let failing = false;
  const answers = (save: number) => {
    const newest = save > answered;
    if (newest) answered = save;
    return newest;
  };
  return {
    getState: store.getState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe,
    change(update) {
      const { preferences } = store.getState();
      store.setState({ preferences: applyPreferencesChange(preferences, update) });
      asked += 1;
      const saving = asked;
      save.preferences(update).then(
        () => {
          if (!answers(saving) || !failing) return;
          failing = false;
          toast.dismiss(SAVE_FAILED);
        },
        (error: unknown) => {
          // said: preferences.saveFailed
          reportFailure("preferences.save", error);
          // One notice, however many changes fail: a panel's edge dragged saves its width often.
          if (!answers(saving)) return;
          failing = true;
          toast.error(t(SAVE_FAILED), { id: SAVE_FAILED, ...UNTIL_CLOSED });
        },
      );
    },
    changeMode(mode) {
      if (mode === store.getState().mode) return;
      store.setState({ mode });
      // Without an open site (the starter site) the mode lasts until the window closes.
      save.mode?.(mode).catch((error: unknown) => {
        // silent: the mode has changed, and its button shows it; the next opening starts in the last
        // one saved. #3162 looks at saying so.
        reportFailure("editor-mode.save", error);
      });
    },
  };
}

/**
 * Calls `setLocked` with whether the mode locks the layout (Content mode, M3): now, and again each
 * time that changes. Returns how to stop following it.
 */
export function followLayoutLock(
  store: ReadonlyStore<EditorPreferences>,
  setLocked: (locked: boolean) => void,
): () => void {
  let locked = store.getState().mode !== "design";
  setLocked(locked);
  return store.subscribe((state) => {
    const next = state.mode !== "design";
    if (next === locked) return;
    locked = next;
    setLocked(next);
  });
}

/** The part of the preferences a component draws: it redraws only when that part changes. */
export function usePreferences<T>(
  store: ReadonlyStore<EditorPreferences>,
  selector: (state: EditorPreferences) => T,
  equals?: (a: T, b: T) => boolean,
): T {
  return useStoreWithEqualityFn(store, selector, equals);
}
