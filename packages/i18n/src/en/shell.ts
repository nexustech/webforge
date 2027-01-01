/** The window shell: title bar, menus and commands (stream A). */
export const shell = {
  "editor.undo": "Undo",
  "editor.redo": "Redo",
  // A notice's Undo clicked late, once other changes have been made (#2873).
  "editor.undo.notNewest":
    "Other changes have been made since, so this wasn't undone. To go back, click a step in Undo History.",
  // Why a command is disabled (#1010): under it in menus and the command box, in its tooltip.
  "editor.undo.none": "Nothing to undo.",
  "editor.redo.none": "Nothing to redo.",
  // Their title-bar buttons' tooltips, naming the step (#1011): "Undo Edited Heading text".
  "editor.undo.step": "Undo {step}",
  "editor.redo.step": "Redo {step}",
  // Content mode's lock (M3) on a command that changes the layout.
  "shell.disabled.layoutLocked":
    "The layout is locked in Content mode: switch to Design mode to change it.",
  // A control that acts on the selected element, with nothing selected.
  "shell.disabled.noSelection": "Nothing selected: select an element first.",
  // A command that acts on one element, with several selected (1.31, #2187).
  "shell.disabled.several": "More than one selected: select just one first.",
  // A command on the selected element, which isn't on the shown page any more (#2187).
  "shell.disabled.notOnPage": "Not on this page: select an element on the page first.",
  // A site's command with no site open (#2187).
  "shell.disabled.noSite": "No site open: open or start a site first.",
  // Show or hide a side's panels, with none on that side (#2187).
  "shell.disabled.noPanels": "No panels on this side.",
  "ui.close": "Close",
  // The last of a list's items left out, counted (#1754): formatList(names, { more: n }) ends the
  // list with it, "“Home”, “About” and 3 more".
  "list.more.one": "{count} more",
  "list.more.other": "{count} more",
  // A label with words beside it in brackets, as a language writes them (#1754): "New post (Blog)",
  // "Close (Esc)", "Home (Home page)" read out.
  "ui.withAside": "{label} ({aside})",
  // Words that say what follows them, as a language marks them (#1754): "You:" before a message
  // read out, "Must fix:" before a rule.
  "ui.labelBefore": "{label}:",
  // Words a screen reader says after a name, set aside as a language sets them (#1754): "Home
  // (home page)".
  "ui.aside": "({aside})",
  // A list's remove button, by its row's own name, so each is told apart (#1736, UI rules §8.3).
  "ui.removeNamed": "Remove “{name}”",
  // A secret field's button (#1735), by what the field holds: a toggle, pressed while it's shown,
  // so one name says it either way (#1794).
  "ui.password.show": "Show password",
  "ui.token.show": "Show token",
  "ui.key.show": "Show key",
  "ui.passphrase.show": "Show passphrase",
  // A file's size (#1732): a kilobyte is 1,000 bytes, written "KB" as Media always has.
  "ui.fileSize.kb": "{size} KB",
  "ui.fileSize.mb": "{size} MB",
  "ui.fileSize.gb": "{size} GB",
  // What a dialog with changes asks when Esc or its X would close it (#1439, MVP §7 item 66).
  "ui.unsaved.title": "Discard your changes?",
  "ui.unsaved.description": "What you changed here hasn't been saved.",
  "ui.unsaved.keepEditing": "Keep Editing",
  "ui.unsaved.discard": "Discard",
  // A form dialog's button that closes it without saving (2.21).
  "ui.form.cancel": "Cancel",
  // A form drawn as a step inside another dialog goes back to the step before it (#1456).
  "ui.form.back": "Back",
  "ui.form.fixErrors": "Some values can't be saved yet. Fix the ones marked, then save again.",
  // A form's fields most people can leave as they are, folded under a button (#1172).
  "ui.form.moreOptions": "More Options",
  // The label of a field that may be left empty (UR-4, #1757), with its name. The only string
  // that says "(optional)": a field is marked by the form, never in its own label.
  "ui.form.optional": "{label} (optional)",
  // What a form says is wrong with a value, unless its schema says it its own way (2.21).
  "form.error.empty": "Fill in this field.",
  // Why a dialog's Save is off while a name is missing or taken (#1756): a Name dialog's, a
  // device's, a new or renamed theme's.
  "form.held.noName": "No name yet: type one first.",
  "form.held.nameTaken": "That name is taken: choose another.",
  "form.held.tooLong.one": "“{label}” is too long: shorten it to {count} character or fewer.",
  "form.held.tooLong.other": "“{label}” is too long: shorten it to {count} characters or fewer.",
  // The same, naming the field, where the form knows its label (#1737): as it's shown, in quotes.
  "form.error.emptyNamed": "Fill in “{label}”.",
  "form.error.tooShort.one": "Use at least {count} character.",
  "form.error.tooShort.other": "Use at least {count} characters.",
  "form.error.tooLong.one": "Use at most {count} character.",
  "form.error.tooLong.other": "Use at most {count} characters.",
  // Under a long text once it nears its limit (AS-1, 5.54): "1,650 of 2,000 characters", counted
  // by its limit; {length} is how much is typed.
  "form.count.one": "{length} of {count} character",
  "form.count.other": "{length} of {count} characters",
  // Read out as a long text nears its limit (AS-1, 5.54): at 80% and 95%, then once it's over.
  "form.countUsed": "{percent}% of the {max} characters used.",
  "form.countOver": "More than {max} characters: shorten it to save.",
  "form.error.atLeast": "Use {min} or more.",
  "form.error.atMost": "Use {max} or less.",
  "form.error.number": "Use a whole number.",
  "form.error.email": "Use an email address, such as name@example.com.",
  "form.error.url": "Use a web address that starts with https://.",
  // The picker dialog for images, icons and fonts (UX-15).
  "ui.picker.search": "Search",
  "ui.picker.categories": "Categories",
  "ui.picker.all": "All",
  "ui.picker.noMatch": "Nothing matches “{query}”. Try other words, or clear the search.",
  // Webforge's own colour picker (5.26, OL-19).
  "ui.colourPicker.label": "Colour picker",
  "ui.colourPicker.area": "Saturation and brightness",
  "ui.colourPicker.areaValue": "Saturation {saturation}%, brightness {brightness}%",
  "ui.colourPicker.hue": "Hue",
  "ui.colourPicker.hueValue": "{degrees} degrees",
  "ui.colourPicker.hex": "Hex code",
  "ui.colourPicker.hexRefused": "A hex code is 6 digits and letters from a to f, such as #1a7f5a",
  "ui.colourPicker.pick": "Pick a Colour from the Screen",
  "ui.colourPicker.used": "Colours on this site",
  // The colour it opened on beside the one shown, and the picker's own buttons (#1408).
  "ui.colourPicker.before": "Before",
  "ui.colourPicker.beforeName": "Before: {hex}. Go back to it",
  "ui.colourPicker.now": "Now",
  "ui.colourPicker.nowName": "Now: {hex}",
  // Simple mode's names, with no hex code (UI rules §8.3, #1738): "Now" names itself.
  "ui.colourPicker.beforeNameNoCode": "Before. Go back to it",
  // Simple mode's name for a colour outside the theme, by its place in Theme Studio's list, which
  // the picker shares (#1738). Not "Colour {n}", a new colour of the person's own.
  "ui.otherColour": "Other colour {n}",
  "ui.colourPicker.cancel": "Cancel",
  "ui.colourPicker.done": "Done",
  // Makes the colour shown one of the person's colours (TC-3, #1221).
  "ui.colourPicker.addToColours": "Add to Your Colours…",
  // A count: plural("ui.picker.match", n) picks one or other (B10).
  "ui.picker.match.one": "{count} match",
  "ui.picker.match.other": "{count} matches",
  // Under a picker that draws only its first matches (icons).
  "ui.picker.more.one": "{count} more isn't shown. Search to find it.",
  "ui.picker.more.other": "{count} more aren't shown. Search to find them.",
  "ui.picker.choose": "Choose",
  // Choose, with nothing chosen in the list yet (#2187).
  "ui.picker.choose.none": "Nothing chosen: choose one from the list first.",
  "ui.picker.cancel": "Cancel",

  // App menu (title bar).
  "shell.menu": "App menu",
  "shell.menu.file": "File",
  "shell.menu.edit": "Edit",
  // Edit's submenus (#1016), their items named without the submenu's own word.
  "shell.menu.edit.style": "Style",
  "shell.menu.edit.select": "Select",
  "shell.menu.edit.sharedSection": "Shared Section",
  "shell.menu.edit.sharedSection.rename": "Rename…",
  "shell.menu.edit.sharedSection.delete": "Delete",
  "shell.menu.edit.sharedSection.detach": "Detach",
  "shell.menu.view": "View",
  // The site's settings, theme and stylesheet (#1016).
  "shell.menu.site": "Site",
  "shell.menu.help": "Help",

  // Title-bar buttons: short labels; the command's full label is in its tooltip.
  "shell.preview": "Preview",
  // The preview server's answers in the browser (3.2): a page it doesn't have, and one asked for
  // before the first build was ready.
  "preview.notFound":
    "This page isn't in the preview. Go back to the home page, or open Preview again from {appName}.",
  "preview.notReady": "The preview isn't ready yet. Reload this page in a moment.",
  // In a message's quotes, in place of the file name of an image no longer in Media.
  "media.unnamedImage": "An image",
  // The server's answer when a page or an image stops the site being built (#2859).
  "preview.stopped.imageTooTall":
    "The preview can't be shown: the image “{image}” is too tall. An image can be up to {max} pixels tall. In {appName}, crop it in Media, or replace it with a shorter one, then reload this page.",
  "preview.stopped.unreadableImage":
    "The preview can't be shown: the image “{image}” is larger than 50 megapixels, or its file is damaged. In {appName}, replace it in Media, then reload this page.",
  "preview.stopped.reservedName":
    "The preview can't be shown: Windows keeps the name of the page “{page}”, or its folder's, for itself. In {appName}, rename it in the Pages panel, then reload this page.",
  // Preview and Preview on Phone (3.2, F-PV-1).
  "preview.opened": "Opened in your browser",
  "preview.unpublished.one":
    "1 section or element on this page isn't published, so the preview leaves it out, as your website will.",
  "preview.unpublished.other":
    "{count} sections and elements on this page aren't published, so the preview leaves them out, as your website will.",
  "preview.failed": "{appName} couldn't open the preview. Try again in a moment.",
  // Save Page as Image… and Save Page as PDF… (5.22, OL-9).
  "preview.save.imageTitle": "Save Page as Image",
  "preview.save.pdfTitle": "Save Page as PDF",
  "preview.save.imageType": "PNG image",
  "preview.save.pdfType": "PDF file",
  "preview.save.untitled": "Page",
  // Its progress, in a notice with Cancel (#2909); a build's stages are Export's (build.progress).
  "preview.save.working": "Saving the page…",
  "preview.save.starting": "Getting ready",
  "preview.save.drawing": "Drawing the page",
  "preview.save.cancel": "Cancel",
  "preview.save.cancelling": "Cancelling…",
  "preview.save.saved": "Saved “{name}”",
  "preview.save.savedDescription": "The page as Preview shows it, {width} pixels wide.",
  "preview.save.cut":
    "The page is longer than one image can hold, so it stops short of the end. Save it as a PDF to have all of it.",
  "preview.save.drawFailed": "{appName} couldn't draw the page. Try again in a moment.",
  // The same, for a page being saved as an image or a PDF (#2859).
  "preview.save.image-too-tall":
    "The page can't be saved: the image “{image}” is too tall. An image can be up to {max} pixels tall. Crop it in Media, or replace it with a shorter one, and save the page again.",
  "preview.save.unreadable-image":
    "The page can't be saved: the image “{image}” is larger than 50 megapixels, or its file is damaged. Replace it in Media and save the page again.",
  "preview.save.reserved-name":
    "The page can't be saved: Windows keeps the name of the page “{page}”, or its folder's, for itself. Rename it in the Pages panel and save the page again.",
  "preview.save.not-drawn":
    "{appName} couldn't draw “{item}” {where} just now, so the page wasn't saved. Try again in a minute, or set it to Don't publish and save the page without it.",
  // A PDF that couldn't be made, even after a second go (#1508): the picture is the other way.
  "preview.save.pdfFailed":
    "{appName} couldn't make the PDF. Try again, or save the page as an image.",
  "preview.save.notAllowed": "{appName} isn't allowed to save there. Choose another folder.",
  "preview.save.diskFull":
    "There isn't enough space on the disk to save the page. Free some space, or choose another disk.",
  "preview.save.writeFailed": "{appName} couldn't save the file there. Try another folder.",
  "preview.phone.title": "Preview on Your Phone",
  "preview.phone.description":
    "Point your phone's camera at this code. Your phone needs to be on the same Wi-Fi as this computer.",
  "preview.phone.starting": "Starting the preview…",
  "preview.phone.qrLabel": "QR code of the preview's address",
  "preview.phone.address": "Or type this address in your phone's browser:",
  "preview.phone.privacy":
    "Anyone on this Wi-Fi who has this address can see the preview while {appName} is open.",
  "preview.phone.offline":
    "A phone can open the preview only on a home or office network. Connect this computer to your Wi-Fi and try again.",
  // The title bar's cue while a phone can open the preview (3.2).
  "preview.phone.on": "Phone preview on",
  "preview.phone.onDescription":
    "Anyone on this Wi-Fi who has the address can see the preview. Stop it when you're done.",
  // The title bar's mark while Advanced mode is on (UR-9, #1749): its word, what it means, and
  // what the status beside it says as the mode changes either way.
  "shell.advancedMark": "Advanced",
  "shell.advancedMark.description":
    "Advanced mode is on: it adds the Edit panel's Advanced tab and Custom Code.",
  "shell.advancedMark.on": "Advanced mode on",
  "shell.advancedMark.off": "Simple mode on",
  // The status's own name, beside the bar's others (Saved, the phone preview's).
  "shell.advancedMark.region": "Editor mode",
  // Main stopped the phone's preview by itself (S9): unused for 10 minutes, or off the Wi-Fi.
  "preview.phone.stopped":
    "Phone preview stopped: no phone used it for 10 minutes, or this computer left its Wi-Fi. Choose Preview on Phone again for a new address.",
  "preview.phone.failed":
    "{appName} couldn't start the preview for your phone. Try again in a moment.",
  // Stop Phone Preview failed (#2611): closing the site stops the preview, the phone's too.
  "preview.phone.stopFailed":
    "{appName} couldn't stop the phone preview. Try again, or choose File › Close Site, which stops it.",
  "shell.export": "Export",
  "shell.publish": "Publish",
  "shell.actions": "Site actions",
  // The title bar's second row: Undo, Redo, the save status, Design | Content (UR-16).
  "shell.editingTools": "Editing",
  // A title-bar button's caret (LF-13), named by the button: "More Export options".
  // names: a command's label, the app's own words
  "shell.moreOptions": "More {name} options",
  // A title-bar button that shows how things stand, named for a screen reader (#1009).
  "shell.withStatus": "{name}: {status}",

  // Settings (LF-12): one dialog for the app and the open site.
  "settings.command": "Settings…",
  "settings.title": "Settings",
  "settings.description": "How {appName} works for you, and the open site's details.",
  "settings.save": "Save",
  "settings.sections": "Settings sections",
  "settings.heading.app": "App",
  "settings.heading.site": "This site",
  "settings.interface": "Interface",
  // The editor's own look, never the site's Theme (#452, glossary: Appearance).
  // The editor's own look, not a site's theme (#1169): its name says so.
  "settings.interface.appearance": "{appName}'s appearance",
  "settings.interface.system": "Same as my computer",
  "settings.interface.dark": "Dark",
  "settings.interface.light": "Light",
  "settings.interface.level": "Editing",
  // D7's questions, on by default (#2543): off, each change is made at once with Undo in its notice.
  "settings.interface.askFirst": "Ask before changes that reach beyond this page",
  "settings.interface.askFirstHelp":
    "Such as deleting a page, switching the theme or replacing text everywhere. Off, each is made at once, and its notice offers Undo. A change Undo can't bring back always asks.",
  "settings.interface.simple": "Simple mode",
  "settings.interface.advanced": "Advanced mode",
  "settings.interface.levelHelp":
    "Advanced mode adds the Edit panel's Advanced tab and Custom Code.",
  // The interface zoom (View › Zoom In Interface), named for what people want from it (#1015).
  "settings.interface.textSize": "Text size",
  "settings.interface.textSizeHelp":
    "Makes all of {appName} bigger or smaller: its text, buttons and panels. Your website stays as it is.",
  "settings.interface.textSizeLevel": "{percent}%",
  "settings.interface.textSizeStandard": "{percent}% (standard)",
  "settings.devices": "Devices",
  "settings.devices.label": "Your devices",
  "settings.devices.item": "Device",
  "settings.devices.add": "Add a Device",
  // Where updates come from (5.2): Stable, or Beta, which gets each new version first.
  "settings.updates": "Updates",
  "settings.updates.channel": "Get updates from",
  "settings.updates.stable": "Stable",
  "settings.updates.beta": "Beta",
  "settings.updates.channelHelp":
    "Beta gets each new version of {appName} first, before Stable, to try it out.",
  // Whether this build looks for updates by itself, and what it contacts (#1746, UR-6, UI rules
  // §9.2): only a Windows install does today.
  "settings.updates.automatic":
    "{appName} looks for a new version when it starts and every six hours, on GitHub, where its new versions are published. It sends nothing about your sites.",
  "settings.updates.manual":
    "This copy of {appName} doesn't look for new versions by itself. To update it, download the new version and install it over this one.",
  // A line that opens AI apps (#752), which act at once, so has its own dialog (F-AI-1).
  "settings.aiApps": "AI apps",
  "settings.aiApps.label": "AI apps on this computer",
  "settings.aiApps.help":
    "Let AI apps such as Claude work on your site. What you change there happens at once.",
  "settings.aiApps.open": "Open AI Apps…",

  // Command box.
  "shell.commandBox.open": "Search commands",
  "shell.commandBox.placeholder": "Type a command, a page or something to add",
  "shell.commandBox.empty": "No matching commands",
  // Offered when nothing matches (UI rules §9.5, #1938): opens Help searching what was typed.
  "shell.commandBox.searchHelp": "Search Help for “{query}”",
  "shell.commandBox.title": "Commands",
  "shell.commandBox.description":
    "Search for a command, a page to go to or something to add, and press Enter.",
  // The palette's groups (1.34, F-ED-26).
  "shell.commandBox.commands": "Commands",
  "shell.commandBox.pages": "Go to page",
  "shell.commandBox.add": "Add",
  "shell.commandBox.help": "Help",

  // Commands (menus and the command box).
  "command.newSite": "New Site…",
  "command.quickStart": "Start a Site…",
  "command.openSite": "Open Site…",
  // File › Open Recent (3.18): the latest sites, by name, with the folder when two share one.
  "command.openRecent": "Open Recent",
  "command.openRecent.inFolder": "{name} ({folder})",
  // A recent site in the command box, named by the menu it's in.
  "command.openRecent.palette": "Open Recent: {name}",
  // Why the open site's row in Open Recent is off (#1714).
  "command.openRecent.isOpen": "This site is open now.",
  "command.noRecent": "No Recent Sites",
  "command.clearRecent": "Clear Recent…",
  // Why No Recent Sites and Clear Recent are off (#2187).
  "command.noRecent.reason": "The sites you open are listed here.",
  "command.clearRecent.pinnedOnly": "Only pinned sites are listed: unpin one to clear it.",
  // A copy of the whole site as a ZIP, and a site opened from one (4.7): not Export's website.
  "command.saveSiteZip": "Save a Copy as ZIP…",
  "command.saveKeptCopy": "Save the Copy from Before the Update…",
  // File › Close Site (#1016): back to the start screen, the site saved.
  "command.closeSite": "Close Site",
  "command.openSiteZip": "Open Site from ZIP…",
  "command.exportSite": "Export Site…",
  "command.preview": "Preview",
  "command.previewOnPhone": "Preview on Phone…",
  "command.stopPhonePreview": "Stop Phone Preview",
  "command.showPhonePreview": "Show Phone Preview…",
  // A page as Preview draws it, saved as a picture or a PDF to show someone (5.22, OL-9).
  "command.savePageImage": "Save Page as Image…",
  // Why Save Page as Image and as PDF are off while one saves (#2187).
  "command.savePage.saving": "Saving the page: wait for it to finish.",
  "command.savePagePdf": "Save Page as PDF…",
  "command.publish": "Publish…",
  "command.commandBox": "Search Commands…",
  "command.nextRegion": "Next Part of the Window",
  "command.previousRegion": "Previous Part of the Window",
  "command.about": "About {appName}",
  // Help › Report a Problem (5.23, OL-10).
  "command.reportProblem": "Report a Problem…",
  // Help › Diagnostics… (5.41, BD-2).
  "command.diagnostics": "Diagnostics…",
  "command.licences": "Open-Source Licences",
  // Help → Open-Source Licences (5.3): every package the app ships, with its licence.
  "licences.title": "Open-Source Licences",
  "licences.description":
    "{appName} is made with the open-source software below, each used under its own licence. Open one to read its licence.",
  "licences.loading": "Finding the licences…",
  "licences.failed":
    "{appName} couldn't read its list of licences. Restart {appName}, then open them again.",
  "licences.search": "Find a package or licence",
  "licences.count": "Showing {shown} of {total}",
  "licences.list": "Open-source software",
  "licences.noText": "This package is under the {licence} licence, but includes no copy of it.",
  "licences.chromium": "Chromium's Licences",
  "licences.chromiumFailed":
    "{appName} couldn't open Chromium's licences. Restart {appName}, then open them again.",
  "licences.close": "Close",
  "command.toggleLeftPanels": "Show or Hide Left Panels",
  "command.toggleRightPanels": "Show or Hide Right Panels",
  "command.toggleDrawer": "Show or Hide Bottom Panel",
  "command.resetPanels": "Reset Panels",
  "command.lightAppearance": "Use Light Appearance",
  "command.darkAppearance": "Use Dark Appearance",
  "command.designMode": "Switch to Design Mode",
  "command.contentMode": "Switch to Content Mode",
  "command.advancedMode": "Use Advanced Mode",
  "command.simpleMode": "Use Simple Mode",
  "command.zoomIn": "Zoom In",
  "command.zoomOut": "Zoom Out",
  // Why Zoom In and Zoom Out are off at the ends (#2187).
  "command.zoomIn.most": "Zoomed in as far as it goes.",
  "command.zoomOut.most": "Zoomed out as far as it goes.",
  "command.zoomActual": "Actual Size",
  "command.zoomFit": "Zoom to Fit",
  "command.interfaceZoomIn": "Zoom In Interface",
  "command.interfaceZoomOut": "Zoom Out Interface",
  "command.interfaceZoomReset": "Reset Interface Zoom",
  // Why Zoom In and Zoom Out Interface are off at their ends (#2187).
  "command.interfaceZoomIn.most": "As large as the interface goes.",
  "command.interfaceZoomOut.most": "As small as the interface goes.",
  "command.showOutlines": "Show Outlines",
  "command.hideOutlines": "Hide Outlines",
  "command.showElementNames": "Show Element Names",
  "command.hideElementNames": "Hide Element Names",
  "command.desktopView": "Desktop View",
  "command.tabletView": "Tablet View",
  "command.mobileView": "Mobile View",
  "command.shortcuts": "Keyboard Shortcuts",
  "command.tryExample": "Try an Example",

  // Key names as Windows and Linux show them (macOS shows symbols: ⌘ ⌥ ⇧ ⌫).
  "keys.ctrl": "Ctrl",
  "keys.alt": "Alt",
  "keys.shift": "Shift",
  "keys.backspace": "Backspace",
  "keys.delete": "Delete",
  "keys.enter": "Enter",
  "keys.escape": "Esc",
  "keys.space": "Space",
  // The plus and minus keys by name, so Ctrl+Plus doesn't read as "Ctrl++" (#1457). Not on a Mac,
  // which joins no keys with "+": ⌘+ and ⌘−.
  "keys.plus": "Plus",
  "keys.minus": "Minus",

  // The Keyboard shortcuts sheet (F-ED-27): Help menu and `?`.
  "shortcuts.title": "Keyboard Shortcuts",
  "shortcuts.description": "Keys for the things you do most. Menus show them too.",
  "shortcuts.search": "Search shortcuts",
  "shortcuts.noMatch": "No shortcut matches “{query}”. Try other words, or clear the search.",
  // A count: plural("shortcuts.match", n) picks one or other (B10).
  "shortcuts.match.one": "{count} shortcut",
  "shortcuts.match.other": "{count} shortcuts",
  "shortcuts.group.site": "Site",
  "shortcuts.group.edit": "Editing",
  "shortcuts.group.select": "Selecting",
  "shortcuts.group.view": "View",
  "shortcuts.group.text": "While editing text",
  "shortcuts.group.layers": "In Layers",
  "shortcuts.group.editPanel": "In the Edit panel",
  // Each row in Title Case, as the commands beside it are (T5; product owner, 28 Nov 2026, #1457).
  // A note after a colon stays in sentence case.
  "shortcuts.saveNow": "Save Now",
  "shortcuts.cancelDrag": "Cancel a Drag",
  "shortcuts.notices": "Go to Notices: then Tab to their buttons",
  "shortcuts.bold": "Bold",
  "shortcuts.italic": "Italic",
  "shortcuts.underline": "Underline",
  "shortcuts.newLine": "New Line",
  "shortcuts.link": "Link",
  "shortcuts.splitText": "Split into Two Elements",
  "shortcuts.nonBreakingSpace": "Non-Breaking Space",
  "shortcuts.layersPrevious": "Previous Layer",
  "shortcuts.layersNext": "Next Layer",
  "shortcuts.layersOpen": "Open or Close a Layer",
  "shortcuts.layersCopy": "Copy: hold while dragging",
  "shortcuts.layersLinkedCopy": "Place a Linked Copy of a Shared Section: hold while dragging",
  "shortcuts.layersRename": "Rename",
  "shortcuts.layersDelete": "Delete",
  "shortcuts.toggleGroups": "Open or Close All Option Groups",
  "shortcuts.resetOption": "Reset an Option or Group to Its Default",

  // The text context menu: spelling (F-ED-19) and editing.
  "spellcheck.noSuggestions": "No Suggestions",
  "spellcheck.addToDictionary": "Add to Dictionary",
  "edit.cut": "Cut",
  "edit.copy": "Copy",
  "edit.paste": "Paste",
  "edit.pasteLinked": "Paste as Linked Copy",
  "edit.copyStyle": "Copy Style",
  // Why Copy Style is off on a child item (a List item), which has no style of its own (#1815).
  "edit.copyStyle.inParent": "Inside the {parent}: copy the {parent}'s style instead.",
  // Why Copy Style is off in Content mode, which has no Style tab: copying changes nothing (#1815).
  "edit.copyStyle.contentMode": "Styles are for Design mode: switch to Design mode to copy one.",
  // Copy Style on an element with no style of its own, inside nothing that has one (#2187).
  "edit.copyStyle.none": "This has no style to copy: select a section or element that has one.",
  "edit.pasteStyle": "Paste Style",
  "edit.pasteStyleOnto": "Paste Style (onto Another {item})",
  "edit.pasteStyle.nothingCopied": "No style copied: copy one first.",
  "edit.pasteStyle.selectKind": "{item} style copied: select another {item} to paste it onto.",
  // Gives every other one of the selected kind its look (2.27, ST-4); "any" while none is selected.
  "edit.applyLook.page": "Apply Look to Every {item} on This Page",
  "edit.applyLook.page.any": "Apply Look to All Like It on This Page",
  "edit.applyLook.site": "Apply Look to Every {item} on the Site",
  "edit.applyLook.site.any": "Apply Look to All Like It on the Site",
  "edit.selectAll": "Select All",

  // The canvas toolbar (F-ED-8): the page shown, the device view and the canvas width.
  "canvasToolbar.label": "Canvas",
  // In the toolbar's place, on one line, when it fails (#3025): the row shows the save status.
  "canvasToolbar.error.message": "The zoom and page buttons stopped working. Reload them.",
  "canvasToolbar.error.reload": "Reload",
  "canvasToolbar.page": "Page shown",
  "canvasToolbar.device": "Device view",
  "canvasToolbar.width": "Canvas width in pixels",
  "canvasToolbar.px": "px",
  "canvasToolbar.zoom": "Zoom",
  "canvasToolbar.zoomFit": "Fit",
  "canvasToolbar.zoomFitAt": "Fit ({zoom}%)",
  "canvasToolbar.zoomLevel": "{zoom}%",
  "canvasToolbar.size": "{width} × {height} @ {zoom}%",
  // The canvas's View menu and devices (1.33, F-ED-25): view state, never an undo step.
  "canvasToolbar.view": "View",
  "canvasToolbar.view.outlines": "Show Outlines",
  "canvasToolbar.view.spacing": "Show Spacing on Hover",
  "canvasToolbar.view.names": "Show Element Names",
  "canvasToolbar.view.extraSpace": "Extra Space at the Bottom",
  "canvasToolbar.devices": "Devices",
  "canvasToolbar.rotate": "Rotate",
  "canvasToolbar.rotate.noDevice": "This width isn't a device's: choose a device to rotate it.",
  // The selected element's toolbar, in the row under the canvas toolbar (SP-4): a Heading's level.
  "elementToolbar.label": "Selected element",
  "headingToolbar.level": "Heading level",
  "headingToolbar.title": "Title",
  "headingToolbar.heading": "Heading",
  "headingToolbar.subheading": "Subheading",
  "listToolbar.addItem": "Add item",
  "listToolbar.before": "Before",
  "listToolbar.after": "After",
  "listToolbar.end": "At the end",
  "listToolbar.beforeName": "Add item before",
  "listToolbar.afterName": "Add item after",
  "listToolbar.endName": "Add item at the end",
  // Why Before and After are off, with the List itself selected (#1677).
  "listToolbar.noItem": "Nothing selected: select an item in the list first.",
  // The selected Header's toolbar in the Mobile view (UX-26): shows its menu open on the canvas only.
  "headerToolbar.label": "Header preview",
  "headerToolbar.showMobileMenu": "Show mobile menu",
  // The selected Columns' toolbar (2.17): its columns, its layout on the device shown, and outlines.
  "columnsToolbar.columns": "Columns",
  "columnsToolbar.addColumn": "Add column",
  "columnsToolbar.removeColumn": "Remove last column",
  // Why − and + are off at the ends (#2187).
  "columnsToolbar.removeColumn.fewest": "This is the fewest columns it can have.",
  "columnsToolbar.addColumn.most": "This is the most columns it can have.",
  // {device} is a device view: "Column widths on Mobile", as the Edit panel calls the field.
  "columnsToolbar.layoutOn": "Column widths on {device}",
  "columnsToolbar.previewLabel": "Columns preview",
  "columnsToolbar.showOutlines": "Show column outlines",
  // The "…" that holds Show column outlines when the line is short of room (#1577).
  "columnsToolbar.more": "More column options",
  // The selected Footer's toolbar (HF-4, 5.39): start it from a preset, and its columns.
  "footerToolbar.startFrom": "Start from",
  "footerToolbar.preset.simple": "Simple",
  "footerToolbar.preset.columns": "Columns",
  "footerToolbar.preset.full": "Full",
  "footerToolbar.columns": "Columns",
  "footerToolbar.addColumn": "Add column",
  "footerToolbar.removeColumn": "Remove last column",
  "footerToolbar.removeColumn.none": "The Footer has no columns to remove.",
  "footerToolbar.addColumn.most": "The Footer can't take more columns.",
  // {preset} is one of the presets above: "Started the Footer from “Full”".
  "footerToolbar.started": "Started the Footer from “{preset}”",
  // Its Undo toast, when it replaced elements: how far it reached (LF-15).
  "footerToolbar.startedEverywhere": "Started the Footer from “{preset}” on every page",
  // The canvas frame's edges, dragged to set its width (1.33, F-ED-25).
  "canvasResize.left": "Canvas width, left edge",
  "canvasResize.right": "Canvas width, right edge",
  "canvasResize.readout": "{width} px",
  "canvasResize.readoutDevice": "{width} px · {device}",
  "canvasToolbar.sizeButton": "Page size {size}: choose a device",
  "canvasToolbar.deviceSize": "{name} ({width} × {height})",
  "canvasToolbar.deviceWidth": "{name} ({width})",
  // Desktop fills the canvas, as a site fills a browser (PH2-18); fixed widths follow it.
  "canvasToolbar.desktopFills": "Desktop (Fills the Canvas)",
  "canvasToolbar.addDevice": "Add Device…",
  // Why Add Device… is off, at the limit (#1677).
  "canvasToolbar.addDevice.full": "{max} devices already: remove one to add another.",
  "canvasToolbar.addDevice.title": "Add a Device",
  "canvasToolbar.addDevice.description":
    "Its width and height show in the device list, for you only, on every site.",
  "canvasToolbar.addDevice.name": "Name",
  "canvasToolbar.addDevice.width": "Width in pixels",
  "canvasToolbar.addDevice.height": "Height in pixels",
  "canvasToolbar.addDevice.range": "Between {min} and {max} pixels.",
  // Why Add Device's Save is off while a size is missing or out of range, and Canvas width's (#1756).
  "canvasToolbar.addDevice.held.size":
    "A width or height is missing or out of range: use {min} to {max} pixels.",
  "canvasToolbar.width.held": "The width is missing or out of range: use {min} to {max} pixels.",
  "canvasToolbar.addDevice.confirm": "Add Device",
  // The width box, from the View menu once the toolbar is too narrow for it (#1008).
  "canvasToolbar.widthItem": "Canvas Width…",
  "canvasToolbar.widthDialog.title": "Canvas Width",
  "canvasToolbar.widthDialog.description":
    "Shows the page at a width of your own, without adding a device.",
  "canvasToolbar.widthDialog.confirm": "Show Width",

  // Design | Content (M3): Design changes the layout, Content edits text and images only.
  "shell.mode": "Editing mode",
  "shell.mode.design": "Design",
  "shell.mode.content": "Content",
  // Site-wide confirmations (D7, F-ED-14): actions that change more than the page shown.
  // Each with the line its notice says once made without asking (#2543), from the same numbers.
  "confirm.siteWide.affects.one":
    "{count} page of your site will change. You can undo it afterwards.",
  "confirm.siteWide.affects.other":
    "{count} pages of your site will change. You can undo it afterwards.",
  "confirm.siteWide.changed.one": "1 page of your site changed",
  "confirm.siteWide.changed.other": "{count} pages of your site changed",
  "confirm.siteWide.cancel": "Cancel",
  // An AI app's question (5.35, UA-2): allows this change, and lets the app work without asking.
  "confirm.siteWide.allowAlways": "Allow, and Don't Ask Again on This Site",
  // Ask before changes that reach beyond this page, off (#2543): the change made at once, with
  // its notice: its step's label, then how far it reached, the question's own line in the past
  // (each beside its question's), then Undo.
  "confirm.siteWide.done": "{label} · {reach}",
  // The links on the website a step left going to what it took away: deleted, kept off the website
  // or made a draft (#2873), under the step's label in its notice. {places}: where the links are, as
  // one list, "the menu, “About” and 2 more"; {rule}: Site Check's name for what lists them.
  "lostLinks.saidUnder.one":
    "1 link no longer goes to the right place, from {places}. Site Check lists it under {rule}.",
  "lostLinks.saidUnder.other":
    "{count} links no longer go to the right place, from {places}. Site Check lists them under {rule}.",
  // The same when Site Check lists them under several names.
  "lostLinks.said.one":
    "1 link no longer goes to the right place, from {places}. Site Check lists it.",
  "lostLinks.said.other":
    "{count} links no longer go to the right place, from {places}. Site Check lists them.",
  "lostLinks.place.menu": "the menu",
  "lostLinks.place.header": "the Header",
  "lostLinks.place.footer": "the Footer",
  "lostLinks.place.page": "“{page}”",
  "lostLinks.place.shared": "the shared section “{name}”",
  "lostLinks.place.sharedUnnamed": "a shared section",
  "lostLinks.place.design": "the design of “{name}”",
  // A question's tick, ticked and confirmed: the person's Ask before changes… goes off (#2543).
  "confirm.dontAskAgain": "Don't ask me again",
  "confirm.askFirstOff":
    "{appName} won't ask before changes like this. Turn it back on in Settings › Interface.",
  // Said of something clicked that failed, where nothing else would show and no message of its own
  // says more (#3138).
  "action.failed": "That didn't work. Try again.",
  "preferences.saveFailed":
    "{appName} couldn't save your last change to its settings, so it may be gone next time you open {appName}. Change it again.",
  // Design or Content mode, which is kept with the site (#3162).
  "preferences.modeFailed":
    "{appName} couldn't remember this mode. If your site opens in the other one next time, choose this one again.",
} as const;
