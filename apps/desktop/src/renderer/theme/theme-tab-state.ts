import { optionGroupKey } from "@webforge/editor-ui";
import { THEME_SETTING_GROUPS } from "@webforge/themes";
import { createStore, type StoreApi } from "zustand/vanilla";
import { themeTabGroupOf } from "./theme-tab-fields.js";

/** What the Theme tab keeps while the window is open, through a change of tab and of mode. */
export type ThemeTabState = {
  /**
   * The groups shown folded, by {@link groupKey}: those the settings say at first (TS-20), then as
   * the person leaves them. Not kept in the preferences.
   */
  readonly closed: readonly string[];
  /** A field to reveal once drawn (CT-3): scrolled to and focused, then cleared. */
  readonly field?: string | undefined;
};

/** The Edit panel's key of the group `id`: the tab's fields are all on its one list, Content's. */
const groupKey = (id: string) => optionGroupKey("content", id);

/** A Theme tab's state as the window opens. */
export const createThemeTabState = (): StoreApi<ThemeTabState> =>
  createStore<ThemeTabState>()(() => ({
    closed: THEME_SETTING_GROUPS.filter((group) => group.folded).map(({ id }) => groupKey(id)),
  }));

/** Asks the tab to show field `name`, with its group open: a folded one isn't drawn. */
export function revealField(state: StoreApi<ThemeTabState>, name: string): void {
  const group = themeTabGroupOf(name);
  const key = group === undefined ? undefined : groupKey(group);
  state.setState(({ closed }) => ({ field: name, closed: closed.filter((each) => each !== key) }));
}
