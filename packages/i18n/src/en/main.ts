// Main's strings (#1317), made by `pnpm main-strings` from the keys that main's and the shared
// code's files name and those main builds at run time (apps/desktop/src/main/main-strings.ts).
// Don't edit: the English is en/'s, which this copies.

/** The English messages main shows: its menus, dialogs, notifications and errors. */
export const main = {
  "ai.version.before": "Before {app}'s changes",
  "aiApps.add.failed.off": "Turn on Let AI apps connect first.",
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
  "aiApps.bridge.keyRefused":
    "{appName} didn't take the key. In {appName}'s AI apps, remove Claude Desktop and add it again, then paste the new key into the extension's settings in Claude Desktop.",
  "aiApps.bridge.notWebforge":
    "{appName} didn't answer as it should, so the key wasn't sent. If Claude Desktop was removed from {appName}'s AI apps, add it again there, and install its new extension. If not, another program may be answering at {appName}'s address: open {appName}, then try again.",
  "aiApps.bridge.unreachable":
    "{appName} isn't answering. Open {appName}, and in AI apps turn on Let AI apps connect. If AI apps says its address has changed, add Claude Desktop again there, and install its new extension.",
  "aiApps.client.claude.failed": "{appName} couldn't make the extension. Try again.",
  "aiApps.client.claude.hint":
    "{appName} makes an extension for Claude Desktop to install, which checks it's {appName} it talks to.",
  "aiApps.client.claude.install": "Install in Claude Desktop",
  "aiApps.client.claude.label": "Claude Desktop",
  "aiApps.client.claude.opened":
    "Claude Desktop is opening the extension. Paste the key into Key there.",
  "aiApps.client.claude.shown":
    "Nothing opened the extension. If Claude Desktop is installed, open the file shown in its folder with it.",
  "aiApps.client.claude.step1": "Copy the key.",
  "aiApps.client.claude.step2":
    "Choose Install in Claude Desktop. Claude Desktop opens the extension.",
  "aiApps.client.claude.step3":
    "In Claude Desktop, paste the key into Key, and install the extension.",
  "aiApps.client.claude.steps": "To connect Claude Desktop",
  "aiApps.client.claude.unknown":
    "{name}'s key wasn't used within 5 minutes, so {name} was removed. Add it again, then install its new extension.",
  "aiApps.client.claudeCode.copyCommand": "Copy the add command",
  "aiApps.client.claudeCode.copyKeyCommand": "Copy the key command",
  "aiApps.client.claudeCode.enterKey": "Enter",
  "aiApps.client.claudeCode.hint":
    "{appName} gives you a command that adds it to Claude Code. The key stays out of the command.",
  "aiApps.client.claudeCode.keyWhere":
    "Why the key isn't in the commands: Claude Code reads it from {variable} as it connects, so it isn't in your terminal's history or in Claude Code's settings. {variable} lasts as long as that terminal.",
  "aiApps.client.claudeCode.label": "Claude Code",
  "aiApps.client.claudeCode.returnKey": "Return",
  "aiApps.client.claudeCode.step1":
    "Add {appName} to Claude Code: run this command in a terminal. It adds {appName} for all your projects.",
  "aiApps.client.claudeCode.step1PowerShell":
    "Add {appName} to Claude Code: run this command in PowerShell. It adds {appName} for all your projects.",
  "aiApps.client.claudeCode.step2":
    "In the same terminal, give it the key: run this command, then copy the key, paste it when the terminal waits for it, and press {key}. The key doesn't show as you paste it.",
  "aiApps.client.claudeCode.step2PowerShell":
    "In the same PowerShell window, give it the key: run this command, then copy the key, paste it when PowerShell waits for it, and press {key}. The key doesn't show as you paste it.",
  "aiApps.client.claudeCode.step3":
    "Start Claude Code in that terminal before the key runs out. In Claude Code, /mcp lists webforge once it's connected.",
  "aiApps.client.claudeCode.step3PowerShell":
    "Start Claude Code in that PowerShell window before the key runs out. In Claude Code, /mcp lists webforge once it's connected.",
  "aiApps.client.claudeCode.steps": "To connect Claude Code",
  "aiApps.client.other.hint":
    "An app that connects to an MCP server at an address, such as Cursor.",
  "aiApps.client.other.label": "Another app",
  "aiApps.client.vscode.failed":
    "VS Code didn't open. If it isn't installed, install it, then choose Install in VS Code again.",
  "aiApps.client.vscode.hint":
    "{appName} opens VS Code to add it, for GitHub Copilot to use. VS Code asks for the key and keeps it safe.",
  "aiApps.client.vscode.install": "Install in VS Code",
  "aiApps.client.vscode.label": "VS Code (GitHub Copilot)",
  "aiApps.client.vscode.name": "VS Code",
  "aiApps.client.vscode.opened":
    "VS Code is opening {appName}'s server. Install it there, and paste the key when VS Code asks for it.",
  "aiApps.client.vscode.prompt": "The key {appName} showed when you added VS Code in AI apps",
  "aiApps.client.vscode.step1": "Copy the key.",
  "aiApps.client.vscode.step2":
    "Choose Install in VS Code. VS Code shows {appName}'s server: install it there.",
  "aiApps.client.vscode.step3":
    "When VS Code starts the server and asks for {appName}'s key, paste the key. VS Code keeps it safe.",
  "aiApps.client.vscode.steps": "To connect VS Code",
  "aiApps.client.vscode.unknown":
    "{name}'s key wasn't used within 5 minutes, so {name} was removed. Add it again.",
  "aiApps.extension.description": "Lets Claude work on the site you have open in {appName}.",
  "aiApps.extension.key": "Key",
  "aiApps.extension.keyHint": "The key {appName} showed when you added Claude Desktop in AI apps.",
  "aiApps.key.address": "Address",
  "aiApps.key.copyAddress": "Copy the address",
  "aiApps.key.how":
    "In the app's settings for MCP servers, add one at this address, with the header Authorization: Bearer followed by the key.",
  "app.menu.developer": "Developer",
  "app.menu.view": "View",
  "app.name": "Webforge",
  "assistant.signIn.donePage": "You're signed in. You can close this tab and go back to {appName}.",
  "assistant.signIn.donePageTitle": "Signed in to OpenRouter",
  "assistant.signIn.keyLabel": "{appName}, {date}",
  "assistant.version.before": "Before the assistant's changes",
  "blog.import.chooseTitle": "Import Posts",
  "blog.import.fileType": "Markdown or CSV",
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
  "preview.notFound":
    "This page isn't in the preview. Go back to the home page, or open Preview again from {appName}.",
  "preview.notReady": "The preview isn't ready yet. Reload this page in a moment.",
  "preview.save.imageTitle": "Save Page as Image",
  "preview.save.imageType": "PNG image",
  "preview.save.pdfTitle": "Save Page as PDF",
  "preview.save.pdfType": "PDF document",
  "preview.save.untitled": "Page",
  "publish.keyFile.chooseTitle": "Choose Your Private Key File",
  "shell.menu.edit": "Edit",
  "shell.menu.file": "File",
  "shell.menu.site": "Site",
  "site.fileType": "{appName} site",
  "site.keptCopy.fileName": "{name} (for {appName} {versions})",
  "site.keptCopy.fileNameUndated": "{name} (from before the update)",
  "site.keptCopy.saveDialogTitle": "Save the Copy from Before the Update",
  "site.keptCopy.versions": "{first} to {last}",
  "site.media.chooseTitle": "Add Images or Files",
  "site.media.fileType": "Images and documents",
  "site.media.pastedImage": "Pasted image",
  "site.newDialogTitle": "New Site",
  "site.openDialogTitle": "Open Site",
  "site.openFailed.damaged":
    "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
  "site.openFailed.missing":
    "The site file is no longer there, perhaps moved or deleted. Find it, then choose Open a Site… to open it.",
  "site.openFailed.newer":
    "This site was saved by a newer version of {appName}. Update {appName} to open it.",
  "site.openFailed.notASite": "This file isn't a {appName} site. Choose a file ending in .wforge.",
  "site.openFailed.unknown":
    "{appName} couldn't open the site. Try again, or restart {appName} first.",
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
  "site.settings.businessKind.Plumber": "Plumber",
  "site.settings.businessKind.ProfessionalService": "Professional services",
  "site.settings.businessKind.Restaurant": "Restaurant",
  "site.settings.businessKind.RoofingContractor": "Roofer",
  "site.settings.businessKind.Store": "Shop",
  "site.untitledName": "My site",
  "site.zip.fileType": "ZIP file",
  "site.zip.open.tooLarge":
    "This ZIP file is too large for {appName} to open. Open the site's own .wforge file instead, or ask whoever sent the ZIP for it.",
  "site.zip.openDialogTitle": "Open a Site from a ZIP File",
  "site.zip.saveDialogTitle": "Save a Copy of Your Site as a ZIP File",
  "spellcheck.addToDictionary": "Add to Dictionary",
  "spellcheck.noSuggestions": "No Suggestions",
  "storage.crash.detail":
    "A crash report was saved on this computer. It contains no site content or personal details, and nothing was sent anywhere.",
  "storage.crash.message": "{appName} closed unexpectedly. Your work was saved.",
  "storage.crash.ok": "OK",
  "storage.crash.openFolder": "Open Crash Reports Folder",
  "storage.crash.title": "{appName} Closed Unexpectedly",
  "storage.recovery.cancel": "Cancel",
  "storage.recovery.chooseBackup": "Choose a Backup…",
  "storage.recovery.chooseTitle": "Choose a Backup",
  "storage.recovery.detail":
    "{appName} keeps backups of your site. The latest is from {when}. Restoring it keeps the damaged file next to it, so nothing is deleted.",
  "storage.recovery.message": "This site file is damaged and can't be opened.",
  "storage.recovery.noBackups":
    "This site file is damaged and can't be opened, and there is no backup of it yet.",
  "storage.recovery.restoreLatest": "Restore Latest Backup",
  "storage.recovery.title": "Site File Damaged",
  "template.blank.name": "Blank site",
  "template.cafe.name": "Café / Restaurant",
  "template.category.beauty": "Beauty",
  "template.category.creative": "Creative",
  "template.category.food": "Food and drink",
  "template.category.personal": "Personal",
  "template.category.services": "Services",
  "template.category.shop": "Shop",
  "template.category.trades": "Trades",
  "template.consultant.name": "Consultant",
  "template.personal.name": "Personal / CV",
  "template.photographer.name": "Photographer / Portfolio",
  "template.salon.name": "Salon / Beauty",
  "template.shop.name": "Shop",
  "template.trades.name": "Trades",
} as const;
