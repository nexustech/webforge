import type { StaleReason } from "../shared/ipc/project.js";
import type { ListVersionsResult, ReadVersionSiteResult } from "../shared/ipc/versions.js";
import type { ProjectSummary } from "../shared/ipc-contract.js";
import { exportChoices, setExportChoices } from "./export/export-choices.js";
import type { importFile } from "./site/site-import.js";
import { readMedia, storeBlobs, storeCopiedMedia } from "./site/site-media.js";
import type { SiteStore } from "./site/site-store.js";
import {
  addVersionPicture,
  deleteVersion,
  saveVersion,
  updateVersion,
  versionPackage,
} from "./site/site-versions.js";
import { saveSiteZip } from "./site/site-zip.js";

/** Operations of a site: each its module's function of the site, then the call's own arguments. */
export type SiteOperations = Readonly<
  Record<string, (site: SiteStore, ...args: never[]) => unknown>
>;

/**
 * The open site's operations that need nothing but the site (A13), each its own module's function
 * of the site and the call's arguments. {@link SessionSite} has each without the site, and
 * `ProjectSession.forSession` binds each to the site of an opening, so an operation is added
 * here once (#2418). One that needs more of the session, or does more, is written out in both.
 */
export const SITE_OPERATIONS = {
  /** The bytes of a Media file in the site, by hash; never a site document. */
  readMedia,
  /** Imports a file as Media item `mediaId`'s asset (1.16, R13b); loaded with the first (#892). */
  importFile: async (...args: Parameters<typeof importFile>) =>
    (await import("./site/site-import.js")).importFile(...args),
  /** Stores a pasted Media item's bytes, unless the site has them (1.25). */
  storeCopiedMedia,
  /** Stores files' bytes for the site's code, all or none (Download and bundle, 3.9). */
  storeBlobs,
  /** What the person chose for the site's last export (3.3); the defaults once it isn't open. */
  exportChoices,
  /** Remembers the person's export choices with the site; nothing once it isn't open. */
  setExportChoices,
  /** Saves a copy of the site as a ZIP at `path` (4.7); `canceled` once it isn't open. */
  saveSiteZip,
  /** Saves the site's file as it is as a version (4.6). */
  saveVersion,
  /** Renames a version or keeps it (#1484, #1494). */
  updateVersion,
  /** Gives a version its picture, drawn after it was saved (#1561). */
  addVersionPicture,
  /** Deletes a version (4.6). */
  deleteVersion,
  /** A version as a site of its own, to open as a new site (4.6, P5). */
  versionPackage,
} as const satisfies SiteOperations;

/**
 * `operations` as the calls of one site: each without its first argument, the site. One whose
 * first argument isn't a site is `never`, though {@link SITE_OPERATIONS} refuses one first.
 */
export type BoundToSite<Operations> = {
  readonly [Name in keyof Operations]: Operations[Name] extends (
    site: SiteStore,
    ...args: infer Args extends readonly unknown[]
  ) => infer Answer
    ? (...args: Args) => Answer
    : never;
};

/** Each of `operations`, called with `site` before the call's own arguments. */
export function bindToSite<Operations extends SiteOperations>(
  operations: Operations,
  site: SiteStore,
): BoundToSite<Operations> {
  const bound = Object.entries(operations).map(([name, operation]) => [
    name,
    (...args: never[]) => operation(site, ...args),
  ]);
  // `Object.fromEntries` can't give a mapped type its keys: each entry is the operation of its
  // name, bound to the site, as `bindToSite`'s test holds.
  return Object.fromEntries(bound) as BoundToSite<Operations>;
}

/**
 * The open site as one renderer's call may read or change it (R6, #663):
 * `ProjectSession.forSession`, the only way to its Media, its export choices and its copy as
 * a ZIP. Each method checks the session again, so a call that waited (for a dialog, the clipboard,
 * or an export) while a hand-off replaced the site reads and changes nothing in the new one. Each is
 * an operation of its own module on `ProjectSession.site` (A13): {@link SITE_OPERATIONS},
 * and the four written out here.
 */
export type SessionSite = BoundToSite<typeof SITE_OPERATIONS> & {
  /** The open site, or `null`. */
  current(): ProjectSummary | null;
  /** Why the call can't use the open site now (see `ProjectSession.staleReason`). */
  staleReason(): StaleReason | undefined;
  /** The site's versions and the space they take (4.6); with the session's own clean-up. */
  listVersions(): Promise<ListVersionsResult>;
  /**
   * A version's site, to preview or restore it (4.6); its Media is kept for Undo and Redo once
   * read.
   */
  readVersionSite(id: string): Promise<ReadVersionSiteResult>;
};
