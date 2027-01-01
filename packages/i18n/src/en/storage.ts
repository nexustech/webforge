/** Saving, backups and recovery (stream B). */
export const storage = {
  "storage.saved": "Saved",
  "storage.saving": "Saving…",
  "storage.notSaved": "Not saved",
  "storage.saveFailed": "Not saved. {appName} will try again.",
  "storage.saveFailed.noCopy":
    "Not saved: {appName} couldn't keep a copy of this site as the older version saved it. Freeing some space on the disk may help. {appName} will try again.",
  "storage.saveFailed.notOpen":
    "Your last changes weren't saved: another site was opened in its place. Open this site again to carry on.",
  "storage.saveFailed.noSite":
    "Your last changes weren't saved: this site is no longer open. Open it again to carry on.",
  "storage.saveFailed.readOnly":
    "Your changes aren't being saved: this site's file is read-only. Make a note of what you've changed, as it will be lost. Then close the site, allow changes to its file and open it again.",
  "storage.saveFailed.invalid":
    "One of your latest changes can't be saved, so nothing since it is either. Undo until this says Saved. If it happens again, report it from Help › Report a Problem.",
  "storage.recovery.title": "Site File Damaged",
  "storage.recovery.message": "This site file is damaged and can't be opened.",
  "storage.recovery.detail":
    "{appName} keeps backups of your site. The latest is from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  "storage.recovery.restoreLatest": "Restore Latest Backup",
  "storage.recovery.chooseBackup": "Choose a Backup…",
  "storage.recovery.cancel": "Cancel",
  "storage.recovery.chooseTitle": "Choose a Backup",
  // On the start screen or over an open site, after a crash: the last moments' changes may be lost,
  // so it never says the work was saved (#3213).
  "storage.crash.message":
    "{appName} closed unexpectedly. Check that your latest changes are in your site.",
  "storage.crash.detail":
    "A crash report was saved on this computer. It contains no site content or personal details, and nothing was sent anywhere.",
  "storage.crash.openFolder": "Open Crash Reports Folder",
  "storage.command.openCrashReports": "Open Crash Reports Folder",
} as const;
