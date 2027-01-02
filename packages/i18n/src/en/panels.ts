/** Editor panels: Undo History, Pages, Layers… (stream A). */
export const panels = {
  "editor.undoHistory": "Undo History",
  // Its tab's tooltip, under the name: the left column's tabs show only their icons.
  "editor.undoHistory.description":
    "Your recent steps since you opened the site. Click one to go back, or forward, to it.",
  "editor.historyStart": "Opened page",

  // The window layout (UI1).
  "panels.left": "Left panels",
  "panels.right": "Right panels",
  // A collapsed side column's strip of panel icons (UX-13).
  "panels.leftCollapsed": "Left panels, collapsed",
  "panels.rightCollapsed": "Right panels, collapsed",
  "panels.drawer": "Bottom panel",
  // What a collapsed bottom panel leaves: a bar with the button that opens it (#1412).
  "panels.drawerCollapsed": "Bottom panel, collapsed",
  // The buttons on each part that fold it, and where it was that open it again (#1412).
  "panels.hideLeft": "Hide Left Panels",
  "panels.showLeft": "Show Left Panels",
  "panels.hideRight": "Hide Right Panels",
  "panels.showRight": "Show Right Panels",
  "panels.hideDrawer": "Hide Bottom Panel",
  "panels.showDrawer": "Show Bottom Panel",
  "panels.empty": "Nothing here yet",
  // A tab strip's magnifier (LF-5): "Search Layers".
  "panels.search": "Search {panel}",
  // A panel that ran into an error (R3): the rest of the editor keeps working.
  "panels.error.message": "Something went wrong in this panel.",
  "panels.error.reload": "Reload Panel",
  // A window dialog that ran into an error (#1320): the editor behind it keeps working.
  "panels.dialogError.title": "This window couldn't be shown",
  "panels.dialogError.message":
    "Something went wrong in this window. Close it, then open it again.",
  "panels.dialogError.close": "Close",
  "panels.resizeLeft": "Resize the left panels",
  "panels.resizeRight": "Resize the right panels",
  "panels.resizeDrawer": "Resize the bottom panel",
  "panels.resizeLower": "Resize Layers",

  // Site panel → Pages (F-ED-13, F-ED-20).
  "panels.site": "Site",
  "pages.title": "Pages",
  "pages.add": "Add Page",
  "pages.addBlank": "Blank Page…",
  "pages.addSuggested": "Suggested Pages",
  "pages.addPrivacy": "Privacy Page",
  "pages.addTerms": "Terms Page",
  "pages.addCookies": "Cookie Policy Page",
  // Renaming a page that has a new file name (#862).
  "pages.keepOldAddress": "Keep the old address working",
  "pages.keepOldAddressHint":
    "Links and search results that use {path} go on to the page's new address. You can remove it in Site Settings › Search engines.",
  // Simple mode's, with no file name (UI rules §8.3, #1738).
  "pages.keepOldAddressHintSimple":
    "Links and search results that use the old address go on to the page's new address. You can remove it in Site Settings › Search engines.",
  "pages.home": "Home page",
  "pages.notFound": "Shown when a page doesn't exist",
  "pages.hiddenFromNavigation": "Hidden in the menu",
  // A draft page (G37, #864): its badge in the Pages panel, and the switch in its menu.
  "pages.draftBadge": "Draft",
  "pages.draft": "Draft",
  "pages.actions": "Actions for “{name}”",
  "pages.rename": "Rename…",
  "pages.duplicate": "Duplicate",
  "pages.moveUp": "Move Up",
  "pages.moveDown": "Move Down",
  "pages.moveToFolder": "Move to Folder",
  "pages.noFolder": "No Folder",
  "pages.newFolder": "New Folder…",
  "pages.setHome": "Set as Home Page",
  "pages.hideFromNavigation": "Hide in Menu",
  "pages.delete": "Delete…",
  // Delete with Ask before changes… off (#2543): it acts at once, so no "…" (T8).
  "pages.deleteAtOnce": "Delete",
  "pages.newPageName": "New page",
  "pages.copyName": "{name} (copy)",
  "pages.nameLabel": "Page name",
  "pages.folderLabel": "Folder name",
  "pages.fileName": "File name: {path}",
  "pages.addDialog.title": "Add Page",
  "pages.addDialog.confirm": "Add Page",
  "pages.renameDialog.title": "Rename Page",
  "pages.renameDialog.confirm": "Rename",
  "pages.folderDialog.title": "New Folder",
  "pages.folderDialog.description": "Move “{name}” into a new folder.",
  "pages.folderDialog.confirm": "Move",
  "pages.deleteDialog.title": "Delete Page “{name}”?",
  "pages.deleteDialog.description": "This deletes the page and its content.",
  "pages.deleteDialog.confirm": "Delete Page",
  // Add panel (F-ED-1): sections and elements to add to the page.
  "add.title": "Add",
  // Its tab's tooltip, under the name: the left column's tabs show only their icons.
  "add.description":
    "Sections and elements to put on the page. Click one to add it, or drag it where you want it.",
  "add.kinds": "Sections or elements",
  "add.sections": "Sections",
  "add.elements": "Elements",
  "add.search": "Search sections and elements",
  "add.searchPlaceholder": "Search",
  "add.sectionsHint": "Click a section to add it after the selected one, or drag it onto the page.",
  "add.elementsHint":
    "Click an element to add it to the selected section, or drag it into a section.",
  // Why no element can be added (#1012): the page has no sections; the selected one holds none; or
  // none of the page's sections does.
  // Why one item can't be added where others can (#1677).
  "add.notHere": "Doesn't fit what's selected: select where it can go first.",
  "add.noSection":
    "This page has no sections yet. Add a Section from Sections, then elements inside it.",
  "add.noHolder.selected":
    "The selected section, {section}, holds no elements of its own. Elements go inside a Section: add one from Sections, or select one.",
  "add.noHolder": "Elements go inside a Section, and this page has none. Add one from Sections.",
  // The same two, as the reason an element's Add is off in the command box (#2037): as the hints
  // say them, in a reason's form, with no Sections tab to name.
  "add.reason.noSection": "This page has no sections yet: add a Section, then elements inside it.",
  "add.reason.noHolder": "Elements go inside a Section, and this page has none: add one first.",
  "add.noMatch": "Nothing matches “{query}”. Try other words, or clear the search.",
  // What a section's larger preview shows of what the site gives it (#1175): sample contact
  // details and posts, never the site's own.
  "add.sample.businessName": "Your business",
  "add.sample.phone": "01632 960123",
  "add.sample.email": "hello@example.com",
  "add.sample.address": "1 High Street, Anytown",
  "add.sample.post1": "Our new opening hours",
  "add.sample.post2": "Meet the newest member of the team",
  "add.sample.post3": "A look behind the scenes",
  "add.sample.postSummary": "A sentence or two about what the post says.",
  "add.sample.tag1": "News",
  "add.sample.tag2": "Opening times",
  "add.other": "Other",
  // The Sections tab's one list, A to Z (#523).
  "add.allSections": "All sections",
  // The site's shared sections, listed first under Sections (1.29, F-ED-23).
  "add.sharedSections": "Shared sections",
  // The site's own sections and elements, in both tabs (C7, #2165): one whose code this computer
  // doesn't run yet says so under its name.
  "add.madeForSite": "Made for your site",
  // One whose own name, in someone else's site file, has nothing in it that can be seen.
  "add.ownUntitled.section": "Untitled section",
  "add.ownUntitled.element": "Untitled element",
  "add.codeNotKept": "Code not kept yet",
  "add.ownDelete.title.one": "Delete “{name}” and Its {count} Use?",
  "add.ownDelete.title.other": "Delete “{name}” and Its {count} Uses?",
  "add.ownDelete.description":
    "It goes from everywhere it's used on your site, and from the Add panel.",
  // The person's favourites and recently added items, first in each tab (1.34, F-ED-26).
  // What fits inside the selection (SP-12): a List's items, a Columns' columns.
  "add.suggested": "Suggested",
  "add.favourites": "Favourites",
  "add.recent": "Recently used",
  "add.favourite.add": "Add to Favourites",
  "add.favourite.remove": "Remove from Favourites",
  // The command palette's Add group (1.34, F-ED-26).
  "add.palette.add": "Add {item}",
  "add.palette.addCopy": "Add a copy of “{name}”",
  // A shared section's "…" menu in the Add panel (1.29).
  "add.sharedActions": "Actions for “{name}”",
  "add.sharedRename": "Rename…",
  "add.sharedDelete": "Delete",
  "add.point.start": "Choose a section to add at the top of the page.",
  "add.point.after": "Choose a section to add after {item}.",
  "add.point.cancel": "Cancel",
  // Layers (F-ED-12), in Simple and Advanced mode (ADR 0011).
  "layers.title": "Layers",
  "layers.empty": "This page has no sections yet. Add one from the Add panel's Sections.",
  "layers.toolbar": "Layer actions",
  // The toolbar's "…" in a narrow column, holding what doesn't fit (#2729).
  "layers.more": "More layer actions",
  "layers.hide": "Don't publish {item}",
  "layers.show": "Show {item}",
  // The toolbar's button with nothing selected.
  "layers.hideSelected": "Don't publish",
  // A row's eye (UX-23): how the layer shows now, and what a click does: a menu of the three ways.
  "layers.shownMenu": "{shown}. Choose whether {item} shows…",
  "layers.shownNow.shown": "Shown",
  "layers.shownNow.editorHidden": "Hidden while editing",
  "layers.shownNow.hidden": "Not published",
  // A row inside a layer set to Don't Publish (#1512), for a screen reader.
  "layers.insideUnpublished": "not published, as it's inside an item that isn't",
  "layers.shown.shown": "Show",
  "layers.shown.editorHidden": "Hide While Editing",
  "layers.shown.hidden": "Don't Publish",
  // Why the shared Header and Footer can't be hidden while editing (#1677).
  "layers.shown.editorHidden.region":
    "The {region} is on every page: choose Don't Publish to leave it off this one.",
  "layers.rename": "Rename",
  "layers.nameField": "Name for this {item}",
  // A linked copy of a shared section, marked in Layers (1.29, F-ED-23).
  "layers.linkedCopy": "Linked copy of “{name}”",
  "layers.history.renamed": "Renamed {item} to “{name}”",
  "layers.history.unnamed": "Removed the name of {item}",
  "layers.history.hid": "Kept {item} off your website",
  "layers.history.hidWhileEditing": "Hid {item} while editing",
  "layers.history.showed": "Showed {item}",
  // The shared Header and Footer (#673): their eye is the page's own setting.
  "layers.history.hidRegion": "Hid the {item} on this page",
  "layers.history.showedRegion": "Showed the {item} on this page",
  "layers.onEveryPage": "On every page",
  "layers.onEveryPost": "In the blog's design: on every post",
  "layers.copyRegion": "Elements of the {region} can't be copied, as it's the same on every page.",
  "layers.copyDesign":
    "Elements of the blog's design can't be copied, as it's the same on every post.",
  // Layers tools (1.35): the tree, its filter and what a drag may drop where.
  "layers.expand": "Expand {item}",
  "layers.collapse": "Collapse {item}",
  // Why a row's arrow is off while the list is filtered (#2801).
  "layers.arrow.filtering": "Layers filtered: clear the filter to open or close them.",
  "layers.expandAll": "Expand all",
  "layers.collapseAll": "Collapse all",
  // The same in the toolbar's "…" menu, in a menu item's Title Case (T5, #2729).
  "layers.menu.expandAll": "Expand All",
  "layers.menu.collapseAll": "Collapse All",
  "layers.filter": "Filter layers",
  "layers.filterPlaceholder": "Filter by name or kind",
  "layers.noMatches": "No layers match",
  "layers.dropNotAllowed": "{item} can only move among its own section's elements.",
  "layers.locked": "Locked: it can't be moved or deleted",
  "layers.animated": "Animated",
  // The element's right-click menu, on the canvas and in Layers (1.35).
  "elementMenu.label": "Element actions",
  "elementMenu.renameTitle": "Rename {item}",

  // Links (F-ED-18): the link field and dialog.
  "link.none": "No link",
  "link.missingPage": "A page that was deleted",
  // A Blog's own page, which the export writes (#940).
  "link.list": "{name} (all posts)",
  "link.pageSection": "{page} › {section}",
  "link.add": "Add Link…",
  "link.edit": "Change Link…",
  "link.remove": "Remove Link",
  "link.title": "Link",
  "link.description": "Where the link takes visitors.",
  "link.kind": "Link to",
  "link.kind.page": "Page",
  "link.kind.email": "Email",
  "link.kind.phone": "Phone",
  "link.kind.url": "Web address",
  "link.page": "Page",
  "link.section": "Section",
  "link.top": "Top of the page",
  "link.address": "Email address",
  "link.addressPlaceholder": "hello@example.com",
  "link.subject": "Subject",
  "link.number": "Phone number",
  "link.numberPlaceholder": "+44 1234 567890",
  "link.url": "Web address",
  "link.urlPlaceholder": "https://example.com",
  "link.newTab": "Open in a new tab",
  "link.save": "Save",
  "link.textChanged":
    "Your link wasn't saved, as this text changed while you were choosing it. Select the words again, then choose Link…",
  "link.error.page": "Choose a page.",
  "link.error.email": "Enter an email address such as hello@example.com.",
  "link.error.phone": "Enter a phone number using digits, spaces and an optional +.",
  "link.error.url": "Enter a web address such as example.com.",
  "link.error.section":
    "This section's anchor ID can't be used in a link. Change it in the Edit panel's Advanced tab.",
  "link.label": "Label",
  "link.error.label": "Enter a label.",
  // Why the link dialog's Save is off, by what's missing first (#1756).
  "link.held.page": "No page chosen yet: choose one first.",
  "link.held.email": "Not an email address yet: type one such as hello@example.com.",
  "link.held.phone": "Not a phone number yet: use digits, spaces and an optional +.",
  "link.held.url": "Not a web address yet: type one such as example.com.",
  "link.held.file": "No file in Media yet: add one first, then link to it.",
  "link.held.label": "No label yet: type one first.",
  "link.held.other": "Not a link yet: fill in what's missing first.",
  "link.held.section":
    "This section can't be linked to: change its anchor ID in the Edit panel's Advanced tab.",

  // Menu (F-ED-17): the navigation menu editor in the Site panel.
  "menu.title": "Menu",
  "menu.add": "Add to Menu",
  "menu.addLink": "Link…",
  "menu.addButton": "Button…",
  "menu.addGroup": "Dropdown…",
  "menu.followPages": "Follow Page Order",
  "menu.followsPages":
    "The menu lists your pages in order. Adding, moving or removing an item makes it your own.",
  "menu.items": "Menu items",
  "menu.empty": "The menu is empty. Add a link, or follow the page order again.",
  "menu.kind.page": "page",
  "menu.kind.link": "link",
  "menu.kind.section": "section link",
  "menu.kind.button": "button",
  "menu.kind.group": "dropdown",
  "menu.row": "{name}, {kind}",
  "menu.rowHidden": "{name}, {kind}, hidden",
  "menu.rowInGroup": "{name}, {kind} in “{group}”",
  "menu.rowInGroupHidden": "{name}, {kind} in “{group}”, hidden",
  "menu.rowPageHidden": "{name}, {kind}, hidden in Page Settings",
  "menu.rowInGroupPageHidden": "{name}, {kind} in “{group}”, hidden in Page Settings",
  "menu.actions": "Actions for “{name}”",
  "menu.rename": "Rename…",
  "menu.usePageName": "Use Page Name",
  "menu.changeLink": "Change Link…",
  "menu.hide": "Hide in Menu",
  "menu.show": "Show in Menu",
  "menu.moveUp": "Move Up",
  "menu.moveDown": "Move Down",
  "menu.moveInto": "Move into “{name}”",
  "menu.moveOut": "Move Out of Dropdown",
  "menu.delete": "Delete",
  "menu.removePage": "Remove from Menu",
  "menu.renameDialog.title": "Rename Menu Item",
  "menu.renameDialog.label": "Name in the menu",
  "menu.renameDialog.confirm": "Rename",
  "menu.groupDialog.title": "Add a Dropdown",
  "menu.groupDialog.description": "A dropdown groups menu items under one name.",
  "menu.groupDialog.label": "Dropdown name",
  "menu.groupDialog.confirm": "Add Dropdown",
  "menu.linkDialog.title": "Menu Link",
  "menu.buttonDialog.title": "Menu Button",
  // Undo steps; "Added {item}", "Moved {item}", "Deleted {item}" use menu.item.
  "menu.item": "menu item “{name}”",
  "menu.history.renamed": "Renamed menu item “{name}”",
  "menu.history.changed": "Changed menu item “{name}”",
  "menu.history.hid": "Hid menu item “{name}”",
  "menu.history.showed": "Showed menu item “{name}”",
  "menu.history.followPages": "Made the menu follow the page order",

  // Page Settings (F-SET-2).
  "pageSettings.open": "Page Settings…",
  "pageSettings.title": "Settings for “{name}”",
  "pageSettings.description":
    "How this page shows in search results, browser tabs and when shared.",
  // Its tabs, for screen readers (#1443); the tabs themselves are Settings' section names.
  "pageSettings.sections": "Page Settings sections",
  "pageSettings.pageTitle": "Title",
  "pageSettings.fileName": "File name",
  "pageSettings.homeFile": "The Home page is always index.html.",
  "pageSettings.notFoundFile": "The 'Page not found' page is always 404.html.",
  "pageSettings.metaDescription": "Description",
  "pageSettings.metaDescriptionHint":
    "Shown under the title in search results. Leave it empty to use the site's description.",
  "pageSettings.shareImage": "Share image",
  "pageSettings.siteShareImage": "The site's image",
  "pageSettings.noImages": "Add images to Media to choose one here.",
  "pageSettings.hideHeader": "Hide the Header on this page",
  "pageSettings.hideFooter": "Hide the Footer on this page",
  "pageSettings.hideFromNavigation": "Hide in menu",
  "pageSettings.draft": "Draft: don't publish this page yet",
  "pageSettings.draftHint":
    "A draft stays in your site to work on, but isn't on your website: it's left out when you export or publish, with its menu item and images only it uses. Preview shows it, out of the menu. Site Check lists links to it.",
  "pageSettings.hideFromSearch": "Hide this page from search engines",
  "pageSettings.hideFromSearchHint":
    "Search engines won't show it, but it stays on your site: anyone with its address can open it, and its links still work. When you publish by FTP or SFTP, {appName} also lists it in a file it keeps with your site, so it sends only what changed. Hide in menu is for your menu; this is for search.",
  // Simple mode's, with no protocols (UI rules §8.3, #1738).
  "pageSettings.hideFromSearchHintSimple":
    "Search engines won't show it, but it stays on your site: anyone with its address can open it, and its links still work. Hide in menu is for your menu; this is for search.",
  "pageSettings.hideBackToTop": "Hide the back-to-top button on this page",
  "pageSettings.privacy": "This is the site's privacy page",
  "pageSettings.privacyHint":
    "Site Check asks for a privacy page when the site has a form, a newsletter signup or Google Analytics.",
  // The page as a search result and when shared, as the export writes it (3.16, SEO-6, G22).
  "pageSettings.preview.search": "In search results",
  "pageSettings.preview.hint":
    "Google shows about this much on a phone. It may show more or less, or words of its own.",
  // The hint when the site's description stands in: this, then the hint above whole (#1754).
  "pageSettings.preview.inherited":
    "This is the site's description, as the page has none of its own. {hint}",
  "pageSettings.preview.noDescription": "No description: search engines pick words from the page.",
  "pageSettings.preview.hidden.page":
    "This page is hidden from search engines, so it isn't shown in their results.",
  "pageSettings.preview.hidden.site":
    "Your site is hidden from search engines (Site Settings › Search engines), so this page isn't shown in their results.",
  "pageSettings.preview.hidden.not-found":
    "The 'Page not found' page isn't shown in search results.",
  "pageSettings.preview.share": "When shared",
  "pageSettings.preview.noAddress":
    "Add your site's web address in Site Settings, so shared links show its image and address.",
  "pageSettings.preview.noImage": "No share image",
  "pageSettings.save": "Save",
  // Its page went while it was open (#3126): under the step that deleted it, "Deleted page “About”"…
  "pageSettings.closed": "Page Settings closed.",
  "pageSettings.closedNotSaved": "Page Settings closed. Your changes weren't saved.",
  // …or by itself, as an Undo of adding the page is no step.
  "pageSettings.pageGone": "Page Settings closed, as “{page}” is no longer on your site.",
  "pageSettings.notSaved": "Your changes weren't saved.",
  // Undo steps; "Added {item}", "Moved {item}"… use pages.item.
  "pages.item": "page “{name}”",
  "pages.history.renamed": "Renamed page “{name}”",
  "pages.history.setHome": "Set “{name}” as Home page",
  "pages.history.hidden": "Hid “{name}” in the menu",
  "pages.history.shown": "Showed “{name}” in the menu",
  "pages.history.drafted": "Made “{name}” a draft",
  "pages.history.undrafted": "Took “{name}” out of drafts",
} as const;
