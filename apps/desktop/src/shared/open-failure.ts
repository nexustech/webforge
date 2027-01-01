import { t } from "@webforge/i18n/main";
import { OLDER_SITES_RELEASE } from "@webforge/model";
import type { ProjectResult } from "./ipc-contract.js";

/**
 * What the user is told when a site can't be opened or created: `made` is the new site's file, when
 * it was saved but wouldn't open (#3162).
 */
export function openFailureMessage({
  reason,
  made,
}: Omit<Extract<ProjectResult, { status: "failed" }>, "status">): string {
  if (made !== undefined) {
    return made.folder === ""
      ? t("site.notMade.savedOnly", { file: made.fileName })
      : t("site.notMade.saved", { file: made.fileName, folder: made.folder });
  }
  switch (reason) {
    case "not-made":
      return t("site.notMade");
    case "not-a-project":
      return t("site.openFailed.notASite");
    case "corrupt":
    case "unexpected-schema":
      return t("site.openFailed.damaged");
    case "no-readable-backup":
      return t("site.openFailed.noReadableBackup");
    case "backup-needs-update":
      return t("site.openFailed.backupNeedsUpdate");
    case "unreadable":
      return t("site.openFailed.refused");
    case "newer-format":
      return t("site.openFailed.newer");
    case "older-format":
      return t("site.openFailed.older", { release: OLDER_SITES_RELEASE });
    case "not-found":
      return t("site.openFailed.missing");
    case "too-large":
      return t("site.zip.open.tooLarge");
    case "unknown":
      return t("site.openFailed.unknown");
  }
}
