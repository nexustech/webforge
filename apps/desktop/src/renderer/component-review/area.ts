import { createElement } from "react";
import { ownItemContexts, removeOwnComponent } from "../add/index.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { shownPostOf } from "../editor/shown-post.js";
import { sitePostsOf } from "../editor/site-posts.js";
import { SiteWide, TrustedCode } from "../editor/window-services.js";
import { canvasImageResolver } from "../media/index.js";
import { canvasSettingsContext } from "../site-settings/index.js";
import { siteSession } from "../storage/index.js";
import { createComponentReview } from "./component-review.js";
import type { DraftPreviewSource } from "./draft-previews.js";
import { ReviewComponentDialog } from "./ReviewComponentDialog.js";

/**
 * The review of a section or an element an AI wrote (C12, #2170), which every *Keep the Code…*
 * opens for one through the code trust step (`confirmComponent`).
 */
export const componentReviewArea: Area<WindowContext> = {
  id: "componentReview",
  uses: [TrustedCode, SiteWide],
  register: ({ api, session, windowDialogs, preferences, use }) => {
    const siteWide = use(SiteWide);
    const controller = createComponentReview({
      api: api.components,
      session,
      sessionId: siteSession,
      trust: use(TrustedCode),
      remove: (id) => removeOwnComponent(session, id, siteWide),
      isLayoutLocked: () => preferences.getState().mode !== "design",
    });
    const contexts = ownItemContexts({
      siteNow: () => session.history.document.getState(),
      bindingsOf: canvasSettingsContext,
      imagesOf: canvasImageResolver,
      postsNow: sitePostsOf(session),
      postNow: shownPostOf(session),
    });
    const previews: DraftPreviewSource = {
      theme: () => session.history.document.getState().theme,
      compileCss: (request) => api.canvas.compileCss(request),
      subscribe: (listener) => session.history.document.subscribe(listener),
      context: () => contexts().context,
    };
    const removeDialog = windowDialogs.register({
      id: "componentReview",
      component: () => createElement(ReviewComponentDialog, { controller, previews, preferences }),
      close: () => controller.close(),
    });
    return disposers(() => controller.dispose(), removeDialog).dispose;
  },
};
