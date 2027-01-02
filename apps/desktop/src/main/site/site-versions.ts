import type { VersionPublish, VersionReason } from "@webforge/model";
import {
  type ProjectStore,
  ReadOnlyProjectError,
  readVersionSite as readVersionSiteIn,
  type VersionInfo,
  type VersionManifest,
  type VersionUpdate,
  worthGivingBack,
} from "@webforge/storage";
import type { StaleReason } from "../../shared/ipc/project.js";
import type {
  AddVersionPictureResult,
  DeleteVersionResult,
  ListVersionsResult,
  ReadVersionSiteResult,
  SaveVersionResult,
  UpdateVersionResult,
  VersionSummary,
} from "../../shared/ipc/versions.js";
import { logFailure } from "../log.js";
import type { SiteReader, VersionRead } from "./site-readers.js";
import type { SiteStore } from "./site-store.js";

// The open site's versions (F-SITE-4, 4.6): each call on the opening it was made for (R6), through
// the gate's shared side, as the site's other operations are (A13).

/**
 * A version as the renderer is told of it, with what it alone keeps, and when it was last
 * published and where: the destination's name, from `destinations` (by id), unless it's been
 * removed since (4.6b). One sent that may not be live isn't called the live site's (#3178), though
 * pruning leaves it alone: it goes if it never went live, so the person can keep it.
 */
function summaryOf(
  version: VersionInfo,
  bytes: ReadonlyMap<string, number>,
  destinations: ReadonlyMap<string, string> = new Map(),
): VersionSummary {
  const published = version.publishedTo;
  const to = published === undefined ? undefined : destinations.get(published.destinationId);
  return {
    id: version.id,
    name: version.name,
    reason: version.reason,
    createdAt: version.createdAt,
    ...(version.thumbnailHash === undefined ? {} : { thumbnailHash: version.thumbnailHash }),
    bytes: bytes.get(version.id) ?? 0,
    ...(published === undefined
      ? {}
      : { published: { at: published.publishedAt, ...(to === undefined ? {} : { to }) } }),
    ...(version.renamed === undefined ? {} : { renamed: version.renamed }),
    ...(version.kept
      ? { keptBy: "person" as const }
      : version.liveSite &&
          version.kind === "auto" &&
          (version.reason !== "on-publish" || published !== undefined)
        ? { keptBy: "live-site" as const }
        : {}),
  };
}

const failed = (reason: StaleReason | "read-only" | "unknown") =>
  ({ status: "failed", reason }) as const;

/**
 * `change` with the open site's store, as a change to its versions: refused on a site opened
 * read-only, and any other failure logged as Webforge could not `what`.
 */
function changeVersions<T>(
  site: SiteStore,
  what: string,
  change: (store: ProjectStore) => T,
): Promise<T | ReturnType<typeof failed>> {
  return site.withStore<T | ReturnType<typeof failed>>(
    "shared",
    (store) => {
      try {
        return change(store);
      } catch (error) {
        if (error instanceof ReadOnlyProjectError) return failed("read-only");
        logFailure(`Webforge could not ${what}`, error);
        return failed("unknown");
      }
    },
    failed,
  );
}

/**
 * The open site's versions, newest first, and what they keep; and what Clean up would give back
 * when it's worth suggesting (#2247), keeping what `keepFor` says a clean-up keeps (nothing is
 * suggested when that can't be known).
 */
export function listVersions(
  site: SiteStore,
  keepFor: (store: ProjectStore) => ReadonlySet<string> | undefined,
): Promise<ListVersionsResult> {
  return site.withStore<ListVersionsResult>(
    "shared",
    (store) => {
      const space = store.versionSpace();
      const bytes = new Map(space.versions.map(({ id, bytes: own }) => [id, own]));
      const destinations = new Map(
        store.readMeta("publishDestinations").map(({ id, name }) => [id, name]),
      );
      const keep = store.info.readOnly ? undefined : keepFor(store);
      const reclaimable = keep === undefined ? undefined : reclaimableOf(store, keep);
      return {
        status: "ok",
        versions: store.listVersions().map((version) => summaryOf(version, bytes, destinations)),
        bytes: space.bytes,
        ...(reclaimable !== undefined && worthGivingBack(reclaimable.bytes, reclaimable.fileBytes)
          ? { cleanUpFrees: reclaimable.bytes }
          : {}),
      };
    },
    failed,
  );
}

/**
 * What Clean up would give back of `store` (#2247), or `undefined` if the dry run fails: a
 * suggestion is never worth losing the list over.
 */
function reclaimableOf(store: ProjectStore, keep: ReadonlySet<string>) {
  try {
    return store.reclaimable(keep);
  } catch (error) {
    logFailure("Webforge could not tell what Clean up would give back", error);
    return undefined;
  }
}

/** What {@link saveVersion} saves. */
export type VersionToSave = {
  readonly name: string;
  readonly reason: VersionReason;
  /**
   * How many automatic versions to keep: older ones are deleted once an automatic one is saved.
   * Without it none are, as for one whose publish may not go live (#3178).
   */
  readonly kept?: number;
  /**
   * The documents a publish read as it started (`ProjectStore.readManifest`), for the version it
   * went live with (`on-publish`, ADR 0018 §3); the site's file as it is by default.
   */
  readonly documents?: VersionManifest;
  /** Where that version was published, and what the live check found. */
  readonly publishedTo?: VersionPublish;
};

/**
 * Saves the site as its file holds it as a version (P3); its picture is added after it is drawn
 * ({@link addVersionPicture}, #1561). An automatic version
 * then deletes the oldest automatic ones past `kept`; the person's own are never deleted.
 */
export function saveVersion(site: SiteStore, version: VersionToSave): Promise<SaveVersionResult> {
  return changeVersions(site, "save a version of a site", (store) => ({
    status: "saved" as const,
    version: summaryOf(saveVersionIn(store, version), new Map()),
  }));
}

/** {@link saveVersion} in `store`, which the caller holds. */
export function saveVersionIn(store: ProjectStore, version: VersionToSave): VersionInfo {
  const saved = store.saveVersion(version.name, version.reason, {
    ...(version.documents === undefined ? {} : { documents: version.documents }),
    ...(version.publishedTo === undefined ? {} : { publishedTo: version.publishedTo }),
  });
  if (saved.kind === "auto" && version.kept !== undefined) store.pruneAutoVersions(version.kept);
  return saved;
}

/**
 * Renames version `id` or keeps it (#1484, #1494): an empty name puts back the one it was saved
 * with. Neither changes the site, so neither is an undo step.
 */
export function updateVersion(
  site: SiteStore,
  id: string,
  update: VersionUpdate,
): Promise<UpdateVersionResult> {
  return changeVersions(site, "change a version of a site", (store) =>
    store.updateVersion(id, update)
      ? { status: "updated" as const }
      : { status: "not-found" as const },
  );
}

/**
 * Gives version `id` its picture, a JPEG drawn after it was saved (#1561). Not an undo step: it
 * doesn't change the site.
 */
export function addVersionPicture(
  site: SiteStore,
  id: string,
  picture: Uint8Array,
): Promise<AddVersionPictureResult> {
  return changeVersions(site, "add a version's picture", (store) =>
    store.setVersionThumbnail(id, picture)
      ? { status: "added" as const }
      : { status: "not-found" as const },
  );
}

/** Deletes version `id`; the space it alone kept is given back as the site closes. */
export function deleteVersion(site: SiteStore, id: string): Promise<DeleteVersionResult> {
  return changeVersions(site, "delete a version of a site", (store) =>
    store.deleteVersion(id) ? { status: "deleted" as const } : { status: "not-found" as const },
  );
}

/** Version `id`'s site, migrated to this Webforge's site format, to preview or restore it. */
export function readVersionSite(site: SiteStore, id: string): Promise<ReadVersionSiteResult> {
  return site.withStore<ReadVersionSiteResult>(
    "shared",
    (store) => {
      const read = readVersionSiteIn(store, id);
      if (read.status !== "unreadable") return read;
      logFailure("Webforge could not read a version of a site", read.error);
      return { status: "unreadable", reason: read.reason };
    },
    failed,
  );
}

/**
 * Reads version `id` with what it reaches, to open as a new site (P5), with `reader`, in its thread
 * (#2751). On the gate's exclusive side: the thread's connection locks the file for reading, so
 * saves wait for it here, not on main's thread. `canceled` once another site has opened.
 */
export function readVersionToOpen(
  site: SiteStore,
  id: string,
  reader: Pick<SiteReader, "readVersion">,
): Promise<VersionRead> {
  const notRead = (reason: StaleReason): VersionRead =>
    reason === "stale-session" ? { status: "canceled" } : { status: "failed", reason: "corrupt" };
  return reader.readVersion(id, (read) =>
    site.withStore<VersionRead>(
      "exclusive",
      () => {
        const path = site.openPath();
        return path === undefined ? notRead("no-site") : read(path);
      },
      notRead,
    ),
  );
}
