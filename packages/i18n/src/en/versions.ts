/** Version History (F-SITE-4, 4.6; `apps/desktop/src/renderer/versions/`). */
export const versions = {
  "versionHistory.panelTitle": "Version History",
  // Its tab's tooltip, under the name: the left column's tabs show only their icons.
  "versionHistory.panelDescription":
    "Saved copies of your whole site. Save one before a big change, or go back to an earlier one.",
  "versionHistory.save": "Save Version…",
  "versionHistory.loading": "Finding this site's versions…",
  "versionHistory.loadFailed":
    "{appName} couldn't list this site's versions. Close Version History, then open it again.",
  "versionHistory.empty":
    "No versions yet. Save one before a big change, and {appName} saves one each day you edit.",
  "versionHistory.space": "Versions use {size}",
  "versionHistory.list": "Versions",
  // Clean up (P3).
  "versionHistory.cleanUp": "Clean Up",
  // Why the panel's buttons are off for a moment (#2187).
  "versionHistory.busy": "Working on a version: wait for it to finish.",
  "versionHistory.cleanUpHelp":
    "Removes what nothing in the site, its versions or Undo needs, and gives the space back to your disk.",
  "versionHistory.cleaningUp": "Cleaning up the site's file… Changes are saved once it's done.",
  "versionHistory.cleanedUp": "Cleaned up: {size} given back to your disk.",
  "versionHistory.nothingToCleanUp": "Cleaned up: there was nothing more to give back.",
  // Suggested when the site's file holds space Clean Up would give back (#2247).
  "versionHistory.cleanUpSuggested":
    "{size} of this site's file isn't used any more. Clean Up gives it back to your disk.",
  "versionHistory.cleanUpSuggestedDismiss": "Don't suggest this again for now",
  "versionHistory.cleanUpFailed":
    "{appName} couldn't clean up the site's file. Try again, or free some space on the disk first.",
  "versionHistory.actions": "More for “{name}”",
  // What a version Webforge saved is called, by why it was saved.
  "versionHistory.reason.manual": "Untitled version",
  "versionHistory.reason.daily": "Start of the day",
  "versionHistory.reason.beforeRestore": "Before a restore",
  "versionHistory.reason.beforeSiteWide": "Before a change to every page",
  "versionHistory.reason.onPublish": "Published",
  // The same, until Netlify has said whether it went live (#3178).
  "versionHistory.reason.sent": "Sent, may not be live",
  "versionHistory.automatic": "Saved by {appName}",
  // Where and when a version was last published (4.6b): its destination's name, unless removed.
  "versionHistory.publishedTo": "Published to “{destination}”, {date}",
  "versionHistory.publishedOn": "Published {date}",
  "versionHistory.beforeAction": "Before: {action}",
  "versionHistory.beforeThemeChanges": "Before theme changes",
  // While a change waits for that version to be saved (#1949): beside its control, after a second;
  // and why Add to Your Colours is off meanwhile, a wait with nothing to do (UR-11).
  "versionHistory.savingFirst": "Saving a version first…",
  "versionHistory.savingFirst.reason": "Saving a version first.",
  // Save version (Ctrl/Cmd+Alt+S).
  "versionHistory.saveDialog.title": "Save Version",
  "versionHistory.saveDialog.description":
    "A copy of the whole site as it is now, which you can go back to at any time.",
  "versionHistory.saveDialog.name": "Version name",
  "versionHistory.saveDialog.confirm": "Save Version",
  "versionHistory.saved": "Saved version “{name}”.",
  // What to do with it next (#1740), and the notice's button.
  "versionHistory.savedNext": "You can look at it or restore it from Version History.",
  "versionHistory.savedOpen": "Open Version History",
  "versionHistory.saveFailed":
    "{appName} couldn't save the version. Try again, or free some space on the disk first.",
  // The latest changes aren't in the file, or the editor didn't say in time (#3018).
  "versionHistory.notSaved.save":
    "Your latest changes aren't saved, so a version would miss them. Look at Not saved in the title bar to see why, then save the version again.",
  "versionHistory.notSaved.restore":
    "Your latest changes aren't saved, so nothing was restored. Look at Not saved in the title bar to see why, then restore the version again.",
  "versionHistory.notSaved.cleanUp":
    "Your latest changes aren't saved, so nothing was cleaned up. Look at Not saved in the title bar to see why, then clean up again.",
  "versionHistory.noAnswer.save":
    "The editor took too long to say whether everything is saved, so no version was saved. Try again.",
  "versionHistory.noAnswer.restore":
    "The editor took too long to say whether everything is saved, so nothing was restored. Try again.",
  "versionHistory.noAnswer.cleanUp":
    "The editor took too long to say whether everything is saved, so nothing was cleaned up. Try again.",
  "versionHistory.readOnly":
    "This site was made with a newer {appName}, so versions can't be saved in it here: update {appName} to save one.",
  // Restore.
  "versionHistory.restore": "Restore…",
  // Restore with Ask before changes… off (#2543): it acts at once, so no "…" (T8).
  "versionHistory.restoreAtOnce": "Restore",
  "versionHistory.restore.title": "Restore “{name}”?",
  "versionHistory.restore.description":
    "Every page goes back to how it was on {date}. {appName} saves a version of the site as it is now first, and you can undo the restore.",
  "versionHistory.restore.confirm": "Restore Version",
  // Once restoring takes over a second (#1745).
  "versionHistory.restoring": "Restoring “{name}”…",
  "versionHistory.restored": "Restored “{name}”. Undo puts the site back as it was.",
  "versionHistory.history.restored": "Restored version “{name}”",
  "versionHistory.unreadable.gone": "That version is no longer in this site. Choose another one.",
  "versionHistory.unreadable.newer":
    "That version was saved by a newer {appName}, so this one can't open it. Update {appName}, then try again.",
  // A version saved by a prerelease before the site format's floor (5.53).
  "versionHistory.unreadable.older":
    "That version was saved by an earlier {appName}, so this one can't show, restore or publish it. Choose another one.",
  "versionHistory.unreadable.invalid": "That version can't be read. Choose another one.",
  "versionHistory.restore.notSaved":
    "{appName} couldn't save a version of the site as it is now, so nothing was restored. Free some space on the disk, then try again.",
  // Republish: the site's destinations, to publish the version to one (4.6b).
  "versionHistory.republish": "Republish…",
  // Open as new site.
  "versionHistory.openAsNewSite": "Open as New Site…",
  // Preview: the version's site in the browser, as it was.
  "versionHistory.preview": "Preview",
  "versionHistory.previewFailed": "{appName} couldn't preview the version. Try again.",
  // What in the version stops its preview (#2882): a version can't be changed, so it's restored
  // first. Republishing one says the same, then to publish (publish.republish.failed).
  "versionHistory.previewFailed.image-too-tall":
    "This version can't be previewed: the image “{image}” is too tall. An image can be up to {max} pixels tall. Restore the version, then crop the image in Media, or replace it with a shorter one.",
  "versionHistory.previewFailed.unreadable-image":
    "This version can't be previewed: the image “{image}” is larger than 50 megapixels, or its file is damaged. Restore the version, then replace the image in Media.",
  "versionHistory.previewFailed.reserved-name":
    "This version can't be previewed: Windows keeps the name of the page “{page}”, or its folder's, for itself. Restore the version, then rename the page in the Pages panel.",
  "versionHistory.newSiteName": "{site} ({version})",
  "versionHistory.openFailed.gone":
    "That version is no longer in this site, so it can't be opened. Choose another one.",
  // Delete.
  "versionHistory.delete": "Delete…",
  "versionHistory.delete.title": "Delete “{name}”?",
  "versionHistory.delete.description":
    "The version saved on {date} is deleted. This can't be undone; the site itself doesn't change.",
  "versionHistory.delete.confirm": "Delete Version",
  "versionHistory.deleted": "Deleted version “{name}”.",
  "versionHistory.deleteFailed": "{appName} couldn't delete the version. Try again.",
  // Rename (#1484): the person's own name; an empty one puts back the name it was saved with.
  "versionHistory.rename": "Rename…",
  "versionHistory.rename.title": "Rename Version",
  "versionHistory.rename.name": "Version name",
  "versionHistory.rename.confirm": "Rename",
  "versionHistory.rename.emptyHint": "Leave it empty to call it “{name}” again.",
  "versionHistory.rename.empty": "It will be called “{name}” again.",
  // Keep (#1494): a version {appName} saved, never deleted with the oldest.
  "versionHistory.keep": "Keep This Version",
  "versionHistory.stopKeeping": "Stop Keeping",
  "versionHistory.kept": "Kept",
  "versionHistory.readOnly.change":
    "This site is read-only, so its versions can't be changed: update {appName}, then open the site again.",
  "versionHistory.updateFailed": "{appName} couldn't change the version. Try again.",
  "versionHistory.cancel": "Cancel",
  // App settings.
  "settings.versions": "Version History",
  "settings.versions.kept": "Versions kept",
  "settings.versions.keptHelp":
    "How many of the versions {appName} saves itself to keep for each site, from {min} to {max}. Versions you save, and those you keep, are always kept.",
} as const;
