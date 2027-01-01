import { toast } from "@webforge/editor-ui";
import { createItemPreviews, ownItemContexts, previewContext } from "../add/index.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { itemCssThrough } from "../editor/editing/ItemCssView.js";
import { whenClosed } from "../editor/first-tips.js";
import { createOwnThemes } from "../editor/own-themes.js";
import { provide } from "../editor/services.js";
import { shownPostOf } from "../editor/shown-post.js";
import { sitePostsOf } from "../editor/site-posts.js";
import { themePreviewOf } from "../editor/theme-preview.js";
import { OwnThemes, SiteWide, TipPlaces } from "../editor/window-services.js";
import { canvasImageResolver } from "../media/index.js";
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
  uses: [TipPlaces, SiteWide],
  // My themes (2.23): one list for the window, which the Theme tab and a colour field both change.
  provides: [
    provide(OwnThemes, ({ api }) =>
      createOwnThemes(() => api.themes, {
        notify: (message) => toast.error(message),
        tell: (message) => toast(message),
      }),
    ),
  ],
  register: ({ api, panels, commands, windowDialogs, session, preferences, use }) => {
    const tips = use(TipPlaces);
    const siteWide = use(SiteWide);
    const ownThemes = use(OwnThemes);
    // The previews at the top of *Style this ‹kind›…* and Theme Studio (3.13a, CT-11), drawn by the
    // canvas's CSS compiler, as the Add panel's are: made once, as the window's areas register once.
    const previewSource: Parameters<typeof createItemPreviews>[0] = {
      // The site's components when a preview is drawn (#2158).
      library: () => session.library,
      theme: () => session.history.document.getState().theme,
      compileCss: (request) => api.canvas.compileCss(request),
      // A preview shown draws again as the theme changes (#613).
      subscribe: (listener: () => void) => session.history.document.subscribe(listener),
      // A colour being dragged shows on the sample page at once (5.30).
      themePreview: themePreviewOf(session),
    };
    // Style This draws the person's own item with the canvas's Site Settings (#1772), pictures
    // (#2837), posts (#2856) and post shown (#2904): a new context once one changes, which draws the
    // preview shown again.
    const itemPreviews = createItemPreviews(
      previewSource,
      ownItemContexts({
        siteNow: () => session.history.document.getState(),
        bindingsOf: canvasSettingsContext,
        imagesOf: canvasImageResolver,
        postsNow: sitePostsOf(session),
        postNow: shownPostOf(session),
      }),
    );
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
    const removePanel = registerThemePanel(panels, session, {
      siteWide,
      studio,
      ownThemes,
      fonts: () => api.fonts,
    });
    const removeCommands = registerThemeCommands(commands, panels, studio);
    const removeStudio = registerThemeStudio(windowDialogs, session, {
      studio,
      siteWide,
      ownThemes,
      itemPreviews: studioPreviews,
      fonts: () => api.fonts,
    });
    const removeOwn = registerOwnThemes(windowDialogs, session, { ownThemes, unload: window });
    const removeStyle = registerStyleDialog(windowDialogs, session, {
      commands,
      preferences,
      state: createStyleDialog(),
      asks: { siteWide, names: ownThemes, notify: (message) => toast(message) },
      // The first device shown says what the previews show, once (#1785).
      itemPreviews: (node, device, note) => itemPreviews(node, device, undefined, note),
      itemCss: itemCssThrough(api),
    });
    return disposers(removePanel, removeCommands, removeStudio, removeOwn, removeStyle, stopTip)
      .dispose;
  },
};
