import {
  type VersionPublish,
  versionKindSchema,
  versionPublishSchema,
  versionReasonSchema,
} from "@webforge/model";
import { z } from "zod";
import { LIVE_SITE_VERSIONS, V1_REASON, V1_SITE_FORMAT } from "./schema.js";
import { readRow } from "./schema-check.js";
import { type AssetInfo, reasonOfKind, type VersionInfo } from "./store-types.js";

// The rows a project store reads, as it reads them (#986, out of `project-store.ts`): each checked,
// as the file is untrusted.

export const documentRowSchema = z.object({ id: z.string(), kind: z.string(), hash: z.string() });
export const blobRowSchema = z.object({ mime: z.string(), data: z.instanceof(Uint8Array) });
const versionRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: versionKindSchema,
  reason: z.string(),
  created_at: z.string(),
  site_format: z.number(),
  thumbnail_hash: z.string().nullable(),
  published_to: z.string().nullable(),
  renamed: z.string().nullable(),
  kept: z.union([z.literal(0), z.literal(1)]),
  live_site: z.union([z.literal(0), z.literal(1)]),
});

/** A version's row as {@link VERSION_COLUMNS} reads it. */
export function toVersionInfo(row: unknown): VersionInfo {
  const version = readRow(versionRowSchema, row);
  // A newer Webforge may save for a reason this one doesn't know: who saved it is still known.
  const reason = versionReasonSchema.safeParse(version.reason);
  return {
    id: version.id,
    name: version.name,
    kind: version.kind,
    reason: reason.success ? reason.data : reasonOfKind(version.kind),
    createdAt: version.created_at,
    siteFormat: version.site_format,
    thumbnailHash: version.thumbnail_hash ?? undefined,
    publishedTo: publishOf(version.published_to),
    renamed: version.renamed ?? undefined,
    kept: version.kept === 1,
    liveSite: version.live_site === 1,
  };
}

/** What a version's `published_to` says, if it says it: a fact to show, never one to fail on. */
function publishOf(text: string | null): VersionPublish | undefined {
  if (text === null) return undefined;
  try {
    const parsed = versionPublishSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The columns a version is read from, in a query over `versions AS versions_v1`: by name, so a
 * newer format's added ones are never read. An older file, opened read-only, says what its
 * migration would: a format 1 one why and in which site format, and none renamed or kept.
 */
export const VERSION_COLUMNS = (format: number) => {
  const own = format >= 3 ? "renamed, kept" : "NULL AS renamed, 0 AS kept";
  return format >= 2
    ? `id, name, kind, reason, created_at, site_format, thumbnail_hash, published_to, ${own},
       versions_v1.rowid IN (${LIVE_SITE_VERSIONS}) AS live_site`
    : `id, name, kind, ${V1_REASON} AS reason, created_at, ${V1_SITE_FORMAT} AS site_format,
       NULL AS thumbnail_hash, NULL AS published_to, ${own}, 0 AS live_site`;
};

/**
 * The site format `documents`' `site` document records, or `undefined` when there's no `site`
 * document or it records none that's valid: the one reader of it in storage's JavaScript (#1974).
 */
export function recordedSiteFormat(
  documents: Iterable<{ readonly id: string; readonly content: unknown }>,
): number | undefined {
  for (const { id, content } of documents) {
    if (id !== "site") continue;
    const site = z.object({ formatVersion: z.int().positive() }).safeParse(content);
    return site.success ? site.data.formatVersion : undefined;
  }
  return undefined;
}

/** What {@link recordedSiteName} reads of a `settings` document. */
const namedSettingsSchema = z.object({ general: z.object({ name: z.string().min(1) }) });

/** The site's name in `content`, its `settings` document's; `undefined` when none there is valid. */
export function recordedSiteName(content: unknown): string | undefined {
  const settings = namedSettingsSchema.safeParse(content);
  return settings.success ? settings.data.general.name : undefined;
}

/**
 * The site format `documents`' `site` document records, or 1 when it records none: `V1_SITE_FORMAT`'s
 * rule in SQL. Model's `migrateSite` reads it more strictly, refusing a site without one, as it
 * must know what to migrate from.
 */
export function siteFormatOf(
  documents: Iterable<{ readonly id: string; readonly content: unknown }>,
): number {
  return recordedSiteFormat(documents) ?? 1;
}

const assetRowSchema = z.object({
  media_id: z.string(),
  blob_hash: z.string(),
  mime: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  original_name: z.string(),
});

/** The columns an asset is read from: by name, so a newer format's added ones are never read. */
export const ASSET_COLUMNS = "media_id, blob_hash, mime, width, height, original_name";

export function toAssetInfo(row: unknown): AssetInfo {
  const asset = readRow(assetRowSchema, row);
  return {
    mediaId: asset.media_id,
    hash: asset.blob_hash,
    mime: asset.mime,
    width: asset.width ?? undefined,
    height: asset.height ?? undefined,
    originalName: asset.original_name,
  };
}
