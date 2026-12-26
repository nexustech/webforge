import { formatNumber, t } from "@webforge/i18n";
import { MAX_EXPORTED_IMAGE_HEIGHT, mediaItem, type SiteDoc } from "@webforge/model";
import type { WhatToFix } from "../../shared/what-to-fix.js";

/**
 * The file name Media shows for image `id`, which a failed build names (`whatToFixSchema`), or "An
 * image" if it has gone: never its id.
 */
export function imageFileName(id: string | undefined, site: SiteDoc): string {
  const item = id === undefined ? undefined : mediaItem(site.media, id);
  return item?.fileName ?? t("media.unnamedImage");
}

/**
 * What the words for a build that failed for something to fix (`NAMED_BUILD_FAILURES`) are filled
 * in with: the page or the image it names, as `site` calls them, and how tall an image can be. Each
 * place that builds a site has its own words for each failure, by its code.
 */
export const namedInFailure = ({ page = "", image }: WhatToFix, site: SiteDoc) => ({
  page,
  image: imageFileName(image, site),
  max: formatNumber(MAX_EXPORTED_IMAGE_HEIGHT),
});
