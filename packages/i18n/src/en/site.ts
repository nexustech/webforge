/** Sites: new, open, settings (stream B). */
export const site = {
  "site.fileType": "{appName} site",
  "site.newDialogTitle": "New Site",
  "site.openDialogTitle": "Open Site",
  "site.untitledName": "My site",
  "site.media.chooseTitle": "Add Images or Files",
  // The dialog of Replace…, which takes one file, and of an image option's Add a New Image… (#2752).
  "site.media.replaceTitle": "Choose a Replacement",
  "site.media.chooseImagesTitle": "Add Images",
  "site.media.fileType": "Images and files",
  "site.media.imageType": "Images",
  "site.media.documentType": "Files",
  "site.media.title": "Media",
  "site.media.add": "Add Images or Files…",
  "site.media.dropHint": "Drop images or files here.",
  // A drop's import, once it takes over a second (#1745): its count, one string a line, and Cancel.
  "site.media.adding": "Adding to Media…",
  "site.media.adding.count": "{done} of {total} added",
  "site.media.adding.cancel": "Cancel",
  "site.media.adding.stopping": "Stopping…",
  // Add… and Replace… while the files chosen with them are added (#2748).
  "site.media.adding.busy":
    "Adding to Media: wait for it to finish, or press Cancel in its notice.",
  // Stopped partway: what came in, with Undo.
  "site.media.addedSome": "Added {done} of {total} to Media",
  "site.media.empty": "No images or files yet.",
  "site.media.list": "Images and files",
  "site.media.details": "“{name}” details",
  "site.media.alt": "Alt text",
  "site.media.altHint":
    "Describe the image for people who can't see it. Used wherever it's placed.",
  "site.media.focalHint":
    "Click the part of the image that must stay in view, or use the arrow keys.",
  "site.media.focalValue": "{x}% across, {y}% down",
  "site.media.focalAt": "Focal point, {value}",
  "site.media.crop": "Crop",
  "site.media.crop.original": "Original",
  "site.media.crop.square": "Square",
  "site.media.crop.landscape": "4:3",
  "site.media.crop.photo": "3:2",
  "site.media.crop.wide": "16:9",
  "site.media.crop.portrait": "3:4",
  "site.media.replace": "Replace…",
  "site.media.delete": "Delete",
  "site.media.deleteDialog.title": "Delete “{name}”?",
  // Each with the line its notice says once deleted without asking (#2543), from the same numbers.
  "site.media.deleteDialog.usedOn.one":
    "It's used on {count} page. That place will show no image until you choose another. You can undo this.",
  "site.media.deleteDialog.linkedFrom.one":
    "{count} page links to it. That link will go nowhere until you choose another file. You can undo this.",
  "site.media.deleteDialog.linkedFrom.other":
    "{count} pages link to it. Those links will go nowhere until you choose another file. You can undo this.",
  "site.media.deleteDialog.linkedFrom.done.one": "1 page linked to it",
  "site.media.deleteDialog.linkedFrom.done.other": "{count} pages linked to it",
  "site.media.deleteDialog.usedOn.other":
    "It's used on {count} pages. Those places will show no image until you choose another. You can undo this.",
  "site.media.deleteDialog.usedOn.done.one": "It was used on 1 page",
  "site.media.deleteDialog.usedOn.done.other": "It was used on {count} pages",
  // Used only by shared sections no page shows yet (1.29, F-ED-23), by how many: {names} is a list
  // of names, each in quotes.
  "site.media.deleteDialog.usedInShared.one":
    "It's used in the shared section {names}, which isn't on any page yet. Placed, it will show no image until you choose another. You can undo this.",
  "site.media.deleteDialog.usedInShared.other":
    "It's used in the shared sections {names}, which aren't on any page yet. Placed, they will show no image until you choose another. You can undo this.",
  "site.media.deleteDialog.usedInShared.done.one": "It was used in the shared section {names}",
  "site.media.deleteDialog.usedInShared.done.other": "It was used in the shared sections {names}",
  "site.media.deleteDialog.linkedFromShared.one":
    "The shared section {names} links to it, and isn't on any page yet. Placed, that link will go nowhere until you choose another file. You can undo this.",
  "site.media.deleteDialog.linkedFromShared.other":
    "The shared sections {names} link to it, and aren't on any page yet. Placed, those links will go nowhere until you choose another file. You can undo this.",
  "site.media.deleteDialog.linkedFromShared.done.one": "The shared section {names} linked to it",
  "site.media.deleteDialog.linkedFromShared.done.other": "The shared sections {names} linked to it",
  "site.media.deleteDialog.cancel": "Cancel",
  "site.media.deleteDialog.confirm": "Delete",
  "site.media.removedImage": "Image deleted from Media",
  "site.media.emptyImage": "No image yet: choose one in the Edit panel",
  "site.media.pastedImage": "Pasted image",
  "site.media.fileSize": "{width} × {height} px",
  "site.media.documentFacts": "{type}, {size}",
  "site.media.type.pdf": "PDF file",
  "site.media.type.word": "Word file",
  "site.media.type.excel": "Excel spreadsheet",
  "site.media.type.powerPoint": "PowerPoint presentation",
  "site.media.type.odt": "OpenDocument text",
  "site.media.type.ods": "OpenDocument spreadsheet",
  "site.media.type.odp": "OpenDocument presentation",
  "site.media.type.text": "Text file",
  "site.media.type.csv": "CSV file",
  "site.media.history.addedImage": "Added image “{name}”",
  "site.media.history.addedFile": "Added file “{name}”",
  "site.media.history.addedCount.one": "Added {count} image or file",
  "site.media.history.addedCount.other": "Added {count} images and files",
  "site.media.history.replacedImage": "Replaced image “{name}”",
  "site.media.history.replacedFile": "Replaced file “{name}”",
  "site.media.history.deletedImage": "Deleted image “{name}”",
  "site.media.history.deletedFile": "Deleted file “{name}”",
  "site.media.history.cropped": "Cropped image “{name}”",
  "site.media.history.focal": "Changed focal point of “{name}”",
  "site.media.history.alt": "Edited alt text of “{name}”",
  "site.media.rejected.notText":
    "“{name}” isn't plain text, so it wasn't added. It may be another kind of file renamed. Open it in the program that made it, and save it as plain text.",
  // A document chosen where only an image can go, and an image where only a document can (#2752).
  "site.media.rejected.notImage":
    "“{name}” isn't an image, so it wasn't added. Choose a JPEG, PNG or WebP image.",
  "site.media.rejected.notFile":
    "“{name}” is an image, so it can't replace this file. Choose a PDF, an Office file or a text file.",
  "site.media.rejected.unsupported":
    "“{name}” isn't an image or file Media takes, so it wasn't added. Save it as JPEG, PNG, WebP, PDF or an Office file, then add it again.",
  // The same where only an image, or only a document, can go: it names what that place takes (#2752).
  "site.media.rejected.unsupported.image":
    "“{name}” isn't an image Media takes, so it wasn't added. Save it as JPEG, PNG or WebP, then add it again.",
  "site.media.rejected.unsupported.file":
    "“{name}” isn't a file Media takes, so it wasn't added. Save it as PDF or an Office file, then add it again.",
  "site.media.rejected.tooLarge":
    "“{name}” is too large. Media takes files up to 50 MB and images up to 200 megapixels. Make it smaller or crop it, then add it again.",
  // Pictures Media can't take or make usable (#2861).
  "site.media.rejected.tooThin":
    "“{name}” is too tall and narrow for a website, so it wasn't added. Crop it in another program, then add it again.",
  "site.media.rejected.animated":
    "“{name}” is an animated image, and Media takes still ones. Save it as a JPEG or PNG, then add it again.",
  "site.media.rejected.unreadable":
    "“{name}” couldn't be read, so it wasn't added. Open it in another program, save it as a JPEG or PNG, then add that.",
  "site.media.rejected.tooHeavy":
    "“{name}” would be over 50 MB once converted for your site, so it wasn't added. Save a smaller JPEG or PNG of it in another program, then add that.",
  "site.media.rejected.notConverted":
    "{appName} couldn't prepare “{name}” for your site just now, so it wasn't added. Add it again, or save a smaller JPEG or PNG of it in another program and add that.",
  // Photos in the format most phones save (#2964): one, then several in one notice.
  // words: a real photograph from the person's phone, not the app's Image
  "site.media.rejected.heic":
    "“{name}” is a HEIC photo, and Media can't use it. Save it as a JPEG, then add that.",
  // words: real photographs from the person's phone, not the app's Images
  "site.media.rejected.heic.several.one":
    "{count} HEIC photo wasn't added, as Media can't use it. Save it as a JPEG, then add that.",
  // words: real photographs from the person's phone, not the app's Images
  "site.media.rejected.heic.several.other":
    "{count} HEIC photos weren't added, as Media can't use them. Save them as JPEGs, then add those.",
  "site.media.showHeicHelp": "Show Me How",
  // Pictures made usable as they were added (#2861): one, then several in one notice.
  "site.media.changed.large": "“{name}” was very large, so it was made smaller.",
  "site.media.changed.tall":
    "“{name}” was too tall for a website, so it was made smaller. To keep it sharper, crop it in another program, then add it again.",
  "site.media.changed.type": "“{name}” was converted to a {type}.",
  "site.media.changed.typeAndSize": "“{name}” was converted to a {type} and made smaller.",
  "site.media.changed.several.one": "{count} image was changed so your site can use it.",
  "site.media.changed.several.other": "{count} images were changed so your site can use them.",
  "site.media.changed.smaller": "Made smaller: {names}.",
  "site.media.changed.converted": "Converted: {names}.",
  "site.media.changed.crop":
    "To keep a very tall one sharper, crop it in another program, then add it again.",
  "site.media.failed.readOnly":
    "This site is read-only, so nothing can be added to it: update {appName}, then open the site again.",
  "site.media.failed.unknown":
    "{appName} couldn't add the files. Try again, or add them one at a time.",
  // The icon field and its picker (F-ED-22).
  "site.icon.choose": "Choose an Icon…",
  "site.icon.change": "Change Icon ({name})…",
  "site.icon.remove": "Remove Icon",
  "site.icon.picker.title": "Choose an Icon",
  "site.icon.picker.description": "Double-click an icon, or press Enter, to use it here.",
  "site.icon.picker.none": "No icon matches.",
  "site.media.field.choose": "Choose an Image…",
  "site.media.field.change": "Change Image…",
  "site.media.field.remove": "Remove Image",
  "site.media.field.addNew": "Add a New Image…",
  "site.media.picker.title": "Choose an Image",
  "site.media.picker.description": "Double-click an image, or press Enter, to place it here.",
  "site.media.field.noImages": "Media has no images yet.",
  "site.media.field.missing": "This image is no longer in Media. Choose another one.",
  "site.media.field.alt": "Alt text here",
  "site.media.field.altHint": "Leave empty to use the image's own alt text from Media.",
  // A new picture cleared the alt text that described the old one (#1371).
  "site.media.field.altCleared":
    "The old image's alt text was cleared, as it doesn't describe this one. Describe the new image here.",
  "site.media.field.altFrom": "From Media: {alt}",
  "site.media.field.altNone": "The image has no alt text in Media yet",
  "site.clipboard.history.pasted": "Pasted {item}",
  "site.clipboard.history.pastedCount.one": "Pasted {count} element",
  "site.clipboard.history.pastedCount.other": "Pasted {count} elements",
  "site.clipboard.history.cut": "Cut {item}",
  "site.clipboard.history.pastedImage": "Pasted image “{name}”",
  "site.clipboard.history.pastedSharedImage": "Pasted image “{name}” into {item}",
  "site.clipboard.addedToMedia": "Added “{name}” to Media",
  "site.clipboard.addedCountToMedia.one": "Added {count} image or file to Media",
  "site.clipboard.addedCountToMedia.other": "Added {count} images and files to Media",
  "site.clipboard.nothing": "Nothing copied yet: copy a section or element first.",
  "site.clipboard.onlySharedLinked":
    "Only a shared section can be pasted as a linked copy: use Paste for this one.",
  "site.clipboard.cantPaste":
    "That {item} can't go here: select a place that takes it, then paste.",
  // A copied item of a component this site's list lacks, as from a newer version (#2158).
  "site.clipboard.cantShow":
    "This version of {appName} can’t show that item: paste it in the version it came from.",
  "site.clipboard.cantCut":
    "This version of {appName} can’t show this item, so it can’t be cut: cut it in the version it came from.",
  "site.clipboard.sharedRegion":
    "The {item} is on every page, so it can't be copied or cut: copy its elements instead.",
  "site.clipboard.copyFailed": "{appName} couldn't copy that. Try again.",
  "site.clipboard.pasteFailed": "{appName} couldn't paste that. Copy it again, then paste.",
  "site.clipboard.imagesMissing.one":
    "1 image couldn't be pasted with it. Copy it again from its site.",
  "site.clipboard.imagesMissing.other":
    "{count} images couldn't be pasted with them. Copy them again from their site.",
  "site.clipboard.readOnly":
    "This site is read-only, so nothing can be pasted into it: update {appName}, then open the site again.",
  "site.clipboard.newerFormat":
    "That was copied in a newer version of {appName}. Update {appName} to paste it here.",
  // Copied in a prerelease before the site format's floor (5.53).
  "site.clipboard.olderFormat":
    "That was copied in an early version of {appName}, which this one can't paste. Copy it again from a site open here.",
  // Approved by the product owner (31 Oct 2026, #649).
  "site.clipboard.advancedLeftOut.one":
    "1 Custom Code element wasn't pasted, as it's for Advanced mode.",
  "site.clipboard.advancedLeftOut.other":
    "{count} Custom Code elements weren't pasted, as they're for Advanced mode.",
  // Links to documents in Media (1.28), beside the link dialog's own `link.*` strings.
  "link.kind.file": "File",
  "link.document": "File",
  "link.download": "Download the file instead of opening it",
  "link.missingFile": "A file deleted from Media",
  "link.error.file": "Add a file to Media first, then link to it.",
  "site.settings.command": "Site Settings…",
  "site.binding.shows": "{field} shows",
  "site.binding.ownText": "Text typed here",
  "site.binding.history.setting": "{item} shows {setting}",
  "site.binding.history.ownText": "{item} shows its own text",
  "site.binding.setting.general.name": "Site name",
  "site.binding.setting.contact.businessName": "Business name",
  "site.binding.setting.contact.email": "Email address",
  "site.binding.setting.contact.phone": "Phone number",
  "site.binding.setting.contact.address": "Address",
  "site.binding.setting.contact.openingHoursNote": "Note on opening hours",
  "site.binding.setting.address.url": "Web address",
  "site.binding.empty.general.name": "Add the site name in Site Settings",
  "site.binding.empty.contact.businessName": "Add your business name in Site Settings",
  "site.binding.empty.contact.email": "Add your email address in Site Settings",
  "site.binding.empty.contact.phone": "Add your phone number in Site Settings",
  "site.binding.empty.contact.address": "Add your address in Site Settings",
  "site.binding.empty.contact.openingHoursNote": "Add a note on opening hours in Site Settings",
  "site.binding.socialHint": "Add your social profiles in Site Settings, under Social & sharing",
  "site.binding.empty.address.url": "Add the site's web address in Site Settings",
  // A form with nowhere to send submissions yet (2.8), on the canvas, by why.
  "site.binding.formHint.noService": "Choose where submissions go in Site Settings",
  "site.binding.formHint.netlify":
    "Netlify Forms send messages once the site is published to Netlify",
  "site.binding.formHint.insecure": "The form address must start with https://",
  "site.binding.formHint.noAddress":
    "Add the form address your newsletter service gives you, in the Edit panel",
  // An element without what it needs yet (2.11), on the canvas.
  "site.binding.elementHint.videoAddress": "Add a YouTube or Vimeo address in the Edit panel",
  "site.binding.elementHint.mapAddress": "Add an address or a map link in the Edit panel",
  "site.binding.elementHint.blog":
    "Add a blog (Site panel › Add Page › Blog) to list its posts here",
  // Missing, or set but no use as a link (a phone with no digits). {section} is Site Settings' tab.
  // names: a tab of Site Settings, the app's own word
  "site.binding.elementHint.contactButtons":
    "Add a phone number or email address that visitors can use, in Site Settings › {section} or in the Edit panel",
  // Contact buttons with none of their buttons turned on (#1785).
  "site.binding.elementHint.contactButtonsOff":
    "Turn on Call, WhatsApp or Email in Style › Options",
  "site.binding.elementHint.whatsappNumber":
    "Give the WhatsApp number with its country code (+44 …) in the Edit panel",
  "site.binding.elementHint.paymentLink":
    "Add the payment link (https://…) from Stripe, PayPal or your shop, in the Edit panel",
  "site.binding.elementHint.buttonLink":
    "Add a link in the Edit panel: until then, your site leaves this button out",
  "site.binding.elementHint.webAddress":
    "Share buttons show once your site has its web address: add it in Site Settings › Web address",
  "site.settings.title": "Site Settings",
  "site.settings.history": "Changed Site Settings",
  // Custom code in Settings (F-ED-15, C7, 3.9): Advanced mode only, where technical words may appear.
  "site.code.title": "Custom Code",
  "site.code.open": "Custom Code…",
  // Why Custom Code… is off in Simple mode, with no code of the person's own (#2187).
  "site.code.open.advanced": "Custom code is for Advanced mode: switch to Advanced mode first.",
  "site.code.css": "Stylesheet (custom.css)",
  "site.code.cssHint":
    "CSS for every page, after the site's own styles, so it wins over the theme. In Advanced mode, Site › Stylesheet shows it on the page as you type.",
  "site.code.js": "Script (custom.js)",
  "site.code.jsHint":
    "JavaScript for every page of the exported site, after {appName}'s own. It never runs in the editor.",
  "site.code.head": "HTML in every page's head",
  "site.code.headHint": "Added at the end of each page's <head>, as you write it.",
  "site.code.bodyEnd": "HTML at the end of every page",
  "site.code.bodyEndHint": "Added at the end of each page's <body>, as you write it.",
  "site.code.allowed": "Allowed outside addresses",
  "site.code.allowedHint":
    "Your site works from any folder or host because it loads nothing from elsewhere. Add an address here only if your code must load a file from it.",
  "site.code.allowedAddress": "Address",
  "site.code.allowedAdd": "Add an Address",
  "site.code.error.address": "Enter a web address that starts with https://.",
  "site.code.history": "Changed Custom Code",
  // The code trust step (#649), approved by the product owner (31 Oct 2026).
  "site.code.trust.title": "This Site Contains Code That Will Run for Your Visitors",
  "site.code.trust.body":
    "It came with the site's file or was pasted in, rather than written in {appName} on this computer. Keep it only if you trust where it came from.",
  "site.code.trust.part.head": "Custom Code in Settings: Head",
  "site.code.trust.part.bodyEnd": "Custom Code in Settings: End of page",
  "site.code.trust.part.js": "Custom Code in Settings: Script",
  // The site's CSS, when it loads files or adds text (#975).
  "site.code.trust.part.css": "Custom Code in Settings: Stylesheet",
  "site.code.trust.allowList": "Addresses allowed in Custom Code",
  // A Custom Code element on a page, in the prompt's list: "Custom Code element on Home"
  // (product owner, 1 Nov 2026). Site Check keeps its "{element} on {page}".
  "site.code.trust.place.page": "{element} element on “{page}”",
  // One of the site's own components, by the name it has, in the canvas notice's words (C5, #2163).
  "site.code.trust.component": "The code in “{name}”",
  "site.code.trust.review": "Review",
  "site.code.trust.leave": "Leave It Out",
  "site.code.trust.keep": "Keep the Code",
  "site.code.trust.failed": "{appName} couldn't remember that you trust this code. Try again.",
  "site.settings.historySections": "Changed Site Settings: {sections}",
  "site.settings.section.general": "General",
  "site.settings.section.address": "Web address",
  "site.settings.section.social": "Social & sharing",
  "site.settings.section.contact": "Contact & hours",
  "site.settings.section.search": "Search engines",
  "site.settings.section.analytics": "Analytics",
  "site.settings.section.forms": "Forms",
  "site.settings.name": "Site name",
  "site.settings.siteDescription": "Description",
  "site.settings.siteDescriptionHint":
    "Shown by search engines when a page has no description of its own.",
  "site.settings.styleBrief": "Style brief",
  "site.settings.styleBriefHint":
    "How your site should look and feel, in your own words: its mood, who it's for and what to avoid. AI apps and the assistant read it before they style your site, and ask you before changing it. It's never published.",
  "site.settings.language": "Language",
  "site.settings.languageHint":
    "Spelling checks use it. The words your site writes itself, such as Menu and the days of the week, are in this language when it's French, German or Spanish, and in English for any other.",
  // The site's own labels in the owner's words (6.12, CC-1): Site Settings › General.
  "site.settings.labels": "Labels on your site",
  "site.settings.labelsHint":
    "Words your site writes itself, such as Menu or Back to top. Change any you'd say differently. The cookie banner's text is under Analytics.",
  "site.settings.label": "Label",
  "site.settings.labelKey": "Which label",
  "site.settings.labelText": "Your wording",
  "site.settings.addLabel": "Change a Label",
  "site.settings.removeLabel": "Remove “{name}”, going back to the standard label",
  // A label as the list of labels offers it: where it shows, then its words now ("Forms: Name").
  "site.settings.labelOption": "{place}: {label}",
  "site.settings.labelPlace.announcement": "Announcement bar",
  "site.settings.labelPlace.backToTop": "Back-to-top button",
  "site.settings.labelPlace.blog": "Blog",
  "site.settings.labelPlace.carousel": "Carousel",
  "site.settings.labelPlace.consent": "Cookie banner",
  "site.settings.labelPlace.contact": "Contact details",
  "site.settings.labelPlace.embed": "Videos and maps",
  "site.settings.labelPlace.forms": "Forms",
  "site.settings.labelPlace.logos": "Logos",
  "site.settings.labelPlace.menu": "Header and Footer",
  "site.settings.labelPlace.moved": "Moved pages",
  "site.settings.labelPlace.moving": "Moving logos and text",
  "site.settings.labelPlace.pictures": "Images and galleries",
  "site.settings.labelPlace.testimonials": "Testimonials",
  "site.settings.error.labelEmpty":
    "Type your wording, or remove this label to keep the standard one.",
  "site.settings.error.labelTwice": "This label is changed above already. Remove one of them.",
  "site.settings.history.labels": "Changed Labels on your site",
  // The style brief alone, or one of General's pictures (AS-1, HF-1, HH-2), by its name in the
  // dialog: "Changed Style brief", "Changed Logo for dark backgrounds".
  "site.settings.history.setting": "Changed {setting}",
  "site.settings.logo": "Logo",
  "site.settings.logoHint": "Shown in the Header, in place of the site's name or beside it.",
  "site.settings.logoOnDark": "Logo for dark backgrounds",
  "site.settings.logoOnDarkHint":
    "A light version of your logo, shown in its place where the Header is on a dark colour or image. Without one, your logo shows there too.",
  "site.settings.icon": "Site icon",
  "site.settings.iconHint": "Shown in browser tabs and bookmarks.",
  "site.settings.backToTop": "Show a back-to-top button",
  "site.settings.backToTopHint": "Shows on the published site once visitors scroll down.",
  "site.settings.noImage": "None",
  "site.settings.noImages": "Add images in Media to choose one here.",
  "site.settings.webAddress": "Web address",
  "site.settings.webAddressPlaceholder": "https://www.example.com",
  "site.settings.webAddressHint":
    "Where the site will be published, such as https://www.example.com. Used for search engines and sharing.",
  "site.settings.profiles": "Social profiles",
  "site.settings.network": "Network",
  "site.settings.profileUrl": "Profile address",
  "site.settings.addProfile": "Add a Profile",
  "site.settings.profilesHint":
    "Social links show each network's logo, linking to your page there. The logos belong to their brands: follow each brand's guidelines when you use them.",
  "site.settings.network.facebook": "Facebook",
  "site.settings.network.instagram": "Instagram",
  "site.settings.network.x": "X",
  "site.settings.network.linkedin": "LinkedIn",
  "site.settings.network.youtube": "YouTube",
  "site.settings.network.tiktok": "TikTok",
  "site.settings.network.github": "GitHub",
  "site.settings.network.custom": "Other",
  "site.settings.shareImage": "Share image",
  "site.settings.shareImageHint": "Shown when a page is shared; pages can choose their own.",
  "site.settings.xHandle": "X username",
  "site.settings.businessName": "Business name",
  "site.settings.email": "Email address",
  "site.settings.phone": "Phone number",
  "site.settings.address": "Address",
  "site.settings.openingHours": "Opening hours",
  "site.settings.addHours": "Add Opening Hours",
  "site.settings.days": "Days",
  "site.settings.opens": "Opens",
  "site.settings.closes": "Closes",
  "site.settings.day.mon": "Mon",
  "site.settings.day.tue": "Tue",
  "site.settings.day.wed": "Wed",
  "site.settings.day.thu": "Thu",
  "site.settings.day.fri": "Fri",
  "site.settings.day.sat": "Sat",
  "site.settings.day.sun": "Sun",
  "site.settings.openingHoursNote": "Note on opening hours",
  "site.settings.openingHoursNoteHint": 'Such as "Closed on bank holidays".',
  "site.settings.allowIndexing": "Let search engines show the site",
  "site.settings.includeSitemap": "Include a sitemap for search engines",
  "site.settings.businessType": "Business type",
  "site.settings.businessTypeHint": "Tells search engines what kind of business the site is for.",
  "site.settings.businessType.none": "Not chosen",
  "site.settings.readableByAi": "Help AI tools read your site",
  "site.settings.businessKind": "More precisely",
  "site.settings.businessKind.FoodEstablishment": "Food and drink",
  "site.settings.businessKind.CafeOrCoffeeShop": "Café or coffee shop",
  "site.settings.businessKind.Restaurant": "Restaurant",
  "site.settings.businessKind.Bakery": "Bakery",
  "site.settings.businessKind.BarOrPub": "Bar or pub",
  "site.settings.businessKind.HealthAndBeautyBusiness": "Health and beauty",
  "site.settings.businessKind.HairSalon": "Hair salon",
  "site.settings.businessKind.BeautySalon": "Beauty salon",
  "site.settings.businessKind.NailSalon": "Nail salon",
  "site.settings.businessKind.DaySpa": "Day spa",
  // words: building trades, a kind of business
  "site.settings.businessKind.HomeAndConstructionBusiness": "Home and building trades",
  "site.settings.businessKind.Plumber": "Plumber",
  "site.settings.businessKind.Electrician": "Electrician",
  "site.settings.businessKind.GeneralContractor": "Builder",
  "site.settings.businessKind.HousePainter": "Painter and decorator",
  "site.settings.businessKind.Locksmith": "Locksmith",
  "site.settings.businessKind.RoofingContractor": "Roofer",
  "site.settings.businessKind.AutoRepair": "Vehicle repair",
  "site.settings.businessKind.ProfessionalService": "Professional services",
  "site.settings.businessKind.AccountingService": "Accountant",
  "site.settings.businessKind.LegalService": "Solicitor or legal services",
  "site.settings.businessKind.FinancialService": "Financial services",
  "site.settings.businessKind.Organization": "A new app or product",
  "site.settings.businessKind.LocalBusiness": "Local business",
  "site.settings.businessKind.Store": "Shop",
  "site.settings.businessKind.ClothingStore": "Clothes shop",
  "site.settings.businessKind.BookStore": "Bookshop",
  "site.settings.businessKind.Florist": "Florist",
  "site.settings.businessKind.GiftShop": "Gift shop",
  "site.settings.businessKind.HomeGoodsStore": "Homeware shop",
  "site.settings.priceRange": "Price range",
  "site.settings.priceRangeHint":
    "How much things cost, as people say it: £, ££ or £10–£30. Search engines may show it, except for a new app or a personal site.",
  "site.settings.latitude": "Latitude",
  "site.settings.longitude": "Longitude",
  "site.settings.geoHint":
    "Where your business is on a map, for search engines. A new app or a personal site doesn't need it. In most map apps, press and hold your place to see these two numbers.",
  "site.settings.error.latitude":
    "Type the latitude as a number between -90 and 90, such as 54.3260.",
  "site.settings.error.longitude":
    "Type the longitude as a number between -180 and 180, such as -2.7470.",
  "site.settings.googleVerification": "Google verification code",
  "site.settings.googleVerificationHint":
    "From Google Search Console (search.google.com/search-console), with its HTML tag method: paste the code, or the whole tag. It shows Google the site is yours; nothing is sent from here.",
  "site.settings.bingVerification": "Bing verification code",
  "site.settings.bingVerificationHint":
    "From Bing Webmaster Tools (bing.com/webmasters), with its meta tag method: paste the code, or the whole tag.",
  "site.settings.error.googleVerification":
    "That isn't Google's verification code. Paste the code, or the whole google-site-verification tag from Google Search Console.",
  "site.settings.error.bingVerification":
    "That isn't Bing's verification code. Paste the code, or the whole msvalidate.01 tag from Bing Webmaster Tools.",
  // Old addresses kept working (#862, SEO-5).
  "site.settings.keptAddresses": "Old addresses kept working",
  "site.settings.keptAddressesHint":
    "Each old address sends visitors and search engines on to its page. They're added when you rename or move a page after publishing, and you can add an address from an older website.",
  "site.settings.keptAddress": "Old address",
  "site.settings.addKeptAddress": "Add an Old Address",
  "site.settings.keptAddressFrom": "Old address",
  "site.settings.keptAddressPage": "Goes to",
  "site.settings.keptAddressPageOption": "{name} ({file})",
  "site.settings.error.keptAddress":
    "Type the old page's address, such as old-page.html or services/old-page.html.",
  "site.settings.error.keptAddressPage": "Choose the page it goes to.",
  "site.settings.error.keptAddressTaken":
    "A page has this address now, so visitors already reach that page. Remove this one.",
  "site.settings.readableByAiHint":
    "For AI tools: adds llms.txt and a plain-text copy of each page when you export. Some AI tools read these; search engines don't.",
  // Why its toggle is off (#2187).
  "site.settings.readableByAi.off":
    "You ask AI companies not to train on your site: turn that off first to make AI copies.",
  // Asking AI companies' crawlers to stay away, in robots.txt (6.15, CC-9).
  "site.settings.askNoAiTraining": "Ask AI companies not to train on this site",
  "site.settings.askNoAiTrainingHint":
    "Asks the crawlers of OpenAI, Anthropic, Google, Apple and others not to use your site to train their AI. It's a request, not a block: well-behaved crawlers follow it, others may not. Turns off Help AI tools read your site.",
  "site.settings.measurementId": "Google Analytics measurement ID",
  "site.settings.measurementIdHint": "Such as G-ABC123DEF4. Leave empty for no analytics.",
  "site.settings.consentBanner": "Ask visitors before counting them (cookie banner)",
  "site.settings.consentBannerHint":
    "With the banner off, visits are still counted, without cookies and in less detail.",
  "site.settings.consentMessage": "Banner text",
  "site.settings.consentMessageHint":
    "Leave empty for the standard text. Its buttons are Accept all and Decline; Accept all also loads videos and maps.",
  "site.settings.formService": "Form service",
  "site.settings.formServiceHint": "Where contact forms send their messages.",
  "site.settings.formService.none": "None yet",
  "site.settings.formService.formspree": "Formspree",
  "site.settings.formService.web3forms": "Web3Forms",
  "site.settings.formService.formsubmit": "FormSubmit",
  "site.settings.formService.netlify": "Netlify Forms",
  "site.settings.formService.custom": "Other address",
  "site.settings.formValue.formspree": "Formspree form ID",
  "site.settings.formValue.web3forms": "Web3Forms access key",
  "site.settings.formValue.formsubmit": "Email address for messages",
  "site.settings.formValue.custom": "Address forms send to",
  "site.settings.formValue.customHint":
    "It must start with https://, so messages travel encrypted.",
  "site.settings.error.language": "Use a language code such as en or en-GB.",
  "site.settings.error.webAddress":
    "Use the site's address starting with https://, such as https://www.example.com, without a page or folder.",
  "site.settings.error.profileUrl": "Use the profile's full address, starting with https://.",
  "site.settings.error.xHandle": "Use your X username, such as @rosasbakery.",
  "site.settings.error.email": "Use an email address such as hello@example.com.",
  "site.settings.error.phone": "Use a phone number such as +44 1234 567890.",
  "site.settings.error.days": "Choose at least one day.",
  "site.settings.error.time": "Use a time such as 09:00.",
  "site.settings.error.measurementId": "Use a measurement ID such as G-ABC123DEF4.",
  "site.settings.error.formspree": "Use the form ID from your Formspree form, such as mzbqwxyz.",
  "site.settings.error.web3forms": "Use the access key from Web3Forms.",
  "site.settings.error.formUrl": "Use a full web address, starting with https://.",
  "site.start.title": "Get started",
  // The primary way in opens the quick start (QS-4, 3.11b); New Site stays one click away.
  "site.start.quickStart": "Start a Site…",
  "site.start.new": "Choose a Template Yourself…",
  "site.start.open": "Open a Site…",
  // After a file that couldn't be opened, beside why (#1167).
  "site.start.openAnother": "Choose Another File…",
  "site.start.recent": "Recent sites",
  // On the recent site being opened, after a second (#1745).
  "site.start.opening": "Opening…",
  // Said by the start screen while a site opens (#1745): of the pressed card's site, to a screen
  // reader, or shown over the screen when it was opened another way.
  "site.start.openingNamed": "Opening “{name}”…",
  "site.start.openingSite": "Opening your site…",
  "site.start.noRecent":
    "Sites you open or create appear here. Start one from a template, or open one you have.",
  "site.start.edited": "Edited {when}",
  "site.start.opened": "Opened {when}",
  "site.start.missing": "The file has been moved or deleted",
  "site.start.remove": "Remove “{name}” from the list",
  // The start screen (2.14b, LF-10): its actions, the Recent list's search and pins, and Help.
  "site.start.version": "Version {version}",
  "site.start.tryExample": "Try an Example",
  "site.start.search": "Search sites",
  "site.start.noMatch": "No site matches “{query}”. Try other words, or find it with Open a Site…",
  // The pin is a toggle: its name stays "Pin …" whether pressed or not; its tooltip says what a
  // click does.
  "site.start.pin": "Pin “{name}”",
  "site.start.pinTip": "Pin “{name}” to the top",
  "site.start.unpin": "Unpin “{name}”",
  "site.start.listFailed": "The list of recent sites couldn't be changed. Try again.",
  // The list of recent sites couldn't be read at all (#1971): File › Open Recent shows it empty.
  // In the editor's window, so it names File › Open Site….
  "site.start.listUnreadable":
    "The list of recent sites couldn't be read. Open your site with Open Site… instead.",
  // The same on the start screen (#2008), which names its own Open a Site… button, beside it.
  "site.start.listUnreadableHere":
    "The list of recent sites couldn't be read. Open your site with Open a Site… instead.",
  // File › Open Recent › Clear Recent (3.18): pinned sites stay.
  "site.clearRecent.title": "Clear the List of Recent Sites?",
  "site.clearRecent.description":
    "Sites you've pinned stay, in this menu and on the start screen. No site files are deleted.",
  "site.clearRecent.confirm": "Clear Recent",
  "site.clearRecent.cancel": "Cancel",
  // The first start, with no recent sites yet (2.14b, SC-3): what to do next.
  // names: the app's own name, which T7 leaves bare
  "site.start.welcome": "Welcome to {name}",
  "site.start.welcomeText": "Start your website in a few clicks.",
  // What you get (UC-5, #1526): the same three sentences as the help page what-you-get.md and the
  // README, which `pnpm help-check` holds to these. No price, trial or licence here (UC-1).
  "site.start.offer.files":
    "Your site is a file on your computer, and the website it makes works on any web host that serves files.",
  "site.start.offer.kept":
    "Your work is saved as you go, and Undo and Version History take you back.",
  "site.start.offer.ai": "AI helps only if you turn it on.",
  "site.start.offer.more": "What you get with {appName}",
  "site.start.quickStart.description":
    "Answer a few questions about your business, and start from a site that's already yours.",
  "site.start.tryExample.description": "A finished example site, to look around and change.",
  "site.start.open.description": "A site you've saved on this computer.",
  "site.start.help": "Help",
  "site.start.help.gettingStarted": "Make your first site, step by step, in {appName} Help.",
  "site.start.help.editor": "Where everything is in the editor, and its modes and views.",
  "site.start.help.shortcutsPage": "Each keyboard shortcut explained, in {appName} Help.",
  "site.start.help.shortcuts": "Every keyboard shortcut, by what it does.",
  "site.start.help.example": "Open a finished example site to look around and change.",
  "site.start.help.whatYouGet":
    "Your site on your computer, your work kept, and AI only if you turn it on.",
  "site.start.help.moving": "Bring your words, images and addresses from another website builder.",
  "site.openFailed.notASite": "This file isn't a {appName} site. Choose a file ending in .wforge.",
  "site.openFailed.damaged":
    "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
  "site.openFailed.noReadableBackup":
    "This site file is damaged, and none of the backups {appName} has of it can be opened. The file hasn't been changed. Choose another file, or a copy of the site you saved.",
  // Every backup of it that may be whole was saved by a newer version (#3164).
  "site.openFailed.backupNeedsUpdate":
    "This site file is damaged. {appName} has a backup of it, but it was saved by a newer version of {appName}. The file hasn't been changed. Update {appName}, then open the site again to restore the backup.",
  // The site's file is whole, so never "damaged": the fault may be {appName}'s own (#3164).
  "site.openFailed.refused":
    "This version of {appName} can't open this site, and found no backup of it that it can open. The site's file hasn't been changed. Update {appName} if you can, or report it from Help › Report a Problem.",
  "site.openFailed.newer":
    "This site was saved by a newer version of {appName}. Update {appName} to open it.",
  // A site from a prerelease before the site format's floor (5.53); {release} is 0.6.0.
  "site.openFailed.older":
    "This site was saved by an early version of {appName}, which this one can't open. In {appName} {release}, open it and choose Save a Copy as ZIP…, then choose Open Site from ZIP… here.",
  "site.openFailed.missing":
    "The site file is no longer there, perhaps moved or deleted. Find it, then choose Open a Site… to open it.",
  "site.openFailed.unknown":
    "{appName} couldn't open the site. Try again, or restart {appName} first.",
  // A new site that couldn't be made (#3162); {file} is its file's name, {folder} the folder's.
  "site.notMade": "{appName} couldn't make your site. Try again, or save it in another folder.",
  "site.notMade.saved":
    "{appName} saved your site as “{file}” in {folder}, but couldn't open it. Choose Open a Site… to try again.",
  "site.notMade.savedOnly":
    "{appName} saved your site as “{file}”, but couldn't open it. Choose Open a Site… to try again.",
  // A copy of the whole site as a ZIP, for a backup or another computer (4.7, F-SITE-5): not the
  // website, which Export makes.
  "site.zip.fileType": "ZIP file",
  "site.zip.saveDialogTitle": "Save a Copy of Your Site as a ZIP File",
  // The copy kept from before an update (#1525, UC-2): saved as a site file of its own.
  "site.keptCopy.saveDialogTitle": "Save the Copy from Before the Update",
  "site.keptCopy.fileName": "{name} (for {appName} {versions})",
  "site.keptCopy.fileNameUndated": "{name} (from before the update)",
  "site.keptCopy.kept": "{appName} kept a copy of this site as it was, for {appName} {versions}.",
  // The versions a kept copy opens in, when there are more than one: "0.1.0 to 0.3.1".
  "site.keptCopy.versions": "{first} to {last}",
  "site.keptCopy.keptUnnamed": "{appName} kept a copy of this site as it was before the update.",
  "site.keptCopy.keptDescription":
    "This version saves the site in a newer way. Save the copy to open the site in the older version. It's in the File menu too.",
  "site.keptCopy.save": "Save…",
  "site.keptCopy.saved": "Saved “{name}”",
  // Once the window has started over with a site just made, or opened from a ZIP (#1740): what it
  // is, where it's saved, and what to do next. {folder} is the folder's name, never its path.
  "site.notice.created.title": "Your site is ready",
  "site.notice.created.description":
    "Saved as “{file}” in {folder}. When it's ready to go online, choose Publish.",
  "site.notice.created.descriptionNoFolder":
    "Saved as “{file}”. When it's ready to go online, choose Publish.",
  "site.notice.openedFromZip.title": "Opened “{name}” from the ZIP",
  "site.notice.openedFromZip.description":
    "Saved as “{file}” in {folder}, apart from the ZIP. Change it here, then Publish or Export it.",
  "site.notice.openedFromZip.descriptionNoFolder":
    "Saved as “{file}”, apart from the ZIP. Change it here, then Publish or Export it.",
  // A new site that was made, but not opened: the person was asked about unsaved changes, and chose
  // Keep Working on the open one (#2751).
  "site.notice.savedNotOpened.title": "Your new site is saved as “{file}” in {folder}.",
  "site.notice.savedNotOpened.titleNoFolder": "Your new site is saved as “{file}”.",
  "site.notice.savedNotOpened.description":
    "It isn't open, as you chose to keep working on this one. To open it, choose File › Open Site…",
  "site.keptCopy.savedDescription": "Open it in the older version of {appName}.",
  "site.keptCopy.saveFailed": "The copy couldn't be saved. Try another folder.",
  "site.keptCopy.saveOverOpenSite":
    "That's this site's own file: save the copy under another name.",
  "site.zip.openDialogTitle": "Open a Site from a ZIP File",
  "site.zip.saved": "Saved a copy of your site as “{name}”.",
  "site.zip.savedDescription":
    "It has everything in your site, its versions too. Open it with File › Open Site from ZIP.",
  // File › Close Site failed: the site stays open (#1016).
  "site.closeFailed": "The site couldn't be closed. Try again.",
  // Asked by the system's own box before changes that can't be saved are lost (#3018).
  "site.unsaved.question": "Your latest changes aren't saved. Close anyway?",
  "site.unsaved.detail":
    "“{site}” is about to close, and what isn't saved will be lost. To see why it isn't saved, keep working and look at Not saved in the title bar.",
  "site.unsaved.keep": "Keep Working",
  "site.unsaved.close": "Close Without Saving",
  // The same box, when the site is also still being published: under the line above (#3178, #3233).
  "site.unsaved.publishing.question":
    "Your latest changes aren't saved, and your site is still being published. Close anyway?",
  "site.unsaved.publishing.detail": "Your website may be left unfinished until you publish again.",
  "site.unsaved.publishingNetlify.question":
    "Your latest changes aren't saved, and your site is still being published to Netlify. Close anyway?",
  "site.unsaved.publishingNetlify.detail": "Netlify may still put your site live.",
  // The same box, when an open dialog has changes that only its own Save keeps (#3244; product owner,
  // 2 Jan 2027). Its first button is the dialogs' own, ui.unsaved.keepEditing.
  "site.dialog.question": "An open dialog has changes that aren't saved. Close anyway?",
  "site.dialog.detail":
    "“{site}” is about to close, and you'll lose them. To keep them, go back and finish in the dialog first.",
  // On the start screen, with no site open.
  "site.dialog.detailNoSite":
    "If you close now, you'll lose them. To keep them, go back and finish in the dialog first.",
  "site.dialog.publishing.question":
    "An open dialog has changes that aren't saved, and your site is still being published. Close anyway?",
  "site.dialog.publishing.detail":
    "“{site}” is about to close, and you'll lose those changes. Your website may be left unfinished until you publish again.",
  "site.dialog.publishingNetlify.question":
    "An open dialog has changes that aren't saved, and your site is still being published to Netlify. Close anyway?",
  "site.dialog.publishingNetlify.detail":
    "“{site}” is about to close, and you'll lose those changes. Netlify may still put your site live.",
  // With the site's own changes not saved too; a publish adds the line it adds above.
  "site.unsaved.dialog.question":
    "Your latest changes aren't saved, and an open dialog has changes too. Close anyway?",
  "site.unsaved.dialog.detail":
    "“{site}” is about to close, and you'll lose both. To see why your site isn't saved, go back, finish in the dialog, then look at Not saved in the title bar.",
  "site.unsaved.dialogPublishing.question":
    "Your latest changes aren't saved, an open dialog has changes too, and your site is still being published. Close anyway?",
  "site.unsaved.dialogPublishingNetlify.question":
    "Your latest changes aren't saved, an open dialog has changes too, and your site is still being published to Netlify. Close anyway?",
  // The same box, when closing would only cut a publish off, to a web host (#3233; product owner,
  // 1 Jan 2027), or leave Netlify to finish one with nobody there (#3178).
  "site.publishing.question": "Your site is still being published. Close anyway?",
  "site.publishing.detail":
    "If you close now, your website may be left unfinished until you publish again.",
  "site.publishing.netlify.question":
    "Your site is still being published to Netlify. Close anyway?",
  "site.publishing.netlify.detail":
    "Netlify may put it live after “{site}” closes. {appName} checks the next time you open it, and says what happened.",
  "site.publishing.wait": "Wait",
  "site.publishing.close": "Close Anyway",
  // Asked by the system's own box, for any file saved under a name typed without its ending: the
  // system's save dialog didn't ask, as it knew nothing of the file with the ending (#3208).
  "site.replaceFile.question": "There's already a file called “{file}” in this folder",
  "site.replaceFile.detail":
    "{appName} adds “{ending}” to the name you typed. If you replace the file, you can't get it back.",
  "site.replaceFile.another": "Choose Another Name…",
  "site.replaceFile.replace": "Replace",
  // Why these commands are off while they run (#2187).
  // Said while each takes more than a second (#3162).
  "site.close.working": "Closing your site…",
  "site.keptCopy.working": "Saving the copy…",
  "site.zip.working": "Saving a copy of your site…",
  "site.close.closing": "Closing the site: wait for it to finish.",
  "site.keptCopy.saving": "Saving the copy: wait for it to finish.",
  "site.zip.saving": "Saving the ZIP file: wait for it to finish.",
  "site.zip.saveFailed":
    "{appName} couldn't save a copy of your site. Choose another folder, or free some space on the disk, then try again.",
  "site.zip.notSaved":
    "Your latest changes aren't saved, so the copy would miss them. Look at Not saved in the title bar to see why, then save the copy again.",
  "site.zip.noAnswer":
    "The editor took too long to say whether everything is saved, so no copy was saved. Try again.",
  "site.zip.ownFile": "A copy can't replace your site's own file: choose another name for it.",
  // More than a ZIP file holds, saving the site as one.
  "site.zip.tooLarge":
    "This site is too large for a ZIP file. Copy the site's own .wforge file instead.",
  // Opening a ZIP file larger than {appName} reads: the person has only the ZIP.
  "site.zip.open.tooLarge":
    "This ZIP file is too large for {appName} to open. Open the site's own .wforge file instead, or ask whoever sent the ZIP for it.",
} as const;
