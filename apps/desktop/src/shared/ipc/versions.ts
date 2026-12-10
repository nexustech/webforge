import {
  DESTINATION_NAME_MAX,
  SITE_NAME_MAX,
  sha256HexSchema,
  siteDocSchema,
  VERSION_NAME_MAX,
  versionReasonSchema,
} from "@webforge/model";
import { z } from "zod";
import type { IpcEvent } from "../ipc-event.js";
import { type PreviewPage, pagePathSchema } from "./preview.js";
import type { ProjectResult } from "./project.js";
import { projectResultSchema, sessionIdSchema } from "./project.js";
import { type SiteContent, siteContentSchema } from "./site.js";

/**
 * The reasons the renderer asks main to save a version for: the person's own, and the automatic
 * ones it takes before a restore and before a site-wide change (ADR 0018 §3). Main saves the daily
 * one itself, and 4.5's publish the one it goes live with.
 */
const requestedReasonSchema = versionReasonSchema.extract([
  "manual",
  "before-restore",
  "before-site-wide",
]);

/** See {@link requestedReasonSchema}. */
export type RequestedVersionReason = z.infer<typeof requestedReasonSchema>;

/** A version as Version History lists it. */
const versionSummarySchema = z.strictObject({
  id: z.uuid(),
  /** The person's name for it; empty for one Webforge saved, which the panel names by `reason`. */
  name: z.string().max(VERSION_NAME_MAX),
  reason: versionReasonSchema,
  /** When it was saved: ISO 8601, UTC. */
  createdAt: z.iso.datetime(),
  /**
   * Its picture's hash, a JPEG of the top of the page shown as it was saved, drawn as the export
   * draws it (#1561), served as `webforge-media://original/<hash>`. It comes a moment after the
   * version, and some have none.
   */
  thumbnailHash: sha256HexSchema.optional(),
  /** What it alone keeps in the file: what deleting it would free. */
  bytes: z.int().nonnegative(),
  /**
   * When it was last published (ISO 8601, UTC), and to which of the site's destinations, by name:
   * none once that destination is removed (4.6b).
   */
  published: z
    .strictObject({
      at: z.iso.datetime(),
      to: z.string().max(DESTINATION_NAME_MAX).optional(),
    })
    .optional(),
  /**
   * The person's name for it, from Rename… (#1484); `name` stays the one it was saved with, which
   * an empty name puts back.
   */
  renamed: z.string().max(VERSION_NAME_MAX).optional(),
  /**
   * Why pruning never deletes one Webforge saved: the person keeps it (#1494), or the live site
   * came from it. Absent for the others, and for the person's own, which are always kept.
   */
  keptBy: z.enum(["person", "live-site"]).optional(),
});

/** A version as Version History lists it. */
export type VersionSummary = z.infer<typeof versionSummarySchema>;

/** Why a call about the open site's versions did nothing. */
const failureSchema = z.strictObject({
  status: z.literal("failed"),
  /**
   * No site is open, another opened since the renderer loaded (`stale-session`), the site is from
   * a newer Webforge (`read-only`), or something else went wrong.
   */
  reason: z.enum(["no-site", "stale-session", "read-only", "unknown"]),
});

const listResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("ok"),
    /** Newest first. */
    versions: z.array(versionSummarySchema),
    /** What all the versions keep that the site itself doesn't. */
    bytes: z.int().nonnegative(),
    /**
     * What Clean up would give back to the disk, when that's worth suggesting (#2247): the same
     * measure as a close's VACUUM (`worthGivingBack`). Absent otherwise.
     */
    cleanUpFrees: z.int().positive().exactOptional(),
  }),
  failureSchema,
]);

/** The open site's versions. */
export type ListVersionsResult = z.infer<typeof listResultSchema>;

const saveResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("saved"), version: versionSummarySchema }),
  /**
   * Not saved: a version before a change to every page was saved in this opening less than five
   * minutes ago, and holds the site from before the burst of changes (4.6, coordinator 6 Nov).
   */
  z.strictObject({ status: z.literal("skipped") }),
  failureSchema,
]);

/** Outcome of saving a version. */
export type SaveVersionResult = z.infer<typeof saveResultSchema>;

const deleteResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("deleted") }),
  /** There is no such version, or no longer. */
  z.strictObject({ status: z.literal("not-found") }),
  failureSchema,
]);

/** Outcome of deleting a version. */
export type DeleteVersionResult = z.infer<typeof deleteResultSchema>;

/** What a version's update changes: its name (empty puts back its own), or whether it's kept. */
const versionUpdateSchema = z
  .strictObject({
    name: z.string().trim().max(VERSION_NAME_MAX).optional(),
    kept: z.boolean().optional(),
  })
  .refine((update) => update.name !== undefined || update.kept !== undefined, {
    message: "An update changes the name or whether the version is kept",
  });

/** See {@link versionUpdateSchema}. */
export type VersionUpdate = z.infer<typeof versionUpdateSchema>;

const updateResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("updated") }),
  /** There is no such version, or no longer. */
  z.strictObject({ status: z.literal("not-found") }),
  failureSchema,
]);

/** Outcome of renaming a version or keeping it. */
export type UpdateVersionResult = z.infer<typeof updateResultSchema>;

/** Outcome of giving a version its picture (#1561): `failed` with `draw` when it couldn't be drawn. */
const addPictureResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("added") }),
  z.strictObject({ status: z.literal("not-found") }),
  failureSchema.extend({ reason: z.enum([...failureSchema.shape.reason.options, "draw"]) }),
]);

export type AddVersionPictureResult = z.infer<typeof addPictureResultSchema>;

const readSiteResultSchema = z.discriminatedUnion("status", [
  /** The version's site, migrated to this Webforge's site format. */
  z.strictObject({ status: z.literal("ok"), site: siteDocSchema }),
  z.strictObject({ status: z.literal("not-found") }),
  /** Its documents don't make a valid site, or use a newer site format, or one before the floor. */
  z.strictObject({
    status: z.literal("unreadable"),
    reason: z.enum(["invalid", "newer-format", "older-format"]),
  }),
  failureSchema,
]);

/** A version's site, to preview or restore it. */
export type ReadVersionSiteResult = z.infer<typeof readSiteResultSchema>;

const cleanUpResultSchema = z.discriminatedUnion("status", [
  /** Cleaned up: `freedBytes` is what the file gave back to the disk. */
  z.strictObject({ status: z.literal("cleaned"), freedBytes: z.int().nonnegative() }),
  failureSchema,
]);

/** Outcome of Clean up. */
export type CleanUpVersionsResult = z.infer<typeof cleanUpResultSchema>;

/** IPC channels of the `versions` domain (`versions:*`), on the open site (F-SITE-4, 4.6). */
export const versionsChannels = {
  /** The open site's versions, and the space they take. */
  listVersions: {
    channel: "versions:list",
    request: z.tuple([sessionIdSchema]),
    response: listResultSchema,
  },
  /**
   * Saves the site as a version, with a picture of the canvas, once main has asked the renderer to
   * save its last changes (ADR 0018 §3). An automatic one deletes the oldest automatic
   * versions past the person's Versions kept.
   */
  saveVersion: {
    channel: "versions:save",
    request: z.tuple([
      sessionIdSchema,
      z.strictObject({
        name: z.string().trim().max(VERSION_NAME_MAX),
        reason: requestedReasonSchema,
      }),
    ]),
    response: saveResultSchema,
  },
  /**
   * Renames a version or keeps it (#1484, #1494): one request for both. Neither changes the site,
   * so neither is an undo step.
   */
  updateVersion: {
    channel: "versions:update",
    request: z.tuple([sessionIdSchema, z.uuid(), versionUpdateSchema]),
    response: updateResultSchema,
  },
  /** Deletes a version. */
  deleteVersion: {
    channel: "versions:delete",
    request: z.tuple([sessionIdSchema, z.uuid()]),
    response: deleteResultSchema,
  },
  /**
   * Clean up (P3): removes what nothing in the site, its versions or Undo needs any more, and gives
   * the free space back to the disk, however long that takes; saves wait meanwhile. Main asks the
   * renderer to save its last changes first.
   */
  cleanUpVersions: {
    channel: "versions:clean-up",
    request: z.tuple([sessionIdSchema]),
    response: cleanUpResultSchema,
  },
  /**
   * Draws version `id`'s picture from its site, as the renderer gives it with the page to show, off
   * screen as the export draws it, and gives the version it (#1561). Asked once main has said the
   * version is saved (`versionsEvents.saved`).
   */
  addVersionPicture: {
    channel: "versions:add-picture",
    request: z.tuple([sessionIdSchema, z.uuid(), siteContentSchema, pagePathSchema]),
    response: addPictureResultSchema,
  },
  /** A version's site, to preview or restore it in the editor. */
  readVersionSite: {
    channel: "versions:read-site",
    request: z.tuple([sessionIdSchema, z.uuid()]),
    response: readSiteResultSchema,
  },
  /**
   * Opens a version as a new site where the person chooses (P5): its pages, Media and choices,
   * with no publish destinations (ADR 0018 §2). It replaces the open site, as New Site does. The
   * renderer words the name the save dialog offers ("Rosa's Bakery (Before the menu)"), so it
   * isn't the open site's own file.
   */
  openVersionAsNewSite: {
    channel: "versions:open-as-new-site",
    request: z.tuple([sessionIdSchema, z.uuid(), z.string().trim().min(1).max(SITE_NAME_MAX)]),
    response: projectResultSchema,
  },
} as const;

/** Messages the main process sends to the renderer in the `versions` domain. */
export const versionsEvents = {
  /**
   * A version was saved, by its opening and id: by the person, before a change to every page or a
   * restore, or before an AI app's or the assistant's changes. The renderer then asks for its
   * picture (`addVersionPicture`, #1561).
   */
  saved: { channel: "versions:saved", args: z.tuple([sessionIdSchema, z.uuid()]) },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.versions`: Version History (F-SITE-4, 4.6). */
export interface VersionsApi {
  /** The open site's versions, newest first, and the space they take. */
  list(sessionId: string): Promise<ListVersionsResult>;
  /** Saves the site as a version, its last changes saved first; end the canvas's edit before. */
  save(
    sessionId: string,
    version: { readonly name: string; readonly reason: z.infer<typeof requestedReasonSchema> },
  ): Promise<SaveVersionResult>;
  /** Renames version `id` (an empty name puts back its own), or keeps it or stops keeping it. */
  update(sessionId: string, id: string, update: VersionUpdate): Promise<UpdateVersionResult>;
  /** Deletes version `id`. */
  delete(sessionId: string, id: string): Promise<DeleteVersionResult>;
  /** Version `id`'s site, to preview or restore it. */
  readSite(sessionId: string, id: string): Promise<ReadVersionSiteResult>;
  /**
   * Draws version `id`'s picture from `site`, the version's own, at `page`, and gives the version
   * it (#1561): once main has said the version is saved (`onSaved`).
   */
  addPicture(
    sessionId: string,
    id: string,
    site: SiteContent,
    page: PreviewPage,
  ): Promise<AddVersionPictureResult>;
  /** Calls `listener` with each version main saves, by its opening and id (#1561). */
  onSaved(listener: (sessionId: string, id: string) => void): () => void;
  /** Clean up: removes what nothing needs any more and gives the space back to the disk. */
  cleanUp(sessionId: string): Promise<CleanUpVersionsResult>;
  /** Opens version `id` as a new site named `name`, which replaces the open one. */
  openAsNewSite(sessionId: string, id: string, name: string): Promise<ProjectResult>;
}
