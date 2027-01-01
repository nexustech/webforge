import { versionPublishSchema } from "@webforge/model";
import { FORMAT_VERSION } from "./schema.js";
import { kindOf, type NewVersion, type VersionInfo, type VersionManifest } from "./store-types.js";

// How a version's row is written (#2751): by `ProjectStore`, which saves versions of the open site,
// and by `buildSiteFile`, which brings another site's into a new file.

/** Records a version: its row's parameters are {@link versionRow}'s. */
export const INSERT_VERSION = `INSERT INTO versions (id, name, kind, created_at, format_version, manifest, reason,
         site_format, thumbnail_hash, published_to, renamed, kept)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** A version's `renamed` column: the person's name, trimmed, or `NULL` for none (#1484). */
export const renamedColumn = (name: string | undefined): string | null => {
  const renamed = name?.trim() ?? "";
  return renamed === "" ? null : renamed;
};

/** {@link INSERT_VERSION}'s parameters for `version`, which holds `documents`. */
export function versionRow(
  version: NewVersion &
    Pick<VersionInfo, "siteFormat" | "thumbnailHash"> &
    Partial<Pick<VersionInfo, "publishedTo">>,
  documents: VersionManifest,
) {
  const kind = kindOf(version.reason);
  return [
    version.id,
    version.name,
    kind,
    version.createdAt,
    FORMAT_VERSION,
    JSON.stringify({ documents }),
    version.reason,
    version.siteFormat,
    version.thumbnailHash ?? null,
    version.publishedTo === undefined
      ? null
      : JSON.stringify(versionPublishSchema.parse(version.publishedTo)),
    renamedColumn(version.renamed),
    // Only a version Webforge saved can be kept: the person's own are kept anyway.
    version.kept === true && kind === "auto" ? 1 : 0,
  ] as const;
}
