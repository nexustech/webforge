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
  // The newest backup can't be opened either, so an older one is offered (#3164).
  "storage.recovery.detailOlder":
    "{appName} keeps backups of your site. The newest can't be opened, so this would restore the one from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  // The newest was saved by a newer version, so an update would open it (#3164).
  "storage.recovery.detailNeedsUpdate":
    "{appName} keeps backups of your site. The newest was saved by a newer version of {appName}: to restore that one, choose Cancel and update {appName} first. This would restore the one from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  // The newest couldn't be read just now, as another program had it, say: it may well open (#3164).
  "storage.recovery.detailUnchecked":
    "{appName} keeps backups of your site. The newest couldn't be checked just now: to try it again, choose Cancel and open the site again. This would restore the one from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  // A site whose file is whole but this version can't read: never "damaged", as the fault may be
  // {appName}'s own (#3164).
  "storage.recovery.refused.message": "This version of {appName} can't open this site",
  "storage.recovery.refused.detail":
    "The site's file hasn't been changed. Update {appName} if you can, as a newer version may open it. {appName} also has a backup from {when} that it can open. Restoring it keeps the file you have now next to it, so nothing is deleted.",
  // Comes first when the box returns after a choice that didn't work.
  "storage.recovery.chosenUnreadable":
    "The backup you chose can't be opened either, so nothing was changed.",
  "storage.recovery.notPutBack.message": "{appName} couldn't put your site's file back",
  // {file} is the name the site's own file has now.
  "storage.recovery.notPutBack.detail":
    "The backup couldn't be restored. Your site's own file wasn't deleted: it's in the same folder, named “{file}”. Another program may be using one of the files.",
  "storage.recovery.notPutBack.showInFolder": "Show in Folder",
  "storage.recovery.restoreThis": "Restore This Backup",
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
