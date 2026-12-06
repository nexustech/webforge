import { z } from "zod";

// A site's saved versions, as the file keeps them and as the app shows them (#1974). Storage
// writes and reads them; the IPC, the export worker and the renderer, which can't import storage
// (dependency-cruiser's renderer-no-node-packages), check them with these same schemas.

/** Who saved a version: the person (`manual`) or Webforge (`auto`). */
export const VERSION_KINDS = ["manual", "auto"] as const;

/** See {@link VERSION_KINDS}. */
export const versionKindSchema = z.enum(VERSION_KINDS);

/** See {@link VERSION_KINDS}. */
export type VersionKind = (typeof VERSION_KINDS)[number];

/**
 * Why a version was saved (storage format 2, for 4.6; ADR 0020): the person saved it (`manual`), or
 * Webforge did, on the site's first opening of the day, before a restore, before a change to every
 * page, or as the site went live. Only `manual` ones are the person's: pruning never deletes them.
 */
export const VERSION_REASONS = [
  "manual",
  "daily",
  "before-restore",
  "before-site-wide",
  "on-publish",
] as const;

/** See {@link VERSION_REASONS}. */
export const versionReasonSchema = z.enum(VERSION_REASONS);

/** See {@link VERSION_REASONS}. */
export type VersionReason = (typeof VERSION_REASONS)[number];

/**
 * What the live check found as a publish went live (ADR 0018 §3): the site as built, something
 * else, no answer, or not checked (`@webforge/publish`'s `Verification`, which carries each
 * answer's own details).
 */
export const publishCheckSchema = z.enum(["live", "different", "unreachable", "unchecked"]);

/** See {@link publishCheckSchema}. */
export type PublishCheck = z.infer<typeof publishCheckSchema>;

/**
 * Where a version was published, and what the live check found then (ADR 0018 §3): the last time,
 * when it has been republished.
 */
export const versionPublishSchema = z.strictObject({
  /** The site's publish destination (ADR 0018 §2). */
  destinationId: z.string().min(1).max(100),
  /** ISO 8601 timestamp (UTC). */
  publishedAt: z.iso.datetime(),
  check: publishCheckSchema,
  /** The publisher's own name for what went live, such as Netlify's deploy id. */
  deploy: z.string().min(1).max(200).optional(),
});

/** See {@link versionPublishSchema}. */
export type VersionPublish = z.infer<typeof versionPublishSchema>;
