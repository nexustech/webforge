import {
  allowListText,
  codeKindOf,
  type PublishDestination,
  type SiteDoc,
  siteCodePieces,
  type VersionPublish,
  withKeptCode,
} from "@webforge/model";
import { codeHash } from "@webforge/pipeline/light";
import type { VersionManifest } from "@webforge/storage";
import type { PublishJob } from "../../shared/export-worker-protocol.js";
import type {
  PublishDrawings,
  PublishProgress,
  PublishResult,
  SettledPublish,
} from "../../shared/ipc/publish.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import type { HOST_KINDS } from "../../shared/usage.js";
import type { AppFeature } from "../app-feature.js";
import type { TrustedCode } from "../code-trust.js";
import type { ExportRunner } from "../export/export-worker-client.js";
import { failedRunResult, logMissingSizes } from "../failed-run.js";
import { type RequestFlush, saveFirst } from "../flush-on-close.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { createOperations, readMediaOrAbort } from "../operations.js";
import type { SessionSite } from "../session-site.js";
import type { SiteFonts } from "../site/site-fonts.js";
import type { SiteStore } from "../site/site-store.js";
import { recordUsage } from "../usage/usage.js";
import type { PublishSecrets } from "./publish-secrets.js";
import type { PublishStage } from "./publish-stage.js";
import type { PublishCheckDeps, Unread } from "./publish-steps.js";
import type { FollowedPublish } from "./publish-tracking.js";
import type { SettleDeps } from "./settle-publishes.js";
import type { UnsettledKey, UnsettledPublishes } from "./unsettled-publishes.js";

/** What the publish calls reach outside themselves; fakes in tests. */
export type PublishRunDeps = Pick<PublishCheckDeps, "drawOwn"> & {
  /** The open site as opening `sessionId` reaches it (A13): its file, its Media. */
  readonly site: (
    sessionId: string,
  ) => Pick<SiteStore, "withStore"> &
    Pick<SessionSite, "staleReason" | "readMedia" | "saveVersion">;
  readonly secrets: Pick<PublishSecrets, "signInFor">;
  /** Which of the site `projectId`'s code its owner trusts on this computer (#649). */
  readonly trusted: (projectId: string) => Promise<TrustedCode>;
  readonly fontsOf: SiteFonts["fontsOf"];
  /** The export worker's runner, which publishes too (ADR 0018 §1). */
  readonly runner: Pick<ExportRunner, "publish" | "checkDrawings">;
  /**
   * Asks the window to save its last changes (`app:flush`), as closing and Ctrl/Cmd+S do; resolves
   * with whether autosave has written them, or `no-answer` when the window didn't say in time.
   */
  readonly flush: RequestFlush;
  /**
   * Holds a publish's manifest until the returned release is called: Version History's Clean up
   * keeps every blob it reaches, for the build's images and the version it saves
   * (`ProjectSession.holdManifest`).
   */
  readonly holdManifest: (manifest: VersionManifest) => () => void;
  /** Opens an address in the default browser: `shell.openExternal`. */
  readonly openExternal: (url: string) => Promise<void>;
  readonly sendProgress: (operationId: string, progress: PublishProgress) => void;
  /** What became of a publish nobody heard the end of (#3178), for the `settle` call it's sent to. */
  readonly sendSettled: (operationId: string, settled: SettledPublish) => void;
  /** The publishes this computer never heard the end of (#3178, #3233). */
  readonly unsettled: UnsettledPublishes;
  /** Whether closing now would leave a publish unfinished, for the question before closing. */
  readonly stage: PublishStage;
  /** Waits between two askings of Netlify; five seconds unless a test says. */
  readonly pause?: SettleDeps["pause"];
  /** Netlify's answers, when not the network's own: a test's. */
  readonly fetch?: typeof fetch;
  /** How many automatic versions the person keeps (Settings), pruned as one is saved. */
  readonly versionsKept: () => number;
  /** Now, for the publish record; the clock unless a test says. */
  readonly now?: () => Date;
  /**
   * Netlify's API, when not Netlify's own: the E2E tests' mock, which only an unpackaged app
   * reaches (`netlifyApiFor`, #70).
   */
  readonly netlifyApi: string | undefined;
};

/** What a publish reads of the site, in one turn of the event loop (ADR 0018 §3). */
type Read = {
  readonly site: SiteDoc;
  readonly manifest: VersionManifest;
  readonly destination: PublishDestination | undefined;
  readonly projectId: string;
  /** Where the version republished last went live, if it did. */
  readonly publishedTo: VersionPublish | undefined;
  /** Whether any saved version has been published: one to go back to (#3177). */
  readonly canGoBack: boolean;
  /** Whether one has been published to this destination (#3233). */
  readonly earlier: boolean;
};

/** How many publishes' addresses Open remembers. */
const LIVE_KEPT = 5;

/**
 * Publish as a feature (4.5, A12, #2003, ADR 0018), its calls: `publish:drawings`, what the dialog
 * asks for to say what will be left out (#2937), and `publish:publish`, with a cancel for either,
 * each publish by the renderer's operation id (#665), its progress sent as it goes. A republish
 * (4.6b) is the same flow with a saved version's id: it reads that version rather than the working
 * copy (so nothing needs saving first), and records where it went on it rather than saving another.
 * A publish:
 * 1. asks the window to flush autosave (the window ended its text session before calling), stops
 *    if the last changes aren't saved or the window doesn't say (#3018), then reads the site, the
 *    manifest of its documents and the destination in one turn of main's event loop, so no autosave
 *    commit lands between them (§3), from the opening the call names (R6), and holds the manifest
 *    until the publish ends, so Clean up keeps what it reaches;
 * 2. leaves out the code its owner hasn't trusted here (#649), and runs Site Check's publish gate
 *    on what is left (§4), with what the site's own components drew, checked as the build has it
 *    (C5, #2163): any *Must fix* stops it, with nothing built or saved, and so does one that
 *    couldn't be drawn just then. A version whose deploy the host may restore is drawn only once
 *    that turns out to be gone, and the gate is run again with it;
 * 3. reads the destination's sign-in from the keychain, only for the destination it was typed for
 *    (S2), and publishes in the export worker, the sign-in passed for that job only (§1);
 * 4. once it is live, whatever the live check found, saves the version it went live with, from
 *    the manifest it read, recording where it went (or records it on the version republished), one
 *    whose cancel came too late included (#3144), and names the pages the host refused to remove
 *    (#3197); a publish that fails or is cancelled saves and
 *    records nothing.
 *
 * From just before the website may change, it's followed (`publish-tracking.ts`, #3178, #3233): written
 * down for the next opening, in case nobody hears how it ends, which `publish:settle` then finds out.
 */
export function publishRunFeature(deps: PublishRunDeps): AppFeature {
  /** The publishes still running, by their keys in the record: nobody asks about those. */
  const running = new Set<UnsettledKey>();
  /** What stops asking about the others: the site closing, a publish, or asking again. */
  let settling: AbortController | undefined;
  /** The publishes being followed, whose last writes the app's exit waits for. */
  const following = new Set<FollowedPublish>();
  return {
    site: { closed: () => settling?.abort() },
    quit: async () => {
      await Promise.all([...following].map((followed) => followed.written()));
      await deps.unsettled.idle();
    },
    register(ipc, isTrustedSender) {
      // The publishes under way, by operation: a cancel stops its own.
      const operations = createOperations();
      // Where each recent publish went live, by its operation id: the only addresses Open opens.
      const live = new Map<string, string>();
      const now = deps.now ?? (() => new Date());

      /** One publish, as the `publish` call asks it; `noteHost` hears where it goes, once known. */
      const publishOnce = async (
        sessionId: string,
        destinationId: string,
        operationId: string,
        {
          replaceOtherSite,
          versionId,
        }: { readonly replaceOtherSite: boolean; readonly versionId?: string | undefined },
        noteHost: (host: (typeof HOST_KINDS)[number]) => void,
      ): Promise<PublishResult> => {
        const site = deps.site(sessionId);
        const cancelled: PublishResult = { status: "cancelled" };
        return operations.run(
          operationId,
          () => cancelled,
          async (signal, abort): Promise<PublishResult> => {
            let release: (() => void) | undefined;
            let followed: FollowedPublish | undefined;
            settling?.abort();
            try {
              // Not with main at start-up (#892).
              const { checkPublish, followPublish, namedRefused, readToPublish, recordLive } =
                await import("./publish-steps.js");
              // 1. What the person sees, saved (a saved version needs nothing saved); then all at
              // once: `work` is synchronous, so nothing commits in between.
              if (versionId === undefined) {
                // Never the older site as if it were the one the person sees (#3018).
                const unsaved = await saveFirst(deps.flush);
                if (signal.aborted) return cancelled;
                if (unsaved !== undefined) return { status: "failed", reason: unsaved };
              }
              const read = await site.withStore<Read | Unread>(
                "shared",
                (store) => {
                  const built = readToPublish(store, versionId, (manifest) => {
                    release = deps.holdManifest(manifest);
                  });
                  if ("reason" in built) return built;
                  const versions = store.listVersions();
                  return {
                    ...built,
                    // Where the version republished last went live, if it did (4.6b).
                    publishedTo:
                      versionId === undefined
                        ? undefined
                        : versions.find(({ id }) => id === versionId)?.publishedTo,
                    canGoBack: versions.some(({ publishedTo }) => publishedTo !== undefined),
                    earlier: versions.some(
                      ({ publishedTo }) => publishedTo?.destinationId === destinationId,
                    ),
                    destination: store
                      .readMeta("publishDestinations")
                      .find(({ id }) => id === destinationId),
                    projectId: store.info.projectId,
                  };
                },
                (reason) => ({ reason }),
              );
              if ("reason" in read) return { status: "failed", reason: read.reason };
              const { destination, projectId, manifest } = read;
              if (destination === undefined) return { status: "failed", reason: "no-destination" };
              noteHost(destination.kind === "netlify" ? "netlify" : destination.settings.protocol);
              // A version that went live on this Netlify destination: its deploy, if Netlify still
              // has it, goes live again as it was rather than being built and sent (#70).
              const restore =
                destination.kind === "netlify" &&
                read.publishedTo?.destinationId === destinationId &&
                read.publishedTo.deploy !== undefined
                  ? read.publishedTo.deploy
                  : undefined;

              // 2. Only the code its owner trusts goes in, and the gate checks what is left.
              const trusted = await deps.trusted(projectId);
              const kept = withKeptCode(read.site, trusted);
              const allowed = kept.settings.allowedExternalUrls;
              const onProgress = (progress: PublishProgress) =>
                deps.sendProgress(operationId, progress);
              const toCheck = {
                site: kept,
                destination,
                allowListConfirmed: allowed.length === 0 || trusted(allowListText(allowed), "site"),
                signal,
                onProgress,
              };
              const passed = await checkPublish(deps, toCheck, restore === undefined);
              if ("stop" in passed) return passed.stop;

              // 3. The sign-in, for this destination as the file names it now (S2).
              const saved = await deps.secrets.signInFor(projectId, destination);
              if (saved === undefined) return { status: "sign-in-needed" };
              if (signal.aborted) return cancelled;
              const job: PublishJob = {
                type: "publish",
                site: kept,
                drawings: passed.drawings,
                destination,
                signIn: saved.signIn,
                trust: saved.trust,
                target: {
                  site: { projectId, destinationId },
                  ...(replaceOtherSite ? { replaceOtherSite: true } : {}),
                },
                // What the worker writes in the pages: it runs no component's source, and gets none.
                trustedCode: siteCodePieces(kept).flatMap((piece) => {
                  const kind = codeKindOf(piece);
                  return kind === "site" ? [codeHash(piece.text, kind)] : [];
                }),
                ...(await deps.fontsOf(kept.theme)),
                ...(destination.kind === "netlify" && deps.netlifyApi !== undefined
                  ? { netlifyApi: deps.netlifyApi }
                  : {}),
                ...(restore === undefined ? {} : { restore }),
              };
              const follow = followPublish(
                { ...deps, site, running, now, signal },
                { projectId, destination, manifest, versionId, restore, earlier: read.earlier },
              );
              followed = follow;
              following.add(follow);
              const options = {
                // A site replaced while it publishes cancels it, as Cancel would (#663).
                readMedia: readMediaOrAbort(site, abort),
                signal,
                onProgress: (progress: PublishProgress) => {
                  if (progress.stage === "verifying") follow.everythingSent();
                  onProgress(progress);
                },
                onPoint: follow.passed,
              };
              let outcome = await deps.runner.publish(job, options);
              if (outcome.type === "drawings-needed") {
                // The host no longer has the version's deploy, so it's built after all.
                const late = await checkPublish(deps, toCheck, true);
                if ("stop" in late) return late.stop;
                const { restore: _gone, ...build } = job;
                outcome = await deps.runner.publish({ ...build, drawings: late.drawings }, options);
              }
              if (outcome.type === "drawings-needed") {
                throw new Error("a publish asked for drawings it was given");
              }
              if (outcome.type !== "published") await follow.stopped(outcome.unsure === true);
              if (outcome.type === "cancelled") {
                return {
                  ...cancelled,
                  ...(outcome.unsure === true ? { unsure: true } : {}),
                  ...(outcome.partWay === true
                    ? { partWay: true, ...(read.canGoBack ? { canGoBack: true } : {}) }
                    : {}),
                };
              }
              if (outcome.type === "failed") {
                return {
                  ...failedRunResult(outcome),
                  ...(outcome.unsure === true ? { unsure: true } : {}),
                  ...(outcome.partWay === true ? { partWay: true } : {}),
                };
              }

              // 4. Live: when, kept apart from the versions, so the year Site Check says the site
              // shows (F-CM-8) survives deleting one. Then the version it built, from the manifest
              // read with it. Like every automatic version it has no name of its own: the list
              // names it by its reason and time. A republished version is already saved: it records
              // where it went.
              const at = now();
              // A deploy made live again is built from nothing here, so it has none.
              if (outcome.restored !== true) logMissingSizes(outcome);
              await recordLive(site, at);
              // Before a version is saved: that may drop an old one, which has a page's name.
              const refused =
                outcome.refused &&
                (await namedRefused(site, { destinationId, url: outcome.url }, outcome.refused));
              const publishedTo: VersionPublish = {
                destinationId,
                publishedAt: at.toISOString(),
                check: outcome.check,
                ...(outcome.version === undefined ? {} : { deploy: outcome.version }),
              };
              const versionSaved = await follow.live(publishedTo);
              if (/^https?:\/\//.test(outcome.url)) {
                live.set(operationId, outcome.url);
                // The newest few only: an older publish's success screen has long closed.
                for (const old of live.keys()) if (live.size > LIVE_KEPT) live.delete(old);
              }
              return {
                status: "published",
                url: outcome.url,
                check: outcome.check,
                uploaded: outcome.uploaded,
                unchanged: outcome.unchanged,
                removed: outcome.removed,
                ...(refused === undefined ? {} : { refused }),
                ...(outcome.restored === true ? { restored: true } : {}),
                ...(outcome.leftOut === undefined ? {} : { leftOut: outcome.leftOut }),
                // Of the open site only: Site Check is about that, not a saved version (#2286).
                ...(outcome.sizes === undefined || versionId !== undefined
                  ? {}
                  : { sizes: outcome.sizes }),
                versionSaved,
                ...(signal.aborted && outcome.nothingChanged !== true ? { tooLate: true } : {}),
              };
            } catch (error) {
              logFailure("Webforge could not publish the site", error);
              return { status: "failed", reason: "unknown" };
            } finally {
              if (followed !== undefined) {
                await followed.ended();
                following.delete(followed);
              }
              release?.();
            }
          },
        );
      };

      /** Finds out what became of the publishes nobody heard the end of (#3178). */
      const settleOnce = async (sessionId: string, operationId: string, opening: boolean) => {
        settling?.abort();
        const asking = new AbortController();
        settling = asking;
        try {
          // With none, nothing more is read or loaded: the site has only just opened.
          if (await deps.unsettled.isEmpty()) return;
          const { settlePublishes } = await import("./settle-publishes.js");
          await settlePublishes(
            { ...deps, site: deps.site(sessionId), running, now },
            {
              opening,
              signal: asking.signal,
              tell: (settled) => deps.sendSettled(operationId, settled),
            },
          );
        } catch (error) {
          logFailure("Webforge could not find out what became of a publish", error);
        }
      };

      /** What the open site's own components would draw for a publish of it now (#2937). */
      const drawOnce = (sessionId: string, operationId: string): Promise<PublishDrawings> => {
        const unknown: PublishDrawings = { status: "unknown" };
        return operations.run(
          operationId,
          () => unknown,
          async (signal) => {
            try {
              const { drawFor } = await import("./publish-steps.js");
              await deps.flush();
              const read = await deps.site(sessionId).withStore(
                "shared",
                (store) => ({ site: store.readSite(), projectId: store.info.projectId }),
                () => undefined,
              );
              if (read === undefined || signal.aborted) return unknown;
              const site = withKeptCode(read.site, await deps.trusted(read.projectId));
              const drawn = await drawFor(
                deps,
                { site, signal },
                { goesOn: true, triesAgain: true },
              );
              if ("stop" in drawn || signal.aborted) return unknown;
              return { status: "drawn", drawings: drawn.drawings ?? {} };
            } catch (error) {
              logFailure("Webforge could not draw the site's own components for Publish", error);
              return unknown;
            }
          },
        );
      };

      registerDomain(
        ipc,
        isTrustedSender,
        {
          drawings: publishChannels.drawings,
          publish: publishChannels.publish,
          cancel: publishChannels.cancel,
          openLive: publishChannels.openLive,
          settle: publishChannels.settle,
        },
        {
          drawings: drawOnce,
          publish: async (sessionId, destinationId, operationId, choices) => {
            let host: (typeof HOST_KINDS)[number] | undefined;
            const result = await publishOnce(
              sessionId,
              destinationId,
              operationId,
              choices,
              (kind) => {
                host = kind;
              },
            );
            // Counted in the usage summary (5.40): where it went, or why it failed, by code only.
            if (result.status === "published" && host !== undefined) {
              recordUsage({ kind: "published", host });
            } else if (result.status === "failed") {
              recordUsage({ kind: "publishFailed", reason: result.reason });
            }
            return result;
          },
          cancel: (operationId) => {
            operations.cancel(operationId);
          },
          settle: async (sessionId, operationId, { opening }) => {
            await settleOnce(sessionId, operationId, opening);
          },
          openLive: async (operationId) => {
            const url = live.get(operationId);
            if (url === undefined) return false;
            try {
              await deps.openExternal(url);
              return true;
            } catch (error) {
              logFailure("Webforge could not open the published site", error);
              return false;
            }
          },
        },
      );
    },
  };
}
