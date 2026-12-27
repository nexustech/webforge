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

/**
 * What the words for one of the site's own components that couldn't be drawn (`not-drawn`, C5) are
 * filled in with: its name, and where it is.
 */
export const namedNotDrawn = ({ item = "", page = "", place }: WhatToFix) => ({
  item,
  where: place === undefined ? t("build.where.page", { page }) : t(`build.where.${place}`),
});
