import { t } from "@webforge/i18n";
import { openThroughMain } from "../call-main.js";
import type { Area, EditorContext, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import { AssistantSettingsRequest, TrustedCode } from "../editor/window-services.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import { siteSession } from "../storage/index.js";
import { businessDraftOverlay, rewriteOverlay } from "./assistant-overlays.js";
import { registerAssistantExamples } from "./register-assistant-examples.js";
import { registerAssistantPanel } from "./register-assistant-panel.js";
import { registerAssistantSettings } from "./register-assistant-settings.js";

/**
 * The assistant (6.9c, UX-28, ADR 0026): its panel, a conversation on the open site with the model the
 * person chose through main's `assistant` domain, in the left column; *Settings › Assistant*; and
 * *Things You Can Ask* (5.21, OL-8), from the panel and from Help.
 */
export const assistantPanelArea: Area<WindowContext> = {
  id: "assistantPanel",
  uses: [TrustedCode],
  provides: [provide(AssistantSettingsRequest, () => createDialogRequest())],
  register: ({ api, commands, panels, session, settings, windowDialogs, use }) => {
    // Settings › Assistant and its dialog, which the panel's Set Up opens too.
    const request = use(AssistantSettingsRequest);
    const removeSettings = registerAssistantSettings(
      settings,
      windowDialogs,
      api.assistant,
      request,
    );
    const panel = registerAssistantPanel({
      panels,
      session,
      api: api.assistant,
      untrustedComponents: use(TrustedCode).untrustedComponents,
      reviewComponent: (id) => void use(TrustedCode).confirmComponent(id),
      sessionId: siteSession(),
      openSettings: () => request.open(),
      // OpenRouter's page for credit (5.20), by its name: main knows the address.
      openCredits: () => {
        // Told whether it answers that it didn't open or fails: the person asked for it (#2077).
        void openThroughMain(() => api.app.openGuide("openRouterCredits"), {
          context: "assistant.credits",
          failed: t("assistant.error.action.creditsFailed"),
        });
      },
      openExamples: () => examples.open(),
    });
    const examples = registerAssistantExamples(commands, windowDialogs, panel.tryExample);
    return () => {
      examples.remove();
      panel.remove();
      removeSettings();
    };
  },
};

/**
 * The writing help on the canvas (#873) and the business details' draft (5.20): what the editor
 * draws for the assistant, with its engine (#2006).
 */
export const assistantOverlaysArea: Area<EditorContext> = {
  id: "assistantOverlays",
  uses: [AssistantSettingsRequest],
  register: ({ api, overlays, use }) =>
    disposers(
      overlays.register({ id: "rewrite", component: rewriteOverlay(api) }),
      overlays.register({
        id: "businessDraft",
        component: businessDraftOverlay(api, use(AssistantSettingsRequest).open),
      }),
    ).dispose,
};
