import type { PageId } from "@webforge/model";
import type { StoreApi } from "zustand/vanilla";
import type { VersionSummary } from "../../shared/ipc/versions.js";
import type { UnaskedAction } from "../shell/confirm-site-wide.js";
import type { Loaded } from "./loaded.js";

// Version History's list and actions as the window's areas see them (4.6): Version History makes
// them, and AI apps' While you were away restores with them (5.36). Here, in editor/, so the
// service that shares them names no area (`renderer-editor-imports-no-area`).

/** The site's versions as main lists them. */
type VersionListing = {
  /** Newest first. */
  readonly versions: readonly VersionSummary[];
  /** What all of them keep that the site itself doesn't. */
  readonly bytes: number;
  /**
   * What Clean up would give back to the disk, when it's worth suggesting and the suggestion
   * hasn't been dismissed this opening (#2247).
   */
  readonly cleanUpFrees?: number;
};

/** What the Version History panel shows: the site's versions once main has listed them. */
export type VersionListState = Loaded<VersionListing>;

/** The open site's versions, listed again after each change to them. */
export type VersionList = {
  readonly state: StoreApi<VersionListState>;
  /** Lists the versions again; resolves once the newest listing is shown. */
  refresh(): Promise<void>;
  /** Stops suggesting Clean up for this opening (#2247): it comes back with the next one. */
  dismissCleanUp(): void;
};

/** What the Version History panel and its commands do. */
export type VersionActions = {
  /**
   * Shows `version`'s site in the browser as it was, read-only, at the page the editor shows (or
   * its home page); true once opened.
   */
  preview(version: VersionSummary): Promise<boolean>;
  /**
   * Gives version `id`, just saved, its picture (#1561): page `pageId`, the one shown as it was
   * saved, or the version's home page if it has no such page, from the top, drawn from the
   * version's own site as the export draws it. Says nothing if it can't: the version is saved,
   * without a picture. True once added.
   */
  addPicture(id: string, pageId: PageId): Promise<boolean>;
  /**
   * Saves the person's own version, named `name` (Save Version…): why it wasn't saved, for the
   * dialog that asked to say, or nothing once it is.
   */
  save(name: string): Promise<string | undefined>;
  /**
   * Restores `version` as one undo step, "Restored version '…'", once a version of the site as it
   * is now is saved; true once restored. `unasked`: made without its question, as the person chose
   * (#2543), so its notice offers Undo, longer, and goes once another change follows.
   */
  restore(version: VersionSummary, options?: { readonly unasked?: boolean }): Promise<boolean>;
  /** Republishes `version` (4.6b): the site's destinations open, to choose where. */
  republish(version: VersionSummary): void;
  /**
   * Renames `version` (#1484): an empty name, or the name it was saved with, puts that one back.
   * The name it has already changes nothing. Not an undo step: the site doesn't change. Why it
   * wasn't renamed, for the dialog to say, or nothing once done, or with nothing to do.
   */
  rename(version: VersionSummary, name: string): Promise<string | undefined>;
  /**
   * Keeps `version`, one {appName} saved, or stops keeping it (#1494): kept, it is never deleted
   * with the oldest. Not an undo step. True once done.
   */
  keep(version: VersionSummary, kept: boolean): Promise<boolean>;
  /** Deletes `version`; true once deleted. */
  remove(version: VersionSummary): Promise<boolean>;
  /** Opens `version` as a new site where the person chooses (P5), which replaces this one. */
  openAsNewSite(version: VersionSummary): Promise<void>;
  /**
   * Clean up (P3): removes what nothing needs any more and gives the space back to the disk,
   * saying it's working meanwhile; true once done.
   */
  cleanUp(): Promise<boolean>;
  /**
   * The automatic version before a change to every page (`setBeforeSiteWideAction`, A21): one for
   * each action the person confirms, named after it, and one before the first theme change that
   * asks no question in each opening of the site.
   */
  beforeSiteWide(action: UnaskedAction, options: { readonly asked: boolean }): Promise<void>;
};
