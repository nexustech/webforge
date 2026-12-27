import {
  allowListText,
  hasPicture,
  type OwnDrawingsByKey,
  type PublishDestination,
  publishedSite,
  type SiteDoc,
  SiteFormatError,
  siteCodePieces,
  siteToSnapshot,
  type VersionPublish,
  withKeptCode,
} from "@webforge/model";
import { codeHash } from "@webforge/pipeline/light";
import type { ProjectStore, VersionManifest } from "@webforge/storage";
import type { PublishJob } from "../../shared/export-worker-protocol.js";
import type { StaleReason } from "../../shared/ipc/project.js";
import type { PublishProgress, PublishResult } from "../../shared/ipc/publish.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import type { HOST_KINDS } from "../../shared/usage.js";
import type { AppFeature } from "../app-feature.js";
import type { TrustedCode } from "../code-trust.js";
import type { DrawForBuild, OwnSources } from "../component-view/site-drawings.js";
import type { ExportRunner } from "../export/export-worker-client.js";
import { failedRunResult } from "../failed-run.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { createOperations, readMediaOrAbort } from "../operations.js";
import type { SessionSite } from "../session-site.js";
import type { SiteFonts } from "../site/site-fonts.js";
import type { SiteStore } from "../site/site-store.js";
import { recordUsage } from "../usage/usage.js";
import type { PublishSecrets } from "./publish-secrets.js";

/**
 * Remembers in the site's file that it went live `at` (4.5). The publish has happened whatever
 * becomes of this, so a failure is logged, never reported as the publish's.
 */
async function recordLive(site: Pick<SiteStore, "withStore">, at: Date): Promise<void> {
  try {
    await site.withStore(
      "shared",
      (store) => store.writeMeta("lastPublishedAt", at.toISOString()),
      () => undefined,
    );
  } catch (error) {
    logFailure("Webforge could not record when the site was published", error);
  }
}

/**
 * Records on version `versionId` that a republish of it went live (4.6b, ADR 0018 §3), and gives
 * whether it did: not in a read-only site, nor once the version is gone. The publish has happened
 * whatever becomes of this, so a failure is logged, never reported as the publish's.
 */
async function recordRepublish(
  site: Pick<SiteStore, "withStore">,
  versionId: string,
  publishedTo: VersionPublish,
): Promise<boolean> {
  try {
    return await site.withStore(
      "shared",
      (store) => !store.info.readOnly && store.recordPublish(versionId, publishedTo),
      () => false,
    );
  } catch (error) {
    logFailure("Webforge could not record where a version was republished", error);
    return false;
  }
}

/** Why a publish read nothing to publish. */
type Unread = {
  readonly reason: StaleReason | "no-version" | "unreadable-version";
};

/**
 * What a publish builds, in one turn of the event loop: the working copy as autosave left it, or
 * saved version `versionId` (4.6b), migrated as the site is; and the manifest of its documents,
 * held as it's read (`hold`), so no Clean up comes between.
 */
function readToPublish(
  store: ProjectStore,
  versionId: string | undefined,
  hold: (manifest: VersionManifest) => void,
): { readonly site: SiteDoc; readonly manifest: VersionManifest } | Unread {
  if (versionId === undefined) {
    const manifest = store.readManifest();
    hold(manifest);
    return { site: store.readSite(), manifest };
  }
  const manifest = store.readVersionManifest(versionId);
  if (manifest === undefined) return { reason: "no-version" };
  hold(manifest);
  try {
    const site = store.readVersionSite(versionId);
    return site === undefined ? { reason: "no-version" } : { site, manifest };
  } catch (error) {
    // Saved by a newer Webforge, or not a site this one can read: nothing to build.
    if (error instanceof SiteFormatError) return { reason: "unreadable-version" };
    throw error;
  }
}

/** What the publish calls reach outside themselves; fakes in tests. */
export type PublishRunDeps = {
  /** The open site as opening `sessionId` reaches it (A13): its file, its Media. */
  readonly site: (
    sessionId: string,
  ) => Pick<SiteStore, "withStore"> &
    Pick<SessionSite, "staleReason" | "readMedia" | "saveVersion">;
  readonly secrets: Pick<PublishSecrets, "signInFor">;
  /** Which of the site `projectId`'s code its owner trusts on this computer (#649). */
  readonly trusted: (projectId: string) => Promise<TrustedCode>;
  readonly fontsOf: SiteFonts["fontsOf"];
  /** What the site's own components draw for the build (C5, #2163). */
  readonly drawOwn: DrawForBuild;
  /** The export worker's runner, which publishes too (ADR 0018 §1). */
  readonly runner: Pick<ExportRunner, "publish" | "checkDrawings">;
  /**
   * Asks the window to save its last changes (`app:flush`), as closing and Ctrl/Cmd+S do; resolves
   * once autosave has written them, or the window didn't answer in time.
   */
  readonly flush: () => Promise<void>;
  /**
   * Holds a publish's manifest until the returned release is called: Version History's Clean up
   * keeps every blob it reaches, for the build's images and the version it saves
   * (`ProjectSession.holdManifest`).
   */
  readonly holdManifest: (manifest: VersionManifest) => () => void;
  /** Opens an address in the default browser: `shell.openExternal`. */
  readonly openExternal: (url: string) => Promise<void>;
  readonly sendProgress: (operationId: string, progress: PublishProgress) => void;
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
};

/** What the site's own components drew, by `ownDrawingKey`. */
type Drawn = { readonly drawings?: OwnDrawingsByKey | undefined };

/** The source of each of `site`'s own components, by its id: blank where its owner hasn't trusted it. */
const sourcesOf = (site: SiteDoc): OwnSources =>
  Object.fromEntries(Object.values(site.components).map(({ id, source }) => [id, source]));

/** How many publishes' addresses Open remembers. */
const LIVE_KEPT = 5;

/**
 * Publish as a feature (4.5, A12, #2003, ADR 0018), its calls: `publish:publish` and its cancel,
 * each publish by the renderer's operation id (#665), its progress sent as it goes. A republish
 * (4.6b) is the same flow with a saved version's id: it reads that version rather than the working
 * copy (so nothing needs saving first), and records where it went on it rather than saving another.
 * A publish:
 * 1. asks the window to flush autosave (the window ended its text session before calling), then
 *    reads the site, the manifest of its documents and the destination in one turn of main's
 *    event loop, so no autosave commit lands between them (§3), from the opening the call names
 *    (R6), and holds the manifest until the publish ends, so Clean up keeps what it reaches;
 * 2. leaves out the code its owner hasn't trusted here (#649), and runs Site Check's publish gate
 *    on what is left (§4), with what the site's own components drew, checked as the build has it
 *    (C5, #2163): any *Must fix* stops it, with nothing built or saved, and so does one that
 *    couldn't be drawn just then. A version whose deploy the host may restore is drawn only once
 *    that turns out to be gone, and the gate is run again with it;
 * 3. reads the destination's sign-in from the keychain, only for the destination it was typed for
 *    (S2), and publishes in the export worker, the sign-in passed for that job only (§1);
 * 4. once it is live, whatever the live check found, saves the version it went live with, from
 *    the manifest it read, recording where it went (or records it on the version republished); a
 *    publish that fails or is cancelled saves and records nothing.
 */
export function publishRunFeature(deps: PublishRunDeps): AppFeature {
  return {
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
            try {
              // 1. What the person sees, saved (a saved version needs nothing saved); then all at
              // once: `work` is synchronous, so nothing commits in between.
              if (versionId === undefined) await deps.flush();
              const read = await site.withStore<Read | Unread>(
                "shared",
                (store) => {
                  const built = readToPublish(store, versionId, (manifest) => {
                    release = deps.holdManifest(manifest);
                  });
                  if ("reason" in built) return built;
                  return {
                    ...built,
                    // Where the version republished last went live, if it did (4.6b).
                    publishedTo:
                      versionId === undefined
                        ? undefined
                        : store.listVersions().find(({ id }) => id === versionId)?.publishedTo,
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
              const allowListConfirmed = allowed.length === 0 || trusted(allowListText(allowed));
              const onProgress = (progress: PublishProgress) =>
                deps.sendProgress(operationId, progress);
              /**
               * What the site's own components draw, as the build will have it, or what stops the
               * publish. Only what goes live is drawn: a draft's section can't stop it.
               */
              const draw = async (): Promise<Drawn | { readonly stop: PublishResult }> => {
                const drawn = await deps.drawOwn(
                  siteToSnapshot(publishedSite(kept), new Map()),
                  sourcesOf(kept),
                  { signal, onProgress },
                );
                if (drawn.status === "cancelled") return { stop: cancelled };
                if (drawn.status === "not-drawn") {
                  return { stop: { status: "failed", reason: "not-drawn" } };
                }
                const { drawings = {} } = drawn;
                if (Object.keys(drawings).length === 0) return { drawings };
                const checked = await deps.runner.checkDrawings(
                  { type: "check-drawings", theme: kept.theme, drawings },
                  { signal },
                );
                if (checked.type === "cancelled" || signal.aborted) return { stop: cancelled };
                if (checked.type === "failed") {
                  return { stop: { status: "failed", reason: "failed" } };
                }
                return { drawings: checked.drawings };
              };
              // Site Check's rules (and the site components they read) load with the first publish,
              // not with main at start-up (#892).
              const [publishGate, catalogueFor] = await Promise.all([
                import("@webforge/site-check").then(({ publishGate }) => publishGate),
                import("@webforge/site-components/catalogue-data").then(
                  ({ catalogueWith, drawnForBuild }) =>
                    // Main reads the site from its file, never from the renderer (X5), so its
                    // catalogue is the file's: Webforge's components with the site's own (C1, #2159).
                    (drawings: OwnDrawingsByKey | undefined) =>
                      catalogueWith(
                        Object.values(kept.components),
                        drawings === undefined
                          ? undefined
                          : drawnForBuild(drawings, (id) => hasPicture(kept.media, id)),
                      ),
                ),
              ]);
              /** What stops a publish of the site with `drawings`; nothing is said of one not drawn. */
              const gate = (drawings: OwnDrawingsByKey | undefined): PublishResult | undefined => {
                const count = publishGate(kept, catalogueFor(drawings), {
                  allowListConfirmed,
                  host: destination.kind === "netlify" ? "netlify" : undefined,
                });
                if (count === 0) return undefined;
                const has = drawings !== undefined && Object.keys(drawings).length > 0;
                return { status: "must-fix", count, ...(has ? { drawings } : {}) };
              };
              /** Runs the gate, with what the site's own components drew if it `draws` them now. */
              const drawAndGate = async (
                draws: boolean,
              ): Promise<Drawn | { readonly stop: PublishResult }> => {
                const drawn = draws ? await draw() : {};
                if ("stop" in drawn) return drawn;
                const stop = gate(drawn.drawings);
                return stop === undefined ? drawn : { stop };
              };
              const passed = await drawAndGate(restore === undefined);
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
                trustedCode: siteCodePieces(kept).map((piece) => codeHash(piece.text)),
                ...(await deps.fontsOf(kept.theme)),
                ...(destination.kind === "netlify" && deps.netlifyApi !== undefined
                  ? { netlifyApi: deps.netlifyApi }
                  : {}),
                ...(restore === undefined ? {} : { restore }),
              };
              const options = {
                // A site replaced while it publishes cancels it, as Cancel would (#663).
                readMedia: readMediaOrAbort(site, abort),
                signal,
                onProgress,
              };
              let outcome = await deps.runner.publish(job, options);
              if (outcome.type === "drawings-needed") {
                // The host no longer has the version's deploy, so it's built after all.
                const late = await drawAndGate(true);
                if ("stop" in late) return late.stop;
                const { restore: _gone, ...build } = job;
                outcome = await deps.runner.publish({ ...build, drawings: late.drawings }, options);
              }
              if (outcome.type === "drawings-needed") {
                throw new Error("a publish asked for drawings it was given");
              }
              if (outcome.type === "cancelled") return { status: "cancelled" };
              if (outcome.type === "failed") return failedRunResult(outcome);

              // 4. Live: when, kept apart from the versions, so the year Site Check says the site
              // shows (F-CM-8) survives deleting one. Then the version it built, from the manifest
              // read with it. Like every automatic version it has no name of its own: the list
              // names it by its reason and time. A republished version is already saved: it records
              // where it went.
              const at = now();
              await recordLive(site, at);
              const publishedTo: VersionPublish = {
                destinationId,
                publishedAt: at.toISOString(),
                check: outcome.check,
                ...(outcome.version === undefined ? {} : { deploy: outcome.version }),
              };
              const versionSaved =
                versionId === undefined
                  ? (
                      await site.saveVersion({
                        name: "",
                        reason: "on-publish",
                        kept: deps.versionsKept(),
                        documents: manifest,
                        publishedTo,
                      })
                    ).status === "saved"
                  : await recordRepublish(site, versionId, publishedTo);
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
                ...(outcome.restored === true ? { restored: true } : {}),
                versionSaved,
              };
            } catch (error) {
              logFailure("Webforge could not publish the site", error);
              return { status: "failed", reason: "unknown" };
            } finally {
              release?.();
            }
          },
        );
      };

      registerDomain(
        ipc,
        isTrustedSender,
        {
          publish: publishChannels.publish,
          cancel: publishChannels.cancel,
          openLive: publishChannels.openLive,
        },
        {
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
