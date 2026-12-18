import { toast } from "@webforge/editor-ui";
import type { Area, EditorContext, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import { AskingFirst, PageSettings, PublishedYear, SiteWide } from "../editor/window-services.js";
import { connectCanvasItem } from "./canvas-item.js";
import { connectCanvasPosts } from "./canvas-posts.js";
import { registerPageCommands } from "./page-commands.js";
import { createPageSettings, registerPageSettingsCommand } from "./page-settings-command.js";
import { registerSitePanel } from "./register-site-panel.js";

/** The post shown, in its Blog's design, and the site's posts in Latest posts, on the canvas (6.10a, 6.10b). */
export const canvasItemArea: Area<EditorContext> = {
  id: "canvasItem",
  register: ({ engine, session }) =>
    engine.whileMounted(({ engine: canvas }) => {
      const stopItem = connectCanvasItem(canvas, session);
      const stopPosts = connectCanvasPosts(canvas, session);
      return disposers(stopItem, stopPosts).dispose;
    }),
};

/** The Site panel's Pages and Menu (2.20, B1). */
export const sitePanelArea: Area<WindowContext> = {
  id: "sitePanel",
  uses: [PublishedYear, SiteWide, AskingFirst],
  register: ({ api, panels, session, use }) =>
    registerSitePanel(panels, session, {
      siteWide: use(SiteWide),
      askFirst: use(AskingFirst),
      publishedYear: use(PublishedYear),
      imports: {
        chooseFiles: () => api.posts.chooseFiles(),
        notify: (message, failed, description) =>
          failed ? toast.error(message) : toast.success(message, { description }),
      },
    }),
};

/** The command palette's Go to page (1.34, F-ED-26), and Page Settings… for the page shown (3.17). */
export const pageCommandsArea: Area<WindowContext> = {
  id: "pageCommands",
  // Page Settings on a tab, for Site Check's Fixes and Find's results (#1443).
  provides: [provide(PageSettings, ({ session }: WindowContext) => createPageSettings(session))],
  uses: [PublishedYear],
  register: ({ commands, session, windowDialogs, use }) => {
    const publishedYear = use(PublishedYear);
    const removeGoTo = registerPageCommands(commands, session);
    const removeSettings = registerPageSettingsCommand(commands, session, {
      windowDialogs,
      published: () => publishedYear.getState() !== undefined,
      pageSettings: use(PageSettings),
    });
    return disposers(removeGoTo, removeSettings).dispose;
  },
};
