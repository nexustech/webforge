import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type PublishDestination, type SiteDoc, unpublishedRoots } from "@webforge/model";
import { createElement } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { callMain } from "../call-main.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { createPublishRequests, type VersionToRepublish } from "../editor/publish-requests.js";
import { provide } from "../editor/services.js";
import { showElement } from "../editor/show-element.js";
import {
  OnNetlify,
  PublishedYear,
  Publishing,
  SiteCheckToFix,
  TrustedCode,
} from "../editor/window-services.js";
import { reportFailure } from "../log.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { SITE_CHECK_PANEL_ID } from "../site-check/index.js";
import { siteSession } from "../storage/index.js";
import { netlifyThrough } from "./netlify-api.js";
import { PublishDialog } from "./PublishDialog.js";
import { createPublishOutcomes, PublishOutcomeDialogs } from "./PublishOutcomeDialogs.js";
import { type PublishFlow, publishTo, republishTo } from "./publish-flow.js";
import { fillWebAddress } from "./web-address.js";

/** The local year `at`, an ISO time, falls in: the year an export then filled `{year}` in (F-CM-8). */
const yearOf = (at: string | undefined) =>
  at === undefined ? undefined : new Date(at).getFullYear();

/** How many elements of `site` aren't published, the outermost only (#1512). */
const countOf = (site: SiteDoc) => unpublishedRoots(site).length;

/** Whether the destinations are shown, and the saved version they'd republish, if one (4.6b). */
type Opened = { readonly open: boolean; readonly version?: VersionToRepublish };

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
    const codeTrust = use(TrustedCode);
    const publishedYear = use(PublishedYear);
    const onNetlify = use(OnNetlify);
    const requests = use(Publishing);
    const toFix = use(SiteCheckToFix);
    const opened = createStore<Opened>(() => ({ open: false }));
    // Netlify destinations (4.4b): its calls for the open site, and whether this build can sign in
    // through Netlify's page, which its OAuth client ID decides (4.2).
    const netlify = netlifyThrough(api.netlify, siteSession);
    const canSignIn = createStore<boolean>(() => false);
    api.netlify
      .status()
      .then((status) => canSignIn.setState(status.canSignIn, true))
      // Without it, only a pasted token: nothing else is held up.
      .catch((error: unknown) => reportFailure("publish.netlify", error));
    // The version stays while the dialog fades out, so its title doesn't change; each way of
    // opening it says afresh whether it republishes one.
    const close = () => opened.setState({ open: false });
    // How many elements of the version being republished aren't published (#1512), once read: a
    // version that can't be read says nothing here, as Republish says why.
    const versionUnpublished = createStore<{ readonly id: string; readonly count: number }>(() => ({
      id: "",
      count: 0,
    }));
    const countVersion = (version: VersionToRepublish) => {
      if (versionUnpublished.getState().id === version.id) return;
      versionUnpublished.setState({ id: version.id, count: 0 }, true);
      api.versions
        .readSite(siteSession(), version.id)
        .then((read) => {
          if (versionUnpublished.getState().id !== version.id) return;
          // Not read: the next Republish of it reads it again.
          if (read.status !== "ok") versionUnpublished.setState({ id: "", count: 0 }, true);
          else versionUnpublished.setState({ id: version.id, count: countOf(read.site) }, true);
        })
        .catch((error: unknown) => {
          versionUnpublished.setState({ id: "", count: 0 }, true);
          reportFailure("publish.unpublished", error);
        });
    };
    /** Selects the open site's first element that isn't published, the dialog closed (#1512). */
    const showUnpublished = () => {
      const [first] = unpublishedRoots(session.history.document.getState());
      if (first !== undefined) showElement(session, first.on, first.node.props.id);
    };
    const outcomes = createPublishOutcomes();
    const flow: PublishFlow = {
      site: () => session.history.document.getState(),
      flushCanvas: () => session.flush(),
      confirmCode: (site) => codeTrust.confirm(site),
      showSiteCheck: () => panels.show(SITE_CHECK_PANEL_ID),
      api: api.publish,
      versions: api.versions,
      sessionId: siteSession,
      askReplace: outcomes.askReplace,
      // Live now: the site shows this year where its text has `{year}` (F-CM-8), and Version
      // History lists where its versions went.
      showLive: (live, destination) => {
        publishedYear.setState(new Date().getFullYear(), true);
        requests.published();
        outcomes.showLive(live, toFix.getState());
        // A Netlify site whose visitors get its log-in page, as a new project kept private does:
        // said on Your site is live, since the API reports it live all the same (ADR 0006
        // decision 6). A check that fails says nothing.
        if (destination.kind === "netlify" && destination.siteId !== undefined) {
          netlify
            .checkAccess({ saved: destination.id }, destination.siteId)
            .then((access) => {
              if (access.status === "checked" && access.protected) {
                outcomes.markProtected(live.operationId);
              }
            })
            .catch((error: unknown) => reportFailure("publish.netlify.access", error));
        }
      },
      // Still for the version being republished, if it's one: its password is typed again there.
      showDestinations: () =>
        opened.setState(
          { open: true, ...(running === undefined ? {} : { version: running }) },
          true,
        ),
    };
    // One publish at a time: another waits for none, it's simply not started.
    let publishing = false;
    // The version the publish under way republishes, if it does.
    let running: VersionToRepublish | undefined;
    const startPublish = (destination: PublishDestination) => {
      if (publishing) return;
      publishing = true;
      const { version } = opened.getState();
      running = version;
      close();
      const run =
        version === undefined
          ? publishTo(flow, destination)
          : republishTo(flow, destination, version);
      void run.finally(() => {
        publishing = false;
        running = undefined;
      });
    };

    function Publish() {
      const { open, version } = useStore(opened);
      const signInOffered = useStore(canSignIn);
      // Counted only while it's open and publishes the open site: a number, so an edit elsewhere
      // that leaves it alone draws nothing.
      const siteCount = useStore(session.history.document, (site) =>
        open && version === undefined ? countOf(site) : 0,
      );
      const versionCount = useStore(versionUnpublished, (counted) =>
        counted.id === version?.id ? counted.count : 0,
      );
      return createElement(PublishDialog, {
        open,
        unpublished:
          version === undefined
            ? { count: siteCount, show: showUnpublished }
            : { count: versionCount },
        ...(version === undefined ? {} : { republishing: version.name }),
        publish: api.publish,
        netlify: { ...netlify, canSignIn: signInOffered },
        sessionId: siteSession,
        notify: (message) => toast.error(message),
        webAddress: () => session.history.document.getState().settings.address.url,
        onSaved: (destination) => {
          fillWebAddress(session, destination);
        },
        // Site Settings offers Netlify Forms once the site has a Netlify destination (4.2).
        onListed: (destinations) => {
          onNetlify.setState(
            destinations.some(({ kind }) => kind === "netlify"),
            true,
          );
        },
        onPublish: startPublish,
        onClose: close,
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
        showSiteCheck: () => panels.show(SITE_CHECK_PANEL_ID),
        copyLink: (url) => {
          void callMain(() => api.clipboard.copyText(url), {
            context: "publish.copy",
            failed: t("publish.live.copyFailed"),
          }).then((copied) => {
            // `copyText` resolves to null; callMain to undefined when it failed.
            if (copied !== undefined) toast.success(t("publish.live.copied"));
          });
        },
      });
    }

    const removeDialog = windowDialogs.register({ id: "publish", component: Publish, close });
    const removeOutcomes = windowDialogs.register({
      id: "publishOutcome",
      component: Outcomes,
      close: outcomes.close,
    });
    const removeCommand = commands.register({
      id: COMMAND_IDS.publish,
      label: t("command.publish"),
      menu: "file",
      run: () => opened.setState({ open: true }, true),
    });
    const removeRepublish = requests.onRepublish((version) => {
      countVersion(version);
      opened.setState({ open: true, version }, true);
    });
    return () => {
      removeRepublish();
      removeCommand();
      removeOutcomes();
      removeDialog();
    };
  },
};
