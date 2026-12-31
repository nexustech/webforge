import { type SiteDoc, SiteFormatError, siteDocSchema, siteDocuments } from "@webforge/model";
import { z } from "zod";
import { reachableBlobs } from "./blob-reach.js";
import type { NewSiteContent } from "./create-project.js";
import { ProjectFileError } from "./errors.js";
import { META, PACKAGED_META, type PackagedMetaName } from "./meta.js";
import type { ProjectStore } from "./project-store.js";
import type { NewAsset, StoredBlob } from "./store-types.js";

// A site package (A26): one site with everything it needs to open as a new site, and the one shape
// a site's ZIP (4.7) and opening a version as a new site (4.6) share. A ZIP writes it out, with the
// versions besides; docs/site-zip.md documents the layout.

/**
 * What a project keeps beside its site that a package carries: the person's choices for the site,
 * which a lossless round trip keeps, the settings `META` marks `packaged` (#1992). Design or Content
 * mode, the last export's choices and what Site Check ignores.
 *
 * Not carried, so a package always opens as a new site: the project's id and creation time (the
 * new file has its own, so publishing tells the copy from the original, A8), its storage format,
 * its backups, its publish destinations (ADR 0018 §2: a copy adds its own, so it can't publish over
 * the original's folder unasked), and its saved publish passwords and code trust, which the app
 * keeps in its own data under the project id (security review S1 and S2).
 */
export const sitePackageProjectSchema = z.strictObject(
  Object.fromEntries(PACKAGED_META.map((name) => [name, META[name].schema])) as {
    [K in PackagedMetaName]: (typeof META)[K]["schema"];
  },
);

/** See {@link sitePackageProjectSchema}. */
export type SitePackageProject = z.infer<typeof sitePackageProjectSchema>;

/** A blob a package carries, with the SHA-256 it is stored under. */
type Hashed<T> = T & { readonly hash: string };

/** One site, ready to fill a new project with. */
export type SitePackage = {
  /** The site, migrated to this app's format. */
  readonly site: SiteDoc;
  /** The original of each Media item the site reaches, with its name and dimensions. */
  readonly media: readonly Hashed<NewAsset>[];
  /** Other files the site names by their SHA-256, such as bundled code (3.9). */
  readonly files: readonly Hashed<StoredBlob>[];
  readonly project: SitePackageProject;
};

/** What `store` keeps beside its site that a package carries. */
export function packageProject(store: ProjectStore): SitePackageProject {
  return Object.fromEntries(
    PACKAGED_META.map((name) => [name, store.readMeta(name)]),
  ) as SitePackageProject;
}

/**
 * The Media originals and other files in `store` that `sites` reach, as garbage collection keeps
 * them: an asset or file none of them names isn't carried. A blob that has gone is left out.
 */
export function packageBlobs(
  store: ProjectStore,
  sites: readonly SiteDoc[],
): Pick<SitePackage, "media" | "files"> {
  const reached = reachableBlobs(sites.flatMap(siteDocuments));
  // Two Media items can share an original (the same file imported twice): each is carried.
  const assets = store.listAssets().filter((asset) => reached.has(asset.hash));
  const originals = new Set(assets.map((asset) => asset.hash));
  const media = assets.flatMap((asset): Hashed<NewAsset>[] => {
    const blob = store.readBlob(asset.hash);
    return blob === undefined
      ? []
      : [
          {
            mediaId: asset.mediaId,
            data: blob.data,
            mime: asset.mime,
            width: asset.width,
            height: asset.height,
            originalName: asset.originalName,
            hash: asset.hash,
          },
        ];
  });
  const files = [...reached]
    .filter((hash) => !originals.has(hash))
    .sort()
    .flatMap((hash) => {
      const blob = store.readBlob(hash);
      return blob === undefined ? [] : [{ ...blob, hash }];
    });
  return { media, files };
}

/** `site` as `store` holds it, with what it reaches, as a package. */
export function sitePackageOf(store: ProjectStore, site: SiteDoc): SitePackage {
  return { site, ...packageBlobs(store, [site]), project: packageProject(store) };
}

/** What `buildSiteFile` fills a new site's file with from `pack`. */
export function packageContent(pack: SitePackage): NewSiteContent {
  return {
    files: pack.files,
    // Without the hashes: the build takes its own of the bytes, so none is stored under another's.
    assets: pack.media.map((asset) => ({ asset })),
    site: pack.site,
    project: pack.project,
  };
}

/** A version's site, migrated and checked, or why it can't be read. */
export type VersionSite =
  | { readonly status: "ok"; readonly site: SiteDoc }
  | { readonly status: "not-found" }
  | {
      readonly status: "unreadable";
      readonly reason: "invalid" | SiteFormatError["code"];
      /** What reading it threw, for the caller's log, by its code only. */
      readonly error?: unknown;
    };

/**
 * Version `id`'s site in `store`, migrated to this Webforge's site format and checked: to preview,
 * restore or republish it on main, or to open it as a new site in a thread (#2751).
 */
export function readVersionSite(store: ProjectStore, id: string): VersionSite {
  try {
    const read = store.readVersionSite(id);
    if (read === undefined) return { status: "not-found" };
    const checked = siteDocSchema.safeParse(read);
    return checked.success
      ? { status: "ok", site: checked.data }
      : { status: "unreadable", reason: "invalid" };
  } catch (error) {
    if (error instanceof SiteFormatError || error instanceof ProjectFileError) {
      return {
        status: "unreadable",
        reason: error instanceof SiteFormatError ? error.code : "invalid",
        error,
      };
    }
    throw error;
  }
}
