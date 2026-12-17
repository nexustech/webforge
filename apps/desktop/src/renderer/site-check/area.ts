import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createElement } from "react";
import { createStore } from "zustand/vanilla";
import { AnsweredFalse, callMain, openThroughMain } from "../call-main.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import {
  OnNetlify,
  PageSettings,
  PublishedYear,
  SiteCheckIgnored,
  SiteCheckToFix,
  TipPlaces,
  TrustedCode,
} from "../editor/window-services.js";
import { siteSession } from "../storage/index.js";
import { BundleDialog, createBundleConfirm } from "./bundle.js";
import { registerSiteCheckPanel } from "./register-site-check-panel.js";

/**
 * Site Check (3.6, F-CHK-1): its panel in the bottom drawer, checking the open site as it changes,
 * with what the person ignored remembered with the site, and Download and bundle's question (3.9).
 */
export const siteCheckArea: Area<WindowContext> = {
  id: "siteCheck",
  // What the person ignored, as the site's UI state kept it when the window opened (R9).
  provides: [
    provide(SiteCheckIgnored, ({ api, siteUiState }: WindowContext) => ({
      initial: siteUiState?.siteCheckIgnored ?? [],
      // Told when it can't be remembered: the person changed it, and it would come back unsaid
      // the next time the site opens (#2077). A read-only site can't remember anything: what the
      // person ignored stands while it's open, and they're told how to keep it.
      save: async (ignored: readonly string[]) => {
        let readOnly = false;
        const saved = await callMain(
          async () => {
            const result = await api.project.setUiState(siteSession(), {
              siteCheckIgnored: [...ignored],
            });
            if (result.status === "saved") return true;
            readOnly = result.reason === "read-only";
            throw new AnsweredFalse(result.reason);
          },
          {
            context: "siteCheck.ignored",
            failed: () => t(readOnly ? "siteCheck.ignore.readOnly" : "siteCheck.ignore.failed"),
          },
        );
        return (saved ?? false) || readOnly;
      },
    })),
    // What the latest check lists to fix, for the export's and Publish's reports (#1171).
    provide(SiteCheckToFix, () => createStore<number>()(() => 0)),
  ],
  uses: [PublishedYear, OnNetlify, TrustedCode, TipPlaces, PageSettings],
  register: ({ api, panels, session, settings, commands, windowDialogs, use }) => {
    const siteCheckIgnored = use(SiteCheckIgnored);
    const codeTrust = use(TrustedCode);
    const tips = use(TipPlaces);
    const publishedYear = use(PublishedYear);
    const onNetlify = use(OnNetlify);
    // Download and bundle's question (3.9), drawn once in the window.
    const question = createBundleConfirm();
    const removeDialog = windowDialogs.register({
      id: "bundleFile",
      component: () => createElement(BundleDialog, { state: question.state }),
      close: () => question.state.getState().question?.answer(false),
    });
    const removePanel = registerSiteCheckPanel(panels, {
      session,
      settings,
      commands,
      pageSettings: use(PageSettings),
      titleBar: commands,
      // A guide's page (3.17), by its name: main knows the address.
      openGuide: (guide) => {
        // Told whether it answers that it didn't open or fails: the person asked for it (#2077).
        void openThroughMain(() => api.app.openGuide(guide), {
          context: "siteCheck.guide",
          failed: t("siteCheck.guide.failed"),
        });
      },
      ignored: siteCheckIgnored.initial,
      saveIgnored: siteCheckIgnored.save,
      allowListConfirmed: codeTrust.allowListConfirmed,
      publishedYear,
      onNetlify,
      // The first *Must fix* the person sees (OB-4).
      onMustFixSeen: () => tips.reached("mustFix"),
      // Write One… for a missing description or alt text, while the assistant is on (#873).
      assistant: { api: api.assistant, sessionId: siteSession() },
      toFix: use(SiteCheckToFix),
      bundle: {
        confirm: question.confirm,
        download: (url) => api.site.bundleFile(siteSession(), url),
        notify: (message) => toast.error(message),
      },
    });
    return disposers(removeDialog, removePanel).dispose;
  },
};
