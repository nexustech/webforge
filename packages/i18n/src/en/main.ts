// Main's strings (#1317), made by `pnpm main-strings` from the keys that main's and the shared
// code's files name and those main builds at run time (apps/desktop/src/main/main-strings.ts).
// Don't edit: the English is en/'s, which this copies.

/** The English messages main shows: its menus, dialogs, notifications and errors. */
export const main = {
  "ai.version.before": "Before {app}'s changes",
  "aiApps.add.failed.off": "AI apps can't connect: turn on “Let AI apps connect” first.",
  "aiApps.added.address": "Address",
  "aiApps.added.copyAddress": "Copy this app's address",
  "aiApps.added.how":
    "In the app's settings for MCP servers, add one at this address. It's this app's own: {appName} names the app's changes by it.",
  "aiApps.answer.anotherWaits":
    "Your last change is still waiting for the person's answer in {appName}: ask changeStatus with its changeId, and send this one once they've answered.",
  "aiApps.answer.noAnswer": "{appName} didn't answer in time: try again.",
  "aiApps.answer.noChange":
    "{appName} has no change of yours by that changeId: its outcome was given over half an hour ago, or {appName} was closed.",
  "aiApps.answer.noSite": "No site is open in {appName}.",
  "aiApps.answer.reloaded":
    "{appName} reloaded the site before it answered: ask again once it has.",
  "aiApps.answer.sentAgain":
    "This change is already waiting for the person's answer in {appName}, so it won't be made twice. Ask changeStatus with this changeId in a while.",
  "aiApps.answer.siteClosed":
    "The site closed in {appName} before the person answered, so nothing changed.",
  "aiApps.answer.tooMany":
    "{appName} is still answering earlier requests: wait for their answers, then ask again.",
  "aiApps.answer.waiting":
    "The person hasn't answered {appName}'s question about this change yet. Ask changeStatus with this changeId in a while, rather than sending the change again.",
  "aiApps.bridge.failed": "{appName} couldn't answer. Try again.",
  "aiApps.bridge.notPaired":
    "{appName} doesn't have this Claude Desktop in AI apps: it was removed. In {appName}'s AI apps, add Claude Desktop again, and install its new extension.",
  "aiApps.bridge.notWebforge":
    "{appName} didn't answer as it should, so nothing was sent. Another program may be answering at {appName}'s address: open {appName}, then try again.",
  "aiApps.bridge.unreachable":
    "{appName} isn't answering. Open {appName}, and in AI apps turn on “Let AI apps connect”. If AI apps says its address has changed, add Claude Desktop again there, and install its new extension.",
  "aiApps.client.claude.failed": "{appName} couldn't make the extension. Try again.",
  "aiApps.client.claude.hint":
    "{appName} makes an extension for Claude Desktop to install, which checks it's {appName} it talks to.",
  "aiApps.client.claude.install": "Install in Claude Desktop",
  "aiApps.client.claude.label": "Claude Desktop",
  "aiApps.client.claude.opened": "Claude Desktop is opening the extension. Install it there.",
  "aiApps.client.claude.shown":
    "Nothing opened the extension. If Claude Desktop is installed, open the file shown in its folder with it.",
  "aiApps.client.claude.step1":
    "Choose Install in Claude Desktop. Claude Desktop opens the extension.",
  "aiApps.client.claude.step2": "In Claude Desktop, install the extension.",
  "aiApps.client.claude.steps": "To connect Claude Desktop",
  "aiApps.client.claude.unknown":
    "“{name}” isn't in AI apps any more. Add it again, then install its new extension.",
  "aiApps.client.claudeCode.copyCommand": "Copy the add command",
  "aiApps.client.claudeCode.hint": "{appName} gives you a command that adds it to Claude Code.",
  "aiApps.client.claudeCode.label": "Claude Code",
  "aiApps.client.claudeCode.step1":
    "Add {appName} to Claude Code: run this command in a terminal. It adds {appName} for all your projects.",
  "aiApps.client.claudeCode.step2":
    "Start Claude Code. In Claude Code, /mcp lists webforge once it's connected.",
  "aiApps.client.claudeCode.steps": "To connect Claude Code",
  "aiApps.client.other.hint":
    "An app that connects to an MCP server at an address, such as Cursor.",
  "aiApps.client.other.label": "Another app",
  "aiApps.client.vscode.failed":
    "VS Code didn't open. If it isn't installed, install it, then choose Install in VS Code again.",
  "aiApps.client.vscode.hint": "{appName} opens VS Code to add it, for GitHub Copilot to use.",
  "aiApps.client.vscode.install": "Install in VS Code",
  "aiApps.client.vscode.label": "VS Code (GitHub Copilot)",
  "aiApps.client.vscode.name": "VS Code",
  "aiApps.client.vscode.opened": "VS Code is opening {appName}'s server. Install it there.",
  "aiApps.client.vscode.step1":
    "Choose Install in VS Code. VS Code shows {appName}'s server: install it there.",
  "aiApps.client.vscode.step2": "In VS Code, start the server, for GitHub Copilot to use.",
  "aiApps.client.vscode.steps": "To connect VS Code",
  "aiApps.client.vscode.unknown": "“{name}” isn't in AI apps any more. Add it again.",
  "aiApps.extension.description": "Lets Claude work on the site you have open in {appName}.",
  "aiApps.notPaired":
    "{appName} doesn't have this app in AI apps: it was removed. In {appName}, open AI apps and add it again.",
  "app.menu.developer": "Developer",
  "app.menu.view": "View",
  "app.name": "Webforge",
  "assistant.signIn.donePage": "You're signed in. You can close this tab and go back to {appName}.",
  "assistant.signIn.donePageTitle": "Signed in to OpenRouter",
  "assistant.signIn.keyLabel": "{appName}, {date}",
  "assistant.version.before": "Before the assistant's changes",
  "blog.import.chooseTitle": "Import Posts",
  "blog.import.fileType": "Markdown or CSV",
  "componentImport.chooseTitle": "Add from a File",
  "componentImport.fileType": "Code files",
  "diagnostics.save.fileName": "{appName} diagnostics",
  "diagnostics.save.fileType": "JSON file",
  "diagnostics.save.title": "Save the Diagnostics Report",
  "edit.copy": "Copy",
  "edit.cut": "Cut",
  "edit.paste": "Paste",
  "edit.selectAll": "Select All",
  "export.dialogTitle": "Choose a Folder for Your Site",
  "export.zipDialogTitle": "Save Your Site as a ZIP File",
  "export.zipFileType": "ZIP file",
  "help.report.screenshot.fileName": "{appName} screenshot",
  "help.report.screenshot.fileType": "PNG image",
  "help.report.screenshot.saveTitle": "Save the Screenshot",
  "help.window.title": "{appName} Help",
  "media.unnamedImage": "An image",
  "preview.notFound":
    "This page isn't in the preview. Go back to the home page, or open Preview again from {appName}.",
  "preview.notReady": "The preview isn't ready yet. Reload this page in a moment.",
  "preview.save.imageTitle": "Save Page as Image",
  "preview.save.imageType": "PNG image",
  "preview.save.pdfTitle": "Save Page as PDF",
  "preview.save.pdfType": "PDF file",
  "preview.save.untitled": "Page",
  "preview.stopped.imageTooTall":
    "The preview can't be shown: the image “{image}” is too tall. An image can be up to {max} pixels tall. In {appName}, crop it in Media, or replace it with a shorter one, then reload this page.",
  "preview.stopped.reservedName":
    "The preview can't be shown: Windows keeps the name of the page “{page}”, or its folder's, for itself. In {appName}, rename it in the Pages panel, then reload this page.",
  "preview.stopped.unreadableImage":
    "The preview can't be shown: the image “{image}” is larger than 50 megapixels, or its file is damaged. In {appName}, replace it in Media, then reload this page.",
  "publish.keyFile.chooseTitle": "Choose Your Private Key File",
  "shell.menu.edit": "Edit",
  "shell.menu.file": "File",
  "shell.menu.site": "Site",
  "site.dialog.detail":
    "“{site}” is about to close, and you'll lose them. To keep them, go back and finish in the dialog first.",
  "site.dialog.detailNoSite":
    "If you close now, you'll lose them. To keep them, go back and finish in the dialog first.",
  "site.dialog.publishing.detail":
    "“{site}” is about to close, and you'll lose those changes. Your website may be left unfinished until you publish again.",
  "site.dialog.publishing.question":
    "An open dialog has changes that aren't saved, and your site is still being published. Close anyway?",
  "site.dialog.publishingNetlify.detail":
    "“{site}” is about to close, and you'll lose those changes. Netlify may still put your site live.",
  "site.dialog.publishingNetlify.question":
    "An open dialog has changes that aren't saved, and your site is still being published to Netlify. Close anyway?",
  "site.dialog.question": "An open dialog has changes that aren't saved. Close anyway?",
  "site.fileType": "{appName} site",
  "site.keptCopy.fileName": "{name} (for {appName} {versions})",
  "site.keptCopy.fileNameUndated": "{name} (from before the update)",
  "site.keptCopy.saveDialogTitle": "Save the Copy from Before the Update",
  "site.keptCopy.versions": "{first} to {last}",
  "site.media.chooseImagesTitle": "Add Images",
  "site.media.chooseTitle": "Add Images or Files",
  "site.media.documentType": "Files",
  "site.media.fileType": "Images and files",
  "site.media.imageType": "Images",
  "site.media.pastedImage": "Pasted image",
  "site.media.replaceTitle": "Choose a Replacement",
  "site.newDialogTitle": "New Site",
  "site.notMade": "{appName} couldn't make your site. Try again, or save it in another folder.",
  "site.notMade.saved":
    "{appName} saved your site as “{file}” in {folder}, but couldn't open it. Choose Open a Site… to try again.",
  "site.notMade.savedOnly":
    "{appName} saved your site as “{file}”, but couldn't open it. Choose Open a Site… to try again.",
  "site.openDialogTitle": "Open Site",
  "site.openFailed.backupNeedsUpdate":
    "This site file is damaged. {appName} has a backup of it, but it was saved by a newer version of {appName}. The file hasn't been changed. Update {appName}, then open the site again to restore the backup.",
  "site.openFailed.damaged":
    "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
  "site.openFailed.missing":
    "The site file is no longer there, perhaps moved or deleted. Find it, then choose Open a Site… to open it.",
  "site.openFailed.newer":
    "This site was saved by a newer version of {appName}. Update {appName} to open it.",
  "site.openFailed.noReadableBackup":
    "This site file is damaged, and none of the backups {appName} has of it can be opened. The file hasn't been changed. Choose another file, or a copy of the site you saved.",
  "site.openFailed.notASite": "This file isn't a {appName} site. Choose a file ending in .wforge.",
  "site.openFailed.older":
    "This site was saved by an early version of {appName}, which this one can't open. In {appName} {release}, open it and choose Save a Copy as ZIP…, then choose Open Site from ZIP… here.",
  "site.openFailed.refused":
    "This version of {appName} can't open this site, and found no backup of it that it can open. The site's file hasn't been changed. Update {appName} if you can, or report it from Help › Report a Problem.",
  "site.openFailed.unknown":
    "{appName} couldn't open the site. Try again, or restart {appName} first.",
  "site.publishing.close": "Close Anyway",
  "site.publishing.detail":
    "If you close now, your website may be left unfinished until you publish again.",
  "site.publishing.netlify.detail":
    "Netlify may put it live after “{site}” closes. {appName} checks the next time you open it, and says what happened.",
  "site.publishing.netlify.question":
    "Your site is still being published to Netlify. Close anyway?",
  "site.publishing.question": "Your site is still being published. Close anyway?",
  "site.publishing.wait": "Wait",
  "site.replaceFile.another": "Choose Another Name…",
  "site.replaceFile.detail":
    "{appName} adds “{ending}” to the name you typed. If you replace the file, you can't get it back.",
  "site.replaceFile.question": "There's already a file called “{file}” in this folder",
  "site.replaceFile.replace": "Replace",
  "site.settings.businessKind.AccountingService": "Accountant",
  "site.settings.businessKind.AutoRepair": "Vehicle repair",
  "site.settings.businessKind.Bakery": "Bakery",
  "site.settings.businessKind.BarOrPub": "Bar or pub",
  "site.settings.businessKind.BeautySalon": "Beauty salon",
  "site.settings.businessKind.BookStore": "Bookshop",
  "site.settings.businessKind.CafeOrCoffeeShop": "Café or coffee shop",
  "site.settings.businessKind.ClothingStore": "Clothes shop",
  "site.settings.businessKind.DaySpa": "Day spa",
  "site.settings.businessKind.Electrician": "Electrician",
  "site.settings.businessKind.FinancialService": "Financial services",
  "site.settings.businessKind.Florist": "Florist",
  "site.settings.businessKind.FoodEstablishment": "Food and drink",
  "site.settings.businessKind.GeneralContractor": "Builder",
  "site.settings.businessKind.GiftShop": "Gift shop",
  "site.settings.businessKind.HairSalon": "Hair salon",
  "site.settings.businessKind.HealthAndBeautyBusiness": "Health and beauty",
  "site.settings.businessKind.HomeAndConstructionBusiness": "Home and building trades",
  "site.settings.businessKind.HomeGoodsStore": "Homeware shop",
  "site.settings.businessKind.HousePainter": "Painter and decorator",
  "site.settings.businessKind.LegalService": "Solicitor or legal services",
  "site.settings.businessKind.LocalBusiness": "Local business",
  "site.settings.businessKind.Locksmith": "Locksmith",
  "site.settings.businessKind.NailSalon": "Nail salon",
  "site.settings.businessKind.Organization": "A new app or product",
  "site.settings.businessKind.Plumber": "Plumber",
  "site.settings.businessKind.ProfessionalService": "Professional services",
  "site.settings.businessKind.Restaurant": "Restaurant",
  "site.settings.businessKind.RoofingContractor": "Roofer",
  "site.settings.businessKind.Store": "Shop",
  "site.start.openAnother": "Choose Another File…",
  "site.unsaved.close": "Close Without Saving",
  "site.unsaved.detail":
    "“{site}” is about to close, and what isn't saved will be lost. To see why it isn't saved, keep working and look at Not saved in the title bar.",
  "site.unsaved.dialog.detail":
    "“{site}” is about to close, and you'll lose both. To see why your site isn't saved, go back, finish in the dialog, then look at Not saved in the title bar.",
  "site.unsaved.dialog.question":
    "Your latest changes aren't saved, and an open dialog has changes too. Close anyway?",
  "site.unsaved.dialogPublishing.question":
    "Your latest changes aren't saved, an open dialog has changes too, and your site is still being published. Close anyway?",
  "site.unsaved.dialogPublishingNetlify.question":
    "Your latest changes aren't saved, an open dialog has changes too, and your site is still being published to Netlify. Close anyway?",
  "site.unsaved.keep": "Keep Working",
  "site.unsaved.publishing.detail": "Your website may be left unfinished until you publish again.",
  "site.unsaved.publishing.question":
    "Your latest changes aren't saved, and your site is still being published. Close anyway?",
  "site.unsaved.publishingNetlify.detail": "Netlify may still put your site live.",
  "site.unsaved.publishingNetlify.question":
    "Your latest changes aren't saved, and your site is still being published to Netlify. Close anyway?",
  "site.unsaved.question": "Your latest changes aren't saved. Close anyway?",
  "site.untitledName": "My site",
  "site.zip.fileType": "ZIP file",
  "site.zip.open.tooLarge":
    "This ZIP file is too large for {appName} to open. Open the site's own .wforge file instead, or ask whoever sent the ZIP for it.",
  "site.zip.openDialogTitle": "Open a Site from a ZIP File",
  "site.zip.saveDialogTitle": "Save a Copy of Your Site as a ZIP File",
  "spellcheck.addToDictionary": "Add to Dictionary",
  "spellcheck.noSuggestions": "No Suggestions",
  "storage.recovery.cancel": "Cancel",
  "storage.recovery.chooseBackup": "Choose a Backup…",
  "storage.recovery.chooseTitle": "Choose a Backup",
  "storage.recovery.chosenUnreadable":
    "The backup you chose can't be opened either, so nothing was changed.",
  "storage.recovery.detail":
    "{appName} keeps backups of your site. The latest is from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  "storage.recovery.detailNeedsUpdate":
    "{appName} keeps backups of your site. The newest was saved by a newer version of {appName}: to restore that one, choose Cancel and update {appName} first. This would restore the one from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  "storage.recovery.detailOlder":
    "{appName} keeps backups of your site. The newest can't be opened, so this would restore the one from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  "storage.recovery.detailUnchecked":
    "{appName} keeps backups of your site. The newest couldn't be checked just now: to try it again, choose Cancel and open the site again. This would restore the one from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  "storage.recovery.message": "This site file is damaged and can't be opened.",
  "storage.recovery.notPutBack.detail":
    "The backup couldn't be restored. Your site's own file wasn't deleted: it's in the same folder, named “{file}”. Another program may be using one of the files.",
  "storage.recovery.notPutBack.message": "{appName} couldn't put your site's file back",
  "storage.recovery.notPutBack.showInFolder": "Show in Folder",
  "storage.recovery.refused.detail":
    "The site's file hasn't been changed. Update {appName} if you can, as a newer version may open it. {appName} also has a backup from {when} that it can open. Restoring it keeps the file you have now next to it, so nothing is deleted.",
  "storage.recovery.refused.message": "This version of {appName} can't open this site",
  "storage.recovery.restoreLatest": "Restore Latest Backup",
  "storage.recovery.restoreThis": "Restore This Backup",
  "storage.recovery.title": "Site File Damaged",
  "template.blank.name": "Blank site",
  "template.cafe.name": "Café",
  "template.category.beauty": "Beauty",
  "template.category.creative": "Creative",
  "template.category.food": "Food and drink",
  "template.category.personal": "Personal",
  "template.category.services": "Services",
  "template.category.shop": "Shop",
  "template.category.trades": "Trades",
  "template.consultant.name": "Consultant",
  "template.launch.name": "Launch",
  "template.personal.name": "Personal / CV",
  "template.photographer.name": "Photographer / Portfolio",
  "template.repair.name": "Repair",
  "template.restaurant.name": "Restaurant",
  "template.salon.name": "Salon / Beauty",
  "template.shop.name": "Shop",
  "template.trades.name": "Trades",
  "theme.preset.atelier": "Atelier",
  "theme.preset.atelier.about": "Dark and refined, for salons, spas and beauty studios",
  "theme.preset.bistro": "Bistro",
  "theme.preset.bistro.about": "Warm and earthy, for cafés, restaurants, pubs and bakeries",
  "theme.preset.clarity": "Clarity",
  "theme.preset.clarity.about": "Clean and exact, for consultants, accountants and law firms",
  "theme.preset.dark": "Dark",
  "theme.preset.dark.about": "Plain and dark, a neutral start for any business",
  "theme.preset.darkroom": "Darkroom",
  "theme.preset.darkroom.about": "Quiet and dark, for photographers, filmmakers and portfolios",
  "theme.preset.ember": "Ember",
  "theme.preset.ember.about": "Dark and warm, for evening restaurants, wine bars and supper clubs",
  "theme.preset.gazette": "Gazette",
  "theme.preset.gazette.about":
    "Bold and editorial, for boutiques, jewellers, bookshops and magazines",
  "theme.preset.harbour": "Harbour",
  "theme.preset.harbour.about": "Dark and calm, for bars, coastal cafés, guesthouses and studios",
  "theme.preset.high-contrast-rounded": "High contrast",
  "theme.preset.high-contrast-rounded.about":
    "Strong contrast and large, round buttons, for easy reading",
  "theme.preset.light": "Light",
  "theme.preset.light.about": "Plain and bright, a neutral start for any business",
  "theme.preset.linen": "Linen",
  "theme.preset.linen.about": "Quiet and refined, for florists, weddings, homeware and boutiques",
  "theme.preset.market": "Market",
  "theme.preset.market.about": "Bright and handmade, for shops, market stalls and makers",
  "theme.preset.meridian": "Meridian",
  "theme.preset.meridian.about":
    "Calm and trustworthy, for consultants, coaches and small practices",
  "theme.preset.neon": "Neon",
  "theme.preset.neon.about": "Dark and electric, for repair shops, games cafés and DJs",
  "theme.preset.playground": "Playground",
  "theme.preset.playground.about":
    "Bright and friendly, for nurseries, children's clubs and parties",
  "theme.preset.pop": "Pop",
  "theme.preset.pop.about": "Loud and playful, for ice-cream parlours and games cafés",
  "theme.preset.studio": "Studio",
  "theme.preset.studio.about": "Stark and modern, for CVs, designers and architects",
  "theme.preset.workshop": "Workshop",
  "theme.preset.workshop.about": "Bold and direct, for builders, electricians and other trades",
  "ui.close": "Close",
  "ui.unsaved.keepEditing": "Keep Editing",
} as const;
