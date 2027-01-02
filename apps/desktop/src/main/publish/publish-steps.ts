// The steps of a publish (`publish-run.ts`): what it reads, what it draws and checks before it builds,
// and what it records once live. Loaded at the first publish, with Site Check's rules and the site
// components they read, as main's start-up has no use for them (#892).
import {
  hasPicture,
  isImageMeta,
  type OwnDrawingsByKey,
  type PublishDestination,
  publishedSite,
  type SiteDoc,
  SiteFormatError,
  siteToSnapshot,
  type VersionPublish,
} from "@webforge/model";
import { publishGate } from "@webforge/site-check";
import { catalogueWith, drawnForBuild } from "@webforge/site-components/catalogue-data";
import type { ProjectStore, VersionManifest } from "@webforge/storage";
import type { StaleReason } from "../../shared/ipc/project.js";
import type { PublishProgress, PublishResult } from "../../shared/ipc/publish.js";
import type { DrawForBuild, DrawOptions, OwnSources } from "../component-view/site-drawings.js";
import type { ExportRunner } from "../export/export-worker-client.js";
import { failedRunResult } from "../failed-run.js";
import { logFailure } from "../log.js";
import type { SiteStore } from "../site/site-store.js";

export { namedRefused } from "./refused-files.js";

/**
 * Remembers in the site's file that it went live `at` (4.5). The publish has happened whatever
 * becomes of this, so a failure is logged, never reported as the publish's.
 */
export async function recordLive(site: Pick<SiteStore, "withStore">, at: Date): Promise<void> {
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
export async function recordRepublish(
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
export type Unread = {
  readonly reason: StaleReason | "no-version" | "unreadable-version";
};

/**
 * What a publish builds, in one turn of the event loop: the working copy as autosave left it, or
 * saved version `versionId` (4.6b), migrated as the site is; and the manifest of its documents,
 * held as it's read (`hold`), so no Clean up comes between.
 */
export function readToPublish(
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

/** What draws the site's own components for a publish, and checks what they drew (C5, #2163). */
export type PublishCheckDeps = {
  readonly drawOwn: DrawForBuild;
  readonly runner: Pick<ExportRunner, "checkDrawings">;
};

/** The publish to check. */
type PublishToCheck = {
  /** What goes live: with only the code its owner trusts. */
  readonly site: SiteDoc;
  readonly destination: PublishDestination;
  /** Whether the site's allowed addresses are confirmed on this computer. */
  readonly allowListConfirmed: boolean;
  readonly signal: AbortSignal;
  readonly onProgress?: (progress: PublishProgress) => void;
};

/** What the site's own components drew, by `ownDrawingKey`. */
type Drawn = { readonly drawings?: OwnDrawingsByKey | undefined };

/** What stops a publish. */
type Stopped = { readonly stop: PublishResult };

/** The source of each of `site`'s own components, by its id: blank where its owner hasn't trusted it. */
const sourcesOf = (site: SiteDoc): OwnSources =>
  Object.fromEntries(Object.values(site.components).map(({ id, source }) => [id, source]));

/**
 * What the site's own components draw, as the build will have it, or what stops the publish. Only
 * what goes live is drawn: a draft's section can't stop it. With `goesOn`, for what Publish says
 * before it starts (#2937), one that couldn't be drawn just then has no drawing, and stops nothing.
 */
export async function drawFor(
  { drawOwn, runner }: PublishCheckDeps,
  { site, signal, onProgress }: Pick<PublishToCheck, "site" | "signal" | "onProgress">,
  how: Pick<DrawOptions, "goesOn" | "triesAgain"> = {},
): Promise<Drawn | Stopped> {
  // Without the pictures' bytes, a snapshot has none of its Media.
  const media = Object.values(site.media).filter(isImageMeta);
  const shown = { ...siteToSnapshot(publishedSite(site), new Map()), media };
  const drawn = await drawOwn(shown, sourcesOf(site), { signal, onProgress, ...how });
  if (drawn.status === "cancelled") return { stop: { status: "cancelled" } };
  if (drawn.status === "not-drawn") return { stop: failedRunResult(drawn.problem) };
  const { drawings = {} } = drawn;
  if (Object.keys(drawings).length === 0) return { drawings };
  const checked = await runner.checkDrawings(
    { type: "check-drawings", theme: site.theme, drawings },
    { signal },
  );
  if (checked.type === "cancelled" || signal.aborted) return { stop: { status: "cancelled" } };
  if (checked.type === "failed") return { stop: { status: "failed", reason: "failed" } };
  return { drawings: checked.drawings };
}

/** What stops `publish` with `drawings`, if anything; nothing is said of one not drawn. */
function gate(
  { site, destination, allowListConfirmed }: PublishToCheck,
  drawings: OwnDrawingsByKey | undefined,
): PublishResult | undefined {
  // Main reads the site from its file, never from the renderer (X5), so its catalogue is the
  // file's: Webforge's components with the site's own (C1, #2159).
  const catalogue = catalogueWith(
    Object.values(site.components),
    drawings === undefined
      ? undefined
      : drawnForBuild(drawings, (id) => hasPicture(site.media, id)),
  );
  const count = publishGate(site, catalogue, {
    allowListConfirmed,
    host: destination.kind === "netlify" ? "netlify" : undefined,
  });
  if (count === 0) return undefined;
  const has = drawings !== undefined && Object.keys(drawings).length > 0;
  return { status: "must-fix", count, ...(has ? { drawings } : {}) };
}

/**
 * Runs Site Check's publish gate (ADR 0018 §4) on `publish`, with what the site's own components
 * drew if it `draws` them now. Gives those drawings, or what stops it.
 */
export async function checkPublish(
  deps: PublishCheckDeps,
  publish: PublishToCheck,
  draws: boolean,
): Promise<Drawn | Stopped> {
  const drawn = draws ? await drawFor(deps, publish) : {};
  if ("stop" in drawn) return drawn;
  const stop = gate(publish, drawn.drawings);
  return stop === undefined ? drawn : { stop };
}
