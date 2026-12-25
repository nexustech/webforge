import type { StoreApi } from "zustand/vanilla";
import type { FontsApi } from "../../shared/ipc/fonts.js";
import type { ItemPreviews } from "../editor/areas.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { OwnThemes } from "../editor/own-themes.js";
import type { WindowDialogRegistry } from "../shell/window-dialogs.js";
import type { StudioState } from "./studio/studio-state.js";
import { ThemeStudio } from "./studio/ThemeStudio.js";
import type { ThemeSiteWide } from "./theme-edits.js";

/** What Theme Studio asks with, keeps and draws, and whether it's open. */
type ThemeStudioDeps = {
  /** Theme Studio's state (2.3b): open, and on which section. */
  readonly studio: StoreApi<StudioState>;
  readonly siteWide: ThemeSiteWide;
  readonly ownThemes: OwnThemes;
  /** Its preview strip's drawings, on Desktop and Mobile, before and after a draft look (CT-11). */
  readonly itemPreviews: ItemPreviews;
  /** The computer's fonts for the font picker: the preload API's (#668). */
  readonly fonts: () => FontsApi;
};

/**
 * Adds Theme Studio (2.3b) to the window's dialogs: drawn once, whatever the panels show, so the
 * Theme tab's button and Site → Theme Studio… open it from anywhere (#457 review). Returns a
 * function that removes it.
 */
export function registerThemeStudio(
  dialogs: WindowDialogRegistry,
  session: EditorSession,
  { studio, siteWide, ownThemes, itemPreviews, fonts }: ThemeStudioDeps,
): () => void {
  function Studio() {
    return (
      <ThemeStudio
        session={session}
        studio={studio}
        siteWide={siteWide}
        ownThemes={ownThemes}
        itemPreviews={itemPreviews}
        fonts={fonts}
      />
    );
  }
  return dialogs.register({
    id: "themeStudio",
    component: Studio,
    // An error's message closes it, so the Site menu opens it again (#1320).
    close: () => studio.setState({ open: false }),
  });
}
