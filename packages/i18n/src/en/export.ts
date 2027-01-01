/** Exporting the site to a folder or a ZIP file. */
export const exportSite = {
  "export.dialogTitle": "Choose a Folder for Your Site",
  "export.zipDialogTitle": "Save Your Site as a ZIP File",
  "export.zipFileType": "ZIP file",
  // Why Export Site… is disabled while one runs (#1010).
  "export.running": "An export is already running: wait for it to finish.",
  // The export dialog (3.3).
  "export.dialog.title": "Export Site",
  "export.dialog.description":
    "Save your site as files you can open on this computer or upload to any web host.",
  // As the dialog opens, when the choices kept with the site can't be read.
  "export.choicesUnread":
    "{appName} couldn't read the choices from your last export, so these are the usual ones. They're for this export only.",
  "export.dialog.confirm": "Export…",
  "export.dialog.format": "Save as",
  "export.dialog.format.folder": "A folder",
  "export.dialog.format.zip": "A ZIP file",
  "export.dialog.format.help": "A ZIP file is a single file: easy to email, or to upload.",
  "export.dialog.minify": "Make the files smaller",
  "export.dialog.minify.help":
    "Leaves out spacing and comments. The files load a little faster but are harder to read.",
  "export.dialog.developerFiles": "Include developer files",
  "export.dialog.developerFiles.help":
    "Adds the stylesheet's source, the theme and a README in a developer folder, for a web developer.",
  // Before the export, while the site has no web address (X3).
  "export.webAddress.title": "Add Your Site's Web Address?",
  "export.webAddress.body":
    "It's used for search engines (sitemap) and link previews on social media.",
  "export.webAddress.add": "Add Address",
  "export.webAddress.skip": "Export Without It",
  "export.webAddress.dontAsk": "Don't ask again for this site",
  "export.working": "Exporting…",
  // A build's stages, under an export's, a publish's and a saved page's own title.
  "build.progress.components": "Drawing items made for your site ({done} of {total})",
  "build.progress.images": "Preparing image {done} of {total}",
  "build.progress.pages": "Getting page {done} of {total} ready",
  "build.progress.styles": "Getting the styles ready",
  "build.progress.fonts": "Adding the fonts",
  // Cancel failed, in the notice of an export, a publish, a page being saved or files being added.
  "build.cancelFailed": "{appName} couldn't cancel that, so it's still going. Try Cancel again.",
  "export.progress.writing": "Saving the files",
  "export.cancel": "Cancel",
  "export.cancelling": "Cancelling…",
  // The export report (07).
  "export.report.title": "Site Exported",
  "export.report.folder": "Saved in the folder “{name}”.",
  "export.report.zip": "Saved as “{name}”.",
  "export.report.summary": "Pages: {pages} · Files: {files} · Size: {size}",
  "export.report.allGood": "Every link and image is in place.",
  "export.report.issues": "Worth a look",
  "export.report.brokenLink": "On “{page}”, a link goes to a page or file that isn't there.",
  "export.report.missingImage": "On “{page}”, an image deleted from Media was left out.",
  // One in the Header or Footer (`{region}`), said once however many pages show it (#2791).
  "export.report.missingImageIn": "In the {region}, an image deleted from Media was left out.",
  "export.report.formUnset":
    "On “{page}”, a form has nowhere to send its messages. Choose a form service in Site Settings, or give the email sign-up its form address.",
  "export.report.missingIcon":
    "The site icon was deleted from Media, so pages have no icon in the browser tab. Choose another in Site Settings.",
  "export.report.missingLogo":
    "The logo was deleted from Media, so the Header shows the site's name. Choose another in Site Settings.",
  "export.report.missingLogoOnDark":
    "The logo for dark backgrounds was deleted from Media, so the Header shows your logo there. Choose another in Site Settings.",
  "export.report.smallIcon":
    "The site icon is smaller than 16 pixels, so pages have no icon in the browser tab. Choose a larger image in Site Settings.",
  "export.report.customScript":
    "Your site's script, custom.js, has a mistake on line {line}, so browsers will stop there. It was saved as you wrote it.",
  "export.report.missingKeptFile":
    "The copy of “{file}” kept with your site is missing from its file, so your site loads it from the other website again. Download and bundle it again from Site Check.",
  // A section or element of a component the site's list lacks, as from a newer version (#2158).
  "export.report.itemLeftOut":
    "On “{page}”, an item this version of {appName} can’t show was left out.",
  "export.report.itemLeftOutIn":
    "In the {region}, an item this version of {appName} can’t show was left out.",
  // One of the site's own components, by its name, with why (C5, #2163): the canvas's notice in its
  // place says the same (`canvas.own`).
  "export.report.itemUntrusted":
    "On “{page}”, “{name}” was left out: you haven’t chosen to keep its code.",
  "export.report.itemUntrustedIn":
    "In the {region}, “{name}” was left out: you haven’t chosen to keep its code.",
  "export.report.itemNothingShown":
    "On “{page}”, “{name}” was left out: it shows nothing with what’s in its fields.",
  "export.report.itemNothingShownIn":
    "In the {region}, “{name}” was left out: it shows nothing with what’s in its fields.",
  "export.report.itemFaulty": "On “{page}”, “{name}” was left out: its code has a mistake.",
  "export.report.itemFaultyIn": "In the {region}, “{name}” was left out: its code has a mistake.",
  "export.report.itemLooseListItem":
    "On “{page}”, “{name}” was left out: its code has a list item that isn’t in a list.",
  "export.report.itemLooseListItemIn":
    "In the {region}, “{name}” was left out: its code has a list item that isn’t in a list.",
  "export.report.itemLooseTablePart":
    "On “{page}”, “{name}” was left out: its code has a table row or cell that isn’t in a table.",
  "export.report.itemLooseTablePartIn":
    "In the {region}, “{name}” was left out: its code has a table row or cell that isn’t in a table.",
  "export.report.itemLooseInTable":
    "On “{page}”, “{name}” was left out: its code has something in a table that isn’t in a cell.",
  "export.report.itemLooseInTableIn":
    "In the {region}, “{name}” was left out: its code has something in a table that isn’t in a cell.",
  "export.report.itemTooManyClasses":
    "On “{page}”, “{name}” was left out: its code has more than 400 different classes.",
  "export.report.itemTooManyClassesIn":
    "In the {region}, “{name}” was left out: its code has more than 400 different classes.",
  "export.report.itemUnknownBehaviour":
    "On “{page}”, “{name}” was left out: its code asks for something {appName} doesn’t offer.",
  "export.report.itemUnknownBehaviourIn":
    "In the {region}, “{name}” was left out: its code asks for something {appName} doesn’t offer.",
  "export.report.itemMisplacedPart":
    "On “{page}”, “{name}” was left out: its code puts a carousel or tabs together in a way that can’t work.",
  "export.report.itemMisplacedPartIn":
    "In the {region}, “{name}” was left out: its code puts a carousel or tabs together in a way that can’t work.",
  "export.report.itemNewer":
    "On “{page}”, “{name}” was left out: it needs a newer version of {appName}.",
  "export.report.itemNewerIn":
    "In the {region}, “{name}” was left out: it needs a newer version of {appName}.",
  "export.report.notMinified":
    "“{page}” wasn't made smaller: its Custom Code isn't valid HTML. It was saved as it is.",
  "export.report.more.one": "And {count} more.",
  "export.report.more.other": "And {count} more.",
  "export.report.noWebAddress":
    "Your site has no web address, so search engines get no sitemap and link previews may show no image. You can add it in Site Settings.",
  // What a phone downloads for each page, heaviest first (#2286).
  "export.report.pageSizes": "What a phone downloads for each page",
  "export.report.pageSize": "“{page}”: {size}",
  "export.report.openFolder": "Open in Browser",
  "export.report.showZip": "Show ZIP File",
  "export.report.showFolder": "Show the Folder",
  "export.report.done": "Done",
  "export.report.missing":
    "The exported site isn't there any more: it was moved or deleted. Export it again to open it.",
  // Preview from disk or Show the Folder couldn't ask the system to open it (#1971).
  "export.report.openFailed":
    "The exported site couldn't be opened. Open the folder you exported it to, and open it from there.",
  "export.failed.folderNotEmpty":
    "That folder already contains other files. Choose an empty folder or a previous export.",
  "export.failed.buildFailed":
    "Something went wrong preparing your site, so nothing was changed on disk. Try again, and if it happens again, report it from Help › Report a Problem.",
  // One of the site's own components couldn't be drawn just then, twice over (C5, #2163), as a
  // publish and a page being saved say it too; `{where}` is where it is (build.where).
  "export.failed.not-drawn":
    "{appName} couldn't draw “{item}” {where} just now, so nothing was changed on disk. Try again in a minute, or set it to Don't publish and export without it.",
  "build.where.page": "on the page “{page}”",
  "build.where.header": "in the Header",
  "build.where.footer": "in the Footer",
  "export.failed.writeFailed":
    "Your site couldn't be saved there. Choose another folder, or free some space on the disk, then try again.",
  "export.failed.tooLarge": "Your site is too large for a ZIP file. Export it to a folder instead.",
  // A Media image the export doesn't decode (S12): over 50 megapixels, or not what it says it is.
  "export.failed.unreadable-image":
    "The image “{image}” can't be exported: it's larger than 50 megapixels, or its file is damaged. Replace it in Media and export again.",
  // A Media image taller than an exported one can be, at the size it's exported (#2851).
  "export.failed.image-too-tall":
    "The image “{image}” can't be exported: it's too tall. An image can be up to {max} pixels tall. Crop it in Media, or replace it with a shorter one, and export again.",
  "export.failed.reserved-name":
    "The page “{page}” can't be exported: Windows keeps its name, or its folder's, for itself. Rename it in the Pages panel and export again.",
} as const;
