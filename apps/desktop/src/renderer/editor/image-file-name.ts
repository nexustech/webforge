import { mediaItem, type SiteDoc } from "@webforge/model";

/**
 * The file name Media shows for image `id`, which a failed build names (`whatToFixSchema`), or the
 * id itself if the image has gone.
 */
export function imageFileName(id: string | undefined, site: SiteDoc): string {
  if (id === undefined) return "";
  return mediaItem(site.media, id)?.fileName ?? id;
}
