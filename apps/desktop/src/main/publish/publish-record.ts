// What a publish records in the site's file, as it ends or once it's known what became of it
// (#3178). The publish has happened whatever becomes of this, so a failure is logged, never thrown.
import type { VersionPublish } from "@webforge/model";
import type { ProjectStore } from "@webforge/storage";
import { logFailure } from "../log.js";
import type { SiteStore } from "../site/site-store.js";

/** `work`, all of it or nothing said, on a site's file that can be written; `otherwise` when it can't, or it fails. */
export async function inFile<T>(
  site: Pick<SiteStore, "withStore">,
  what: string,
  otherwise: T,
  work: (store: ProjectStore) => T,
): Promise<T> {
  try {
    return await site.withStore<T>(
      "shared",
      (store) => (store.info.readOnly ? otherwise : work(store)),
      () => otherwise,
    );
  } catch (error) {
    logFailure(`Webforge could not ${what}`, error);
    return otherwise;
  }
}

/** Remembers in the site's file that it went live `at` (4.5). */
export function recordLive(site: Pick<SiteStore, "withStore">, at: Date): Promise<void> {
  return inFile(site, "record when the site was published", undefined, (store) =>
    store.writeMeta("lastPublishedAt", at.toISOString()),
  );
}

/**
 * Records on version `id` that it went live (4.6b, ADR 0018 §3), and gives whether it did: not in a
 * read-only site, nor once the version is gone. With `kept`, the oldest automatic versions past that
 * many go then, as it's the one saved as it was sent.
 */
export function confirmPublished(
  site: Pick<SiteStore, "withStore">,
  id: string,
  publishedTo: VersionPublish,
  kept?: number,
): Promise<boolean> {
  return inFile(site, "record where a version was published", false, (store) => {
    if (!store.recordPublish(id, publishedTo)) return false;
    if (kept !== undefined) store.pruneAutoVersions(kept);
    return true;
  });
}

/** Takes back version `id`, saved for a publish that didn't go live; whether the file was written. */
export function withdrawVersion(site: Pick<SiteStore, "withStore">, id: string): Promise<boolean> {
  return inFile(site, "take back a version that was not published", false, (store) => {
    store.withdrawVersion(id);
    return true;
  });
}
