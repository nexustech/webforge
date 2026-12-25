import { t } from "@webforge/i18n";
import { mediaItem, type SiteDoc } from "@webforge/model";

/**
 * The file name Media shows for image `id`, which a failed build names (`whatToFixSchema`), or "An
 * image" if it has gone: never its id.
 */
export function imageFileName(id: string | undefined, site: SiteDoc): string {
  const item = id === undefined ? undefined : mediaItem(site.media, id);
  return item?.fileName ?? t("media.unnamedImage");
}
