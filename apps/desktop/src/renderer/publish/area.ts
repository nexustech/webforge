import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createElement } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { callMain } from "../call-main.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { loadedOr } from "../editor/loaded.js";
import { createPublishRequests } from "../editor/publish-requests.js";
import { provide } from "../editor/services.js";
import {
  OnNetlify,
  PublishedYear,
  Publishing,
  SiteCheckToFix,
  TrustedCode,
} from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { SITE_CHECK_PANEL_ID } from "../site-check/index.js";
import { siteSession } from "../storage/index.js";
import { PublishDialog } from "./PublishDialog.js";
import { PublishOutcomeDialogs } from "./PublishOutcomeDialogs.js";
import { createPublishController, unpublishedCount } from "./publish-controller.js";
import { fillWebAddress } from "./web-address.js";

/** The local year `at`, an ISO time, falls in: the year an export then filled `{year}` in (F-CM-8). */
const yearOf = (at: string | undefined) =>
  at === undefined ? undefined : new Date(at).getFullYear();

/**
 * Publish (F-PB-1, 4.4a, 4.5): the title bar's Publish button, File → Publish… and Mod+U open the
 * site's publish destinations, drawn in the window; each one's Publish publishes the site there,
 * one publish at a time, ending in *Your site is live*. A destination saved with a web address
 * fills Site Settings' when the site has none, as one undo step. Version History's Republish…
 * (4.6b) opens the same destinations, each one's Republish publishing that version there.
 */
export const publishArea: Area<WindowContext> = {
  id: "publish",
  // What the site's UI state said when the window opened (R9), then what this window's publishes
  // and destinations say.
  provides: [
    provide(PublishedYear, ({ siteUiState }: WindowContext) =>
      createStore<number | undefined>(() => yearOf(siteUiState?.lastPublishedAt)),
    ),
    provide(OnNetlify, ({ siteUiState }: WindowContext) =>
      createStore<boolean>(() => siteUiState?.onNetlify === true),
    ),
    provide(Publishing, () => createPublishRequests()),
  ],
  uses: [TrustedCode, SiteCheckToFix],
  register: ({ api, commands, session, windowDialogs, panels, use }) => {
    const onNetlify = use(OnNetlify);
    const showSiteCheck = () => panels.show(SITE_CHECK_PANEL_ID);
    const publish = createPublishController({
      api,
      session,
      codeTrust: use(TrustedCode),
      publishedYear: use(PublishedYear),
      requests: use(Publishing),
      toFix: use(SiteCheckToFix),
      showSiteCheck,
      sessionId: siteSession,
    });
    const { outcomes } = publish;
    // Made once: the dialog reads its destinations again when these change, so new ones each time
    // it's drawn would read them again at each redraw.
    const notify = (message: string) => toast.error(message);
    // Site Settings offers Netlify Forms once the site has a Netlify destination (4.2).
    const onListed = (destinations: readonly { readonly kind: string }[]) => {
      onNetlify.setState(
        destinations.some(({ kind }) => kind === "netlify"),
        true,
      );
    };

    function Publish() {
      // Each by itself, so reading Netlify's sign-in draws nothing else again.
      const open = useStore(publish.state, (state) => state.open);
      const version = useStore(publish.state, (state) => state.version);
      const signInOffered = useStore(publish.state, (state) => loadedOr(state.canSignIn, false));
      // Counted only while it's open and publishes the open site: a number, so an edit elsewhere
      // that leaves it alone draws nothing.
      const siteCount = useStore(session.history.document, (site) =>
        open && version === undefined ? unpublishedCount(site) : 0,
      );
      const versionCount = useStore(publish.state, ({ versionUnpublished }) =>
        versionUnpublished.id === version?.id ? loadedOr(versionUnpublished.count, 0) : 0,
      );
      return createElement(PublishDialog, {
        open,
        unpublished:
          version === undefined
            ? { count: siteCount, show: publish.showUnpublished }
            : { count: versionCount },
        ...(version === undefined ? {} : { republishing: version.name }),
        publish: api.publish,
        netlify: { ...publish.netlify, canSignIn: signInOffered },
        sessionId: siteSession,
        notify,
        webAddress: () => session.history.document.getState().settings.address.url,
        onSaved: (destination) => {
          fillWebAddress(session, destination);
        },
        onListed,
        onPublish: publish.publish,
        onClose: publish.close,
      });
    }

    function Outcomes() {
      return createElement(PublishOutcomeDialogs, {
        state: outcomes.state,
        openLive: (operationId) => {
          const failed = t("publish.live.openFailed");
          void callMain(() => api.publish.openLive(operationId), {
            context: "publish.open",
            failed,
          }).then((opened) => {
            if (opened === false) toast.error(failed);
          });
        },
        showSiteCheck,
        copyLink: (url) => {
          void callMain(() => api.clipboard.copyText(url).then(() => true), {
            context: "publish.copy",
            failed: t("publish.live.copyFailed"),
          }).then((copied) => {
            if (copied === true) toast.success(t("publish.live.copied"));
          });
        },
      });
    }

    return disposers(
      windowDialogs.register({ id: "publish", component: Publish, close: publish.close }),
      windowDialogs.register({ id: "publishOutcome", component: Outcomes, close: outcomes.close }),
      commands.register({
        id: COMMAND_IDS.publish,
        label: t("command.publish"),
        menu: "file",
        run: publish.open,
      }),
      publish.dispose,
    ).dispose;
  },
};
