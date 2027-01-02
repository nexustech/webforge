import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { leftOutCount, leftOutRule } from "@webforge/site-check";
import { createElement, useEffect } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { copyThroughMain, openThroughMain } from "../call-main.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { loadedOr } from "../editor/loaded.js";
import { createPublishRequests } from "../editor/publish-requests.js";
import { provide } from "../editor/services.js";
import {
  OnNetlify,
  OwnDrawings,
  PageSizes,
  PublishedYear,
  Publishing,
  SiteCheckIgnored,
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
  uses: [TrustedCode, SiteCheckToFix, PageSizes, SiteCheckIgnored, OwnDrawings],
  register: ({ api, commands, session, windowDialogs, panels, use }) => {
    const onNetlify = use(OnNetlify);
    const showSiteCheck = () => panels.show(SITE_CHECK_PANEL_ID);
    // At the items counted, which can be under others the panel lists first (UI rules §8.1).
    const showLeftOut = () => panels.show(SITE_CHECK_PANEL_ID, leftOutRule.id);
    const drawings = use(OwnDrawings);
    const ignored = use(SiteCheckIgnored).now;
    const publish = createPublishController({
      api,
      session,
      drawings,
      codeTrust: use(TrustedCode),
      publishedYear: use(PublishedYear),
      requests: use(Publishing),
      toFix: use(SiteCheckToFix),
      pageSizes: use(PageSizes),
      showSiteCheck,
      sessionId: siteSession,
    });
    const { outcomes } = publish;
    // Made once, as the dialog's destinations controller keeps the first it's given (#2010).
    const notify = (message: string) => toast.error(message);
    // Not over a Publish opened since, a version's perhaps, which is the person's (#2581).
    const openPublish = () => {
      if (!publish.state.getState().open) publish.open();
    };
    // Longer than most, as it's two sentences and a button (#3138).
    const notifyClosed = (message: string) =>
      toast.error(message, {
        action: { label: t("publish.netlify.openPublish"), onClick: openPublish },
        duration: 12_000,
      });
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
      // What a publish leaves out (#2937), as Site Check lists it: more is known as drawings come.
      const checking = useStore(publish.state, (state) => state.checking);
      const unchecked = useStore(publish.state, (state) => state.unchecked);
      useStore(drawings.count, (drawn) => (open && version === undefined ? drawn : 0));
      const ignoredNow = useStore(ignored);
      const leftOut = useStore(session.history.document, (site) =>
        open && version === undefined
          ? leftOutCount({ site, catalogue: drawings.catalogue() }, ignoredNow)
          : 0,
      );
      return createElement(PublishDialog, {
        open,
        ...(version === undefined
          ? { leftOut: { count: leftOut, checking, unchecked, show: showLeftOut } }
          : {}),
        unpublished:
          version === undefined
            ? { count: siteCount, show: publish.showUnpublished }
            : { count: versionCount },
        ...(version === undefined ? {} : { republishing: version.name }),
        publish: api.publish,
        netlify: { ...publish.netlify, canSignIn: signInOffered },
        sessionId: siteSession,
        notify,
        notifyClosed,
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
      // Once the window is drawn, so what it finds has somewhere to show (#3178).
      useEffect(() => publish.opened(), []);
      return createElement(PublishOutcomeDialogs, {
        state: outcomes.state,
        openLive: (operationId) =>
          void openThroughMain(() => api.publish.openLive(operationId), {
            context: "publish.open",
            failed: t("publish.live.openFailed"),
          }),
        showSiteCheck,
        copyLink: (url) => {
          void copyThroughMain(() => api.clipboard.copyText(url), {
            context: "publish.copy",
            copied: t("publish.live.copied"),
            failed: t("publish.live.copyFailed"),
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
