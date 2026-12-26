import { formatNumber, t } from "@webforge/i18n/main";
import { MAX_EXPORTED_IMAGE_HEIGHT } from "@webforge/model";
import type { SiteContent } from "../../shared/ipc/site.js";
import type { NamedBuildFailure } from "../../shared/what-to-fix.js";

/**
 * What the preview's page in the browser says when `problem` stopped the site being built (#2859),
 * its image named as Media shows it in `media`: site content, so never logged.
 */
export function problemMessage(problem: NamedBuildFailure, media: SiteContent["media"]): string {
  // Never its id (#2859), though a build only names an image it was given.
  const image =
    media.find((item) => item.id === problem.image)?.fileName ?? t("media.unnamedImage");
  switch (problem.code) {
    case "reserved-name":
      return t("preview.stopped.reservedName", { page: problem.page ?? "" });
    case "unreadable-image":
      return t("preview.stopped.unreadableImage", { image });
    case "image-too-tall":
      return t("preview.stopped.imageTooTall", {
        image,
        max: formatNumber(MAX_EXPORTED_IMAGE_HEIGHT),
      });
    case "print-colours":
      return t("preview.stopped.printColours", { image });
  }
}
