import { toast } from "@webforge/editor-ui";
import type { SiteDoc } from "@webforge/model";
import {
  createItemPreviews,
  type ItemContext,
  ownItemContext,
  previewContext,
} from "../add/index.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { whenClosed } from "../editor/first-tips.js";
import { itemCssThrough } from "../editor/ItemCssView.js";
import { themePreviewOf } from "../editor/theme-preview.js";
import { TipPlaces } from "../editor/window-services.js";
import { canvasSettingsContext } from "../site-settings/index.js";
import { registerOwnThemes } from "./register-own-themes.js";
import { registerThemePanel } from "./register-theme-panel.js";
import { registerThemeStudio } from "./register-theme-studio.js";
import { createStudio } from "./studio/studio-state.js";
import { registerStyleDialog } from "./style/register-style-dialog.js";
import { createStyleDialog } from "./style/style-state.js";
import { registerThemeCommands } from "./theme-commands.js";

/**
 * The Theme tab (2.3a) and Theme Studio (2.3b), Site → Theme… and Theme Studio… (#452, #1016), My themes
 * (2.23): the person's own themes, kept on this computer, and *Style this ‹kind›…* (3.13a), whose
 * changes can become the theme's look for a kind.
 */
export const themePanelArea: Area<WindowContext> = {
  id: "themePanel",
  uses: [TipPlaces],
  register: ({
    api,
    panels,
    commands,
    windowDialogs,
    session,
    preferences,
    siteWide,
    ownThemes,
    use,
  }) => {
    const tips = use(TipPlaces);
    // The previews at the top of *Style this ‹kind›…* and Theme Studio (3.13a, CT-11), drawn by the
    // canvas's CSS compiler, as the Add panel's are: made once, as the window's areas register once.
    const previewSource: Parameters<typeof createItemPreviews>[0] = {
      library: session.library,
      theme: () => session.history.document.getState().theme,
      compileCss: (request) => api.canvas.compileCss(request),
      // A preview shown draws again as the theme changes (#613).
      subscribe: (listener: () => void) => session.history.document.subscribe(listener),
      // A colour being dragged shows on the sample page at once (5.30).
      themePreview: themePreviewOf(session),
    };
    // Style This draws the person's own item with the canvas's Site Settings (#1772): a new context
    // once they change, which draws the preview shown again.
    let drawnFrom:
      | { readonly settings: SiteDoc["settings"]; readonly context: ItemContext }
      | undefined;
    const ownContext = () => {
      const { settings } = session.history.document.getState();
      if (drawnFrom?.settings !== settings) {
        drawnFrom = { settings, context: ownItemContext(canvasSettingsContext(settings)) };
      }
      return drawnFrom.context;
    };
    const itemPreviews = createItemPreviews(previewSource, ownContext);
    // Theme Studio draws each kind and its sample page with sample details (#1450): a Social links'
    // profiles, a post's tags. The site's own were never drawn there.
    const studioPreviews = createItemPreviews(previewSource, previewContext());
    const studio = createStudio();
    // The first Theme Studio's tip (OB-4), once it has closed.
    const stopTip = whenClosed(
      studio.subscribe,
      () => studio.getState().open,
      () => tips.reached("themeStudio"),
    );
    const removePanel = registerThemePanel(
      panels,
      session,
      siteWide,
      studio,
      ownThemes,
      () => api.fonts,
      preferences,
    );
    const removeCommands = registerThemeCommands(commands, panels, studio);
    const removeStudio = registerThemeStudio(windowDialogs, session, studio, {
      siteWide,
      ownThemes,
      itemPreviews: studioPreviews,
    });
    const removeOwn = registerOwnThemes(windowDialogs, session, ownThemes);
    const removeStyle = registerStyleDialog(
      windowDialogs,
      commands,
      session,
      preferences,
      createStyleDialog(),
      {
        asks: {
          siteWide,
          theme: { siteWide, names: ownThemes, notify: (message) => toast(message) },
          notify: (message) => toast(message),
        },
        itemPreviews,
        itemCss: itemCssThrough(api),
      },
    );
    return () => {
      stopTip();
      removeStyle();
      removeOwn();
      removeStudio();
      removeCommands();
      removePanel();
    };
  },
};
