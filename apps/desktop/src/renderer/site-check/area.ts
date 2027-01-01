import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createElement } from "react";
import { createStore } from "zustand/vanilla";
import { AnsweredFalse, callMain, openThroughMain } from "../call-main.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import {
  ItemToShow,
  type MeasuredSite,
  OnNetlify,
  OwnDrawings,
  PageSettings,
  PageSizes,
  PublishedYear,
  Publishing,
  SiteCheckIgnored,
  SiteCheckToFix,
  TipPlaces,
  TrustedCode,
} from "../editor/window-services.js";
import { siteSession } from "../storage/index.js";
import { BundleDialog, createBundleConfirm } from "./bundle.js";
import { checkPageSizes } from "./check-page-sizes.js";
import { registerSiteCheckPanel } from "./register-site-check-panel.js";

/**
 * Site Check (3.6, F-CHK-1): its panel in the bottom drawer, checking the open site as it changes,
 * with what the person ignored remembered with the site, and Download and bundle's question (3.9).
 */
export const siteCheckArea: Area<WindowContext> = {
  id: "siteCheck",
  // What the person ignored, as the site's UI state kept it when the window opened (R9).
  provides: [
    provide(SiteCheckIgnored, ({ api, siteUiState }: WindowContext) => {
      // Whether the person has been told this site is read-only: once a window (#2077).
      let toldReadOnly = false;
      return {
        now: createStore<ReadonlySet<string>>()(() => new Set(siteUiState?.siteCheckIgnored)),
        // Not remembered, the change is logged, and Site Check puts the list back and says so
        // (`putBack`), unless a later change holding it is saved instead (#2077).
        save: async (ignored: readonly string[]) => {
          // said: siteCheck.ignore.failed
          const result = await callMain(
            async () => {
              const answer = await api.project.setUiState(siteSession(), {
                siteCheckIgnored: [...ignored],
              });
              if (answer.status === "failed" && answer.reason === "unknown") {
                throw new AnsweredFalse(answer.reason);
              }
              return answer;
            },
            { context: "siteCheck.ignored" },
          );
          if (result === undefined) return false;
          // A read-only site can't remember anything, which isn't a failure: what the person
          // ignored stands while it's open, and they're told once how to keep it.
          if (result.status === "failed" && result.reason === "read-only" && !toldReadOnly) {
            toldReadOnly = true;
            toast.error(t("siteCheck.ignore.readOnly"));
          }
          // Saved, read-only, or the window's site closed or replaced (`no-site`,
          // `stale-session`), where there's nothing to remember it with and nothing to put back.
          return true;
        },
        putBack: () => toast.error(t("siteCheck.ignore.failed")),
      };
    }),
    // What the latest check lists to fix, for the export's and Publish's reports (#1171).
    provide(SiteCheckToFix, () => createStore<number>()(() => 0)),
    // The latest build's page sizes (#2286), for its section: forgotten as the site closes.
    provide(PageSizes, () => createStore<MeasuredSite | undefined>()(() => undefined)),
  ],
  uses: [
    PublishedYear,
    Publishing,
    OnNetlify,
    TrustedCode,
    TipPlaces,
    PageSettings,
    OwnDrawings,
    ItemToShow,
  ],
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
    const pageSizes = use(PageSizes);
    const removePanel = registerSiteCheckPanel(panels, {
      session,
      drawings: use(OwnDrawings),
      settings,
      commands,
      pageSettings: use(PageSettings),
      itemToShow: use(ItemToShow),
      titleBar: commands,
      // A guide's page (3.17), by its name: main knows the address.
      openGuide: (guide) => {
        // Told whether it answers that it didn't open or fails: the person asked for it (#2077).
        void openThroughMain(() => api.app.openGuide(guide), {
          context: "siteCheck.guide",
          failed: t("siteCheck.guide.failed"),
        });
      },
      ignored: siteCheckIgnored.now,
      saveIgnored: siteCheckIgnored.save,
      onIgnoredPutBack: siteCheckIgnored.putBack,
      allowListConfirmed: codeTrust.allowListConfirmed,
      publishedYear,
      onNetlify,
      // The first *Must fix* the person sees (OB-4).
      onMustFixSeen: () => tips.reached("mustFix"),
      // Write One… for a missing description or alt text, while the assistant is on (#873).
      assistant: { api: api.assistant, sessionId: siteSession() },
      toFix: use(SiteCheckToFix),
      pageSizes: {
        measured: pageSizes,
        commands,
        publishing: use(Publishing).running,
        untrustedPieces: codeTrust.untrustedPieces,
        onTrusted: codeTrust.onTrusted,
        run: () =>
          checkPageSizes({
            flushCanvas: () => session.flush(),
            site: () => session.history.document.getState(),
            library: () => session.library,
            api: api.site,
            sessionId: siteSession,
            codeTrust,
            measured: (measured) => pageSizes.setState(measured, true),
          }),
      },
      bundle: {
        confirm: question.confirm,
        download: (url) => api.site.bundleFile(siteSession(), url),
        notify: (message) => toast.error(message),
      },
    });
    return disposers(removeDialog, removePanel).dispose;
  },
};
