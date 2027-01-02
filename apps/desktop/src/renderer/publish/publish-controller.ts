import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type PublishDestination, type SiteDoc, unpublishedRoots } from "@webforge/model";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { SettledPublish } from "../../shared/ipc/publish.js";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import { callMain } from "../call-main.js";
import type { CodeTrust } from "../editor/code-trust.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createGenerations } from "../editor/generations.js";
import type { Loaded } from "../editor/loaded.js";
import type { OwnDrawings } from "../editor/own-drawings.js";
import type { PublishRequests, VersionToRepublish } from "../editor/publish-requests.js";
import { showElement } from "../editor/show-element.js";
import type { MeasuredSite } from "../editor/window-services.js";
import { reportFailure } from "../log.js";
import { netlifyThrough } from "./netlify-api.js";
import { createPublishOutcomes, type PublishOutcomes } from "./PublishOutcomeDialogs.js";
import { type PublishFlow, publishTo, republishTo } from "./publish-flow.js";
import { placeOf, saySettled } from "./publish-notices.js";

/** How many elements of `site` aren't published, the outermost only (#1512). */
export const unpublishedCount = (site: SiteDoc) => unpublishedRoots(site).length;

/**
 * What the Publish dialog shows: whether it's open, the saved version it'd republish, if one
 * (4.6b), whether this build can sign in to Netlify through its page (4.2), how many elements of
 * the version being republished aren't published (#1512), and whether what a publish of the open
 * site leaves out is still being found out.
 */
type PublishState = {
  readonly open: boolean;
  readonly version: VersionToRepublish | undefined;
  readonly canSignIn: Loaded<boolean>;
  readonly versionUnpublished: { readonly id: string; readonly count: Loaded<number> };
  /** Whether main is drawing the open site's own components, to say what's left out (#2937). */
  readonly checking: boolean;
  /** Whether that couldn't be found out, as the dialog opened (#3138). */
  readonly unchecked: boolean;
};

/** What the controller works with: main, the open site, and the services Publish uses. */
export type PublishControllerDeps = {
  readonly api: Pick<WebforgeApi, "publish" | "versions" | "netlify">;
  readonly session: Pick<EditorSession, "history" | "ui" | "showPage" | "select" | "flush">;
  /** What's known of the drawings of the site's own components, and where main's go (C5). */
  readonly drawings: Pick<OwnDrawings, "catalogueForPublish" | "told">;
  readonly codeTrust: Pick<CodeTrust, "confirm">;
  /** The year the site was last published in, set as a publish goes live (F-CM-8). */
  readonly publishedYear: StoreApi<number | undefined>;
  readonly requests: PublishRequests;
  /** How many of Site Check's issues there are to fix, which *Your site is live* says. */
  readonly toFix: Pick<StoreApi<number>, "getState">;
  /** What a phone downloads for each page, as the latest build of the open site has it (#2286). */
  readonly pageSizes: Pick<StoreApi<MeasuredSite | undefined>, "setState">;
  readonly showSiteCheck: () => void;
  readonly sessionId: () => string;
};

/** Publish's controller (see {@link createPublishController}). */
export type PublishController = {
  readonly state: StoreApi<PublishState>;
  /** *Your site is live*, and the question before replacing another site in a folder. */
  readonly outcomes: PublishOutcomes;
  /** Netlify's calls for the open site. */
  readonly netlify: ReturnType<typeof netlifyThrough>;
  /** Opens the destinations, to publish the open site. */
  open(): void;
  /**
   * Closes them. The version stays while the dialog fades out, so its title doesn't change; each
   * way of opening it says afresh whether it republishes one.
   */
  close(): void;
  /** Publishes, or republishes the version open, to `destination`: one at a time. */
  publish(destination: PublishDestination): void;
  /** Selects the open site's first element that isn't published (#1512). */
  showUnpublished(): void;
  /**
   * Finds out what became of the site's publishes nobody heard the end of (#3178, #3233), once the
   * window can say so.
   */
  opened(): void;
  /** Stops answering Version History's Republish, and reading what's started. */
  dispose(): void;
};

/**
 * What Publish does, apart from what draws it (#2007): its state, the one-publish-at-a-time guard,
 * the unpublished count of a version being republished, the check of whether a Netlify site asks
 * its visitors to log in, what became of the publishes nobody heard the end of (#3178), and Version
 * History's Republish. Its shape, `(deps) => { state, actions,
 * dispose }`, is the one the destinations' controller follows (#2010).
 */
export function createPublishController(deps: PublishControllerDeps): PublishController {
  const { api, session, requests, sessionId } = deps;
  const state = createStore<PublishState>(() => ({
    open: false,
    version: undefined,
    canSignIn: { status: "loading" },
    versionUnpublished: { id: "", count: { status: "loading" } },
    checking: false,
    unchecked: false,
  }));
  // One setter, taken now and ended by `dispose` (#2499): nothing sets the state after it.
  const lifetime = createGenerations(state);
  const set = lifetime.setter();
  // Netlify destinations (4.4b): its calls for the open site, and whether this build can sign in
  // through Netlify's page, which its OAuth client ID decides (4.2).
  const netlify = netlifyThrough(api.netlify, sessionId);
  api.netlify
    .status()
    .then((status) => set({ canSignIn: { status: "ready", value: status.canSignIn } }))
    .catch((error: unknown) => {
      set({ canSignIn: { status: "failed" } });
      // silent: only a pasted token is offered then, and works; nothing else is held up.
      reportFailure("publish.netlify", error);
    });

  // How many elements of the version being republished aren't published (#1512), read once a
  // version: one not read is read again at its next Republish, and says nothing meanwhile, as
  // Republish says why. Only the latest read's answer is kept (#2499), so two that cross, or one
  // for a version asked for before another, change nothing; nor one that answers after `dispose`.
  const counts = createGenerations(state);
  const countVersion = (version: VersionToRepublish) => {
    const { id, count } = state.getState().versionUnpublished;
    if (id === version.id && count.status !== "failed") return;
    counts.end();
    const setCount = counts.setter();
    const counted = (next: Loaded<number>) =>
      setCount({ versionUnpublished: { id: version.id, count: next } });
    set({ versionUnpublished: { id: version.id, count: { status: "loading" } } });
    api.versions
      .readSite(sessionId(), version.id)
      .then((read) =>
        counted(
          read.status === "ok"
            ? { status: "ready", value: unpublishedCount(read.site) }
            : { status: "failed" },
        ),
      )
      .catch((error: unknown) => {
        counted({ status: "failed" });
        // silent: only a count; Republish says why the version can't be read.
        reportFailure("publish.unpublished", error);
      });
  };

  // What a publish of the open site would leave out (#2937): main draws its own components, those on
  // pages the canvas hasn't shown too, and what's known of them is Site Check's as well. Each
  // opening asks again, as main keeps what it drew; one overtaken, or closed on, hands over nothing.
  let checking: string | undefined;
  const stopChecking = () => {
    if (state.getState().unchecked) set({ unchecked: false });
    if (checking === undefined) return;
    api.publish
      .cancel(checking)
      // silent: main draws on for nobody, and nothing is shown of it.
      .catch((error: unknown) => reportFailure("publish.drawings.cancel", error));
    checking = undefined;
    set({ checking: false });
  };
  const check = async () => {
    stopChecking();
    if (Object.keys(session.history.document.getState().components).length === 0) return;
    const operationId = crypto.randomUUID();
    const live = () => checking === operationId;
    checking = operationId;
    set({ checking: true });
    // said: publish.leftOut.unchecked
    const answer = await callMain(() => api.publish.drawings(sessionId(), operationId), {
      context: "publish.drawings",
    });
    if (!live()) return;
    checking = undefined;
    // Not known isn't nothing left out: the dialog says so.
    set({ checking: false, unchecked: answer?.status !== "drawn" });
    if (answer?.status === "drawn") deps.drawings.told(answer.drawings);
  };
  /** Opens the destinations for the open site, or for `version`, whose elements it has no list of. */
  const show = (version: VersionToRepublish | undefined) => {
    set({ open: true, version });
    if (version === undefined) void check();
    else stopChecking();
  };

  // When what each website last had go live was sent, as far as this window knows: what became of an
  // earlier publish there is only Version History's then.
  const wentLive = new Map<string, number>();
  const settled = (one: SettledPublish) => {
    const { outcome } = one;
    const sentAt = Date.parse(one.sentAt);
    // Main has recorded it on its version by now, or taken that back.
    requests.published();
    const place = placeOf(one.destination);
    const last = wentLive.get(place) ?? Number.NEGATIVE_INFINITY;
    // What the website shows now is always said, though a later publish went live before.
    if (outcome === "overtaken" || (outcome !== "live" && sentAt <= last)) return;
    if (outcome === "live") {
      wentLive.set(place, Math.max(sentAt, last));
      deps.publishedYear.setState(new Date(sentAt).getFullYear(), true);
    }
    saySettled({ ...one, outcome });
  };
  // Listened to for as long as the window, not for each call: what main sends just before it answers
  // a call can come after the answer.
  const stopSettled = api.publish.onSettled((of, one) => {
    if (of === sessionId()) settled(one);
  });
  const settle = async (opening: boolean) => {
    // silent: main keeps what it couldn't find out, and the next opening asks again.
    await callMain(() => api.publish.settle(sessionId(), { opening }), {
      context: "publish.settle",
    });
  };

  const outcomes = createPublishOutcomes();
  // The version the publish under way republishes, if it does.
  let running: VersionToRepublish | undefined;
  const flow: PublishFlow = {
    site: () => session.history.document.getState(),
    catalogue: deps.drawings.catalogueForPublish,
    drawingsTold: deps.drawings.told,
    flushCanvas: () => session.flush(),
    confirmCode: (site) => deps.codeTrust.confirm(site),
    showSiteCheck: deps.showSiteCheck,
    api: api.publish,
    versions: api.versions,
    sessionId,
    askReplace: outcomes.askReplace,
    measured: (measured) => deps.pageSizes.setState(measured, true),
    // Live now: the site shows this year where its text has `{year}` (F-CM-8).
    showLive: (live, destination) => {
      deps.publishedYear.setState(new Date().getFullYear(), true);
      wentLive.set(placeOf(destination), Date.now());
      outcomes.showLive(live, deps.toFix.getState());
      // A Netlify site whose visitors get its log-in page, as a new project kept private does:
      // said on Your site is live, since the API reports it live all the same (ADR 0006
      // decision 6). So is a check that couldn't be made: they may not see it (#3138).
      if (destination.kind === "netlify" && destination.siteId !== undefined) {
        const { id, siteId } = destination;
        // said: publish.live.visitorsUnchecked
        void callMain(() => netlify.checkAccess({ saved: id }, siteId), {
          context: "publish.netlify.access",
        }).then((access) => {
          if (access?.status !== "checked") outcomes.markVisitors(live.operationId, "unchecked");
          else if (access.protected) outcomes.markVisitors(live.operationId, "protected");
        });
      }
    },
    // Still for the version being republished, if it's one: its password is typed again there. Not
    // over a Publish the person has opened since, which is theirs (#2581): the toast says what to
    // do, Republish again included.
    showDestinations: () => {
      if (!state.getState().open) show(running);
    },
  };
  const close = () => {
    stopChecking();
    set({ open: false });
  };
  const stopRepublish = requests.onRepublish((version) => {
    countVersion(version);
    show(version);
  });

  return {
    state,
    outcomes,
    netlify,
    open: () => show(undefined),
    close,
    publish(destination) {
      // One publish at a time: another isn't started, and its notice says to wait.
      if (requests.running.getState()) {
        // Such as one just cancelled, which can take 10 seconds to say whether it was in time.
        toast(t("publish.run.busy"));
        return;
      }
      requests.running.setState(true, true);
      const { version } = state.getState();
      running = version;
      close();
      const run =
        version === undefined
          ? publishTo(flow, destination)
          : republishTo(flow, destination, version);
      void run.finally(() => {
        requests.running.setState(false, true);
        running = undefined;
        // Live or not, the version it saved as it was sent may have changed.
        requests.published();
        void settle(false);
      });
    },
    showUnpublished() {
      const [first] = unpublishedRoots(session.history.document.getState());
      if (first !== undefined) showElement(session, first.on, first.node.props.id);
    },
    opened: () => void settle(true),
    dispose() {
      stopSettled();
      stopChecking();
      lifetime.end();
      counts.end();
      stopRepublish();
    },
  };
}
