/** The page canvas (stream C). */
export const canvas = {
  "editor.canvas": "Page",
  // The page's frame, as a screen reader names it (5.5).
  "canvas.frame": "Page you're editing: {site}",
  // The canvas ran into an error (R3): it shows this instead, and the panels keep working.
  "canvas.error.message": "Something went wrong showing this page.",
  "canvas.error.reload": "Reload Page",
  // An empty page's next step, where its sections would go (#1012).
  "canvas.addFirstSection": "Add Your First Section…",
  // Over the canvas until the site's styles and fonts arrive (#1013), so it never shows unstyled.
  "canvas.opening": "Opening your site…",
  // Over the canvas instead once its styles are late or have failed after every try (#2595), so it
  // never shows unstyled: "yet" is true either way, as a try may still be running. Try again asks
  // for them once more.
  "canvas.stylesFailed.message":
    "This page can't be shown with its theme yet. Try again, or close the site and open it again.",
  "canvas.stylesFailed.retry": "Try Again",
  // The page shows with styles, or what the site's own components drew, from before the last
  // changes, as newer ones couldn't be had (#3162).
  // It says nothing of whether they're saved: the title bar does, and they may not be.
  "canvas.stylesOutdated.message": "Some of your last changes may not look right here yet.",
  // Quick actions on the selected element (1.12).
  "canvas.moveUp": "Move up",
  "canvas.moveDown": "Move down",
  // The Edit menu's and the command box's names for them (T5, #1016): the buttons' tooltips
  // above stay sentence case.
  "canvas.moveUp.command": "Move Up",
  "canvas.moveDown.command": "Move Down",
  "canvas.duplicate": "Duplicate",
  "canvas.delete": "Delete",
  "canvas.selectPrevious": "Select Previous Element",
  "canvas.selectNext": "Select Next Element",
  // Keyboard navigation and the selection chip (1.30, F-ED-25, F-ED-27).
  "canvas.selectParent": "Select Parent",
  "canvas.selectChild": "Select First Element Inside",
  "canvas.selectPreviousSibling": "Select Previous Element Beside It",
  "canvas.selectNextSibling": "Select Next Element Beside It",
  "canvas.editText": "Edit Text",
  "canvas.clearText": "Clear Text and Edit",
  "canvas.edit": "Edit",
  // The chip in the bar of an element whose text holds an example (#1228): it opens the text.
  "canvas.example": "Example",
  "canvas.example.label": "Example: check this text and put in your own details",
  // A hovered element's name chip with its size, while spacing on hover shows (SP-2).
  "canvas.chipSize": "{name} · {size}",
  // Opens Style this ‹kind›… for the selected element (3.13a).
  "canvas.style": "Style",
  "canvas.hide": "Don't publish",
  "canvas.show": "Show",
  // The badge on an element set to Don't Publish (#1512), and its tooltip and name.
  "canvas.notPublished": "Not published",
  "canvas.notPublished.label": "Not published: left out of your website",
  // Ctrl+/ in the Edit menu and the command box, named by what it will do (#1016).
  "canvas.leaveOff": "Leave Off the Website",
  "canvas.putBack": "Put Back on the Website",
  // The floating + between sections (1.12).
  "canvas.addSection": "Add a section here",
  "canvas.spacing.handle": "Drag or click to change the {field} ({side})",
  "canvas.spacing.readout": "{field} {side}: {size}",
  // A spacing grip's picker (#1830): its name ("Space inside top"), then its two groups, the size
  // and the sides it sets.
  "canvas.gripPicker.label": "{field} {side}",
  "canvas.gripPicker.size": "Size",
  "canvas.gripPicker.sides": "Sides",
  "canvas.gripPicker.thisSide": "This Side",
  "canvas.gripPicker.topAndBottom": "Top and Bottom",
  "canvas.gripPicker.leftAndRight": "Left and Right",
  "canvas.gripPicker.everySide": "Every Side",
  // Advanced mode (C4a): opens a field for a size in px, in the menu.
  "canvas.gripPicker.typePx": "Size in px…",
  // Over that field (#1945): the sides Enter sets, in the menu's words ("Sets Top and Bottom").
  "canvas.gripPicker.sets": "Sets {sides}",
  // The width handles on a selected Image's edges (2.17): their tooltip, and the readout while one
  // is dragged ("Width: Medium").
  "canvas.width.handle": "Drag to change the {field}",
  "canvas.width.readout": "{field}: {size}",
  // The rich-text toolbar's links (1.23, F-ED-3).
  "canvas.richText.link": "Link…",
  // Why Link… and Rewrite… are off with only the caret in the text (#2801).
  "canvas.richText.noText": "No text selected: select some words first.",
  "canvas.richText.removeLink": "Remove link",
  // Why Remove link is off, here and in the Edit panel's format bar.
  "canvas.richText.noLink": "No link here: click in one first.",
  // The assistant's Rewrite menu (G25a, #873): it goes back to this label once one is chosen.
  "canvas.richText.rewrite": "Rewrite…",
  "canvas.richText.rewrite.friendlier": "Friendlier",
  "canvas.richText.rewrite.shorter": "Shorter",
  "canvas.richText.rewrite.grammar": "Fix spelling and grammar",
  // A highlight or a text colour from the theme's roles (2.25, ST-3), as the glossary names them.
  "canvas.richText.highlight": "Highlight",
  "canvas.richText.highlight.none": "No highlight",
  "canvas.richText.color": "Text colour",
  "canvas.richText.color.none": "Default colour",
  "canvas.richText.role.brand": "Brand",
  "canvas.richText.role.accent": "Accent",
  "canvas.richText.role.text": "Text",
  "canvas.richText.role.surface": "Surface",
  // Alt + Enter in rich text (F-ED-27): the element splits in two at the caret.
  "canvas.splitText.notHere":
    "The shared Header and Footer, and shared sections, show on other pages too, so only the page's own text can be split.",
  "canvas.splitText.locked":
    "The layout is locked in Content mode: switch to Design mode to split text.",
  // While an element of the shared Header or Footer is selected (1.20, F-ED-7, D7).
  // The breadcrumb bar under the canvas toolbar (1.30): the selected element's place on the page.
  "canvas.breadcrumbs": "Where the selection is",
  "canvas.breadcrumbs.page": "Page",
  // The steps folded into "…" when the line is short of room (#1458).
  "canvas.breadcrumbs.more": "More steps",
  // F2 on the canvas (1.30): asks for the selected element's name, as the element menu does.
  "canvas.rename": "Rename…",
  // Why Rename… is off (#1677): more than one element selected; one Layers renames; one inside a
  // linked copy of a shared section.
  "canvas.rename.several": "More than one selected: select just one element to rename it.",
  "canvas.rename.inLayers": "Part of the shared {region}: rename it in Layers.",
  "canvas.rename.inDesign": "Part of the blog's design: rename it in Layers.",
  "canvas.rename.inCopy": "Inside a linked copy: detach the copy to rename this element.",
  // Why Leave Off the Website is off (#1714): one Layers leaves off; one inside a linked copy.
  "canvas.hide.inLayers": "Part of the shared {region}: leave it off in Layers.",
  "canvas.hide.inDesign": "Part of the blog's design: leave it off in Layers.",
  "canvas.hide.inCopy": "Inside a linked copy: leave the whole copy off instead.",
  // Selects every element of the page like the selected one (1.35, the element menu).
  "canvas.selectSimilar": "Select Similar",
  // Why Select Similar is off (#1801): an element of the shared Header or Footer, or of a blog's
  // design; one inside a linked copy.
  "canvas.selectSimilar.inShared":
    "Part of the shared {region}: select an element outside it to find similar ones.",
  "canvas.selectSimilar.inDesign":
    "Part of the blog's design: select an element of the post to find similar ones.",
  "canvas.selectSimilar.inCopy":
    "Inside a linked copy: select the copy itself to find its other copies.",
  "canvas.sharedRegion.header": "Header",
  "canvas.sharedRegion.footer": "Footer",
  // Asked before an element of the shared Header or Footer goes from every page (D7).
  "canvas.sharedDelete.title": "Delete {item} from the Shared {region}?",
  "canvas.sharedCut.title": "Cut {item} from the Shared {region}?",
  // Asked before an element of a shared section goes from every copy of it (1.29, D7, F-ED-23).
  "canvas.sharedSectionDelete.title": "Delete {item} from the Shared Section “{name}”?",
  "canvas.sharedSectionCut.title": "Cut {item} from the Shared Section “{name}”?",
  "canvas.sharedSectionChange.one": "The section's {count} copy shows the change.",
  "canvas.sharedSectionChange.other": "All {count} copies of the section show the change.",
  // On every page of the site, or on some of them.
  "canvas.sharedBanner.all.one": "Editing shared {region}: changes apply to {count} page",
  "canvas.sharedBanner.all.other": "Editing shared {region}: changes apply to all {count} pages",
  "canvas.sharedBanner.some.one": "Editing shared {region}: changes apply to {count} page",
  "canvas.sharedBanner.some.other": "Editing shared {region}: changes apply to {count} pages",
  // An element of a linked copy of a shared section selected (1.29, F-ED-23).
  // {copies} and {pages} are each a count of its own: "3 copies", "2 pages".
  "canvas.sharedSectionBanner":
    "Editing shared section “{name}”: changes apply to {copies} on {pages}",
  "canvas.sharedSectionBanner.copies.one": "{count} copy",
  "canvas.sharedSectionBanner.copies.other": "{count} copies",
  "canvas.sharedSectionBanner.pages.one": "{count} page",
  "canvas.sharedSectionBanner.pages.other": "{count} pages",
  "canvas.saveSharedSection": "Save as Shared Section…",
  "canvas.detachSharedSection": "Detach from Shared Section",
  // Why the shared-section commands are disabled (#1010).
  "canvas.sharedSection.selectOne": "More than one selected: select just one section.",
  "canvas.saveSharedSection.select": "Not a section: select the section it's in to save it.",
  "canvas.saveSharedSection.none": "Nothing selected: select a section of this page to save it.",
  "canvas.saveSharedSection.isCopy":
    "Already shared, as a linked copy: select another section to save it.",
  "canvas.saveSharedSection.inRegion": "Part of the shared {region}: it's on every page already.",
  "canvas.sharedSection.selectCopy": "No shared section selected: select one on this page first.",
  "canvas.saveSharedSection.title": "Save as Shared Section",
  "canvas.saveSharedSection.description":
    "A shared section is stored once. Place copies of it on any page; editing one copy changes them all.",
  "canvas.saveSharedSection.name": "Name",
  "canvas.saveSharedSection.confirm": "Save",
  // Names are unique (1.29).
  "canvas.sharedSectionNameTaken": "A shared section called “{name}” already exists",
  "canvas.renameSharedSection": "Rename Shared Section…",
  "canvas.renameSharedSection.title": "Rename Shared Section",
  "canvas.renameSharedSection.confirm": "Rename",
  // No "…": with no copy on a page, it deletes at once (#1445).
  "canvas.deleteSharedSection": "Delete Shared Section",
  // D7's question before deleting a shared section.
  "canvas.deleteSharedSection.title": "Delete Shared Section “{name}”?",
  "canvas.deleteSharedSection.description":
    "Its copies stay on their pages as normal sections, so no content is lost.",
  "canvas.deleteSharedSection.confirm": "Delete Shared Section",

  // The Edit panel (1.14): the selected element's fields.
  "editPanel.title": "Edit",
  "editPanel.tabs": "Edit panel sections",
  "editPanel.content": "Content",
  "editPanel.style": "Style",
  "editPanel.empty": "Select an element on the page, or in Layers, to edit it.",
  // While several elements are selected (1.31).
  "editPanel.several.one": "{count} element selected",
  "editPanel.several.other": "{count} elements selected",
  // An element or section of a component the site's list lacks, as from a newer version (#2158):
  // named in words, never by its type.
  "canvas.cantShow.name": "Item that can’t be shown",
  // As a sentence names it: "Deleted item that can’t be shown" (D2).
  "canvas.cantShow.inSentence": "item that can’t be shown",
  // One of the site's own components (named by the person) with nothing to show on the canvas: not
  // drawn yet (C1, #2159), then why it can't be (C4, #2162).
  "canvas.notReady": "“{name}” isn’t ready to show yet.",
  // In the words of the prompt's button, Keep the Code (`site.code.trust.keep`).
  "canvas.own.untrusted": "You haven’t chosen to keep the code in “{name}”, so it isn’t shown.",
  "canvas.own.values":
    "“{name}” can’t be shown with what’s in it now. Change it in the Edit panel.",
  "canvas.own.code":
    "“{name}” can’t be shown, because something is wrong in its code. You can delete it, or ask whoever made it to fix it.",
  "canvas.own.looseListItem":
    "“{name}” can’t be shown. Its code has a list item that isn’t in a list. You can delete it, or ask whoever made it to fix it.",
  "canvas.own.looseTablePart":
    "“{name}” can’t be shown. Its code has a table row or cell that isn’t in a table. You can delete it, or ask whoever made it to fix it.",
  "canvas.own.looseInTable":
    "“{name}” can’t be shown. Its code has something in a table that isn’t in a cell. You can delete it, or ask whoever made it to fix it.",
  "canvas.own.tooManyClasses":
    "“{name}” can’t be shown. Its code has more than 400 different classes. You can delete it, or ask whoever made it to fix it.",
  "canvas.own.unknownBehaviour":
    "“{name}” can’t be shown. Its code asks for something {appName} doesn’t offer. You can delete it, or ask whoever made it to fix it.",
  "canvas.own.misplacedPart":
    "“{name}” can’t be shown. Its code puts a carousel or tabs together in a way that can’t work. You can delete it, or ask whoever made it to fix it.",
  "canvas.own.empty":
    "“{name}” has nothing to show. Change it in the Edit panel, or ask whoever made it to fix it.",
  // With no fields, so nothing to change in the Edit panel.
  "canvas.own.emptyFixed":
    "“{name}” has nothing to show. You can delete it, or ask whoever made it to fix it.",
  "editPanel.cantShow":
    "This version of {appName} can’t show this item, so there’s nothing in it to edit. It’s kept in your site, as it was: to edit it, open the site in the version it came from.",
  // A Hero that opens its page leads to the Header's Background, set for every page (HH-1).
  "editPanel.headerBackground": "Header",
  "editPanel.headerBackground.own": "The Header has a band of its own above this section.",
  "editPanel.headerBackground.joined":
    "The Header sits on this section, as it does on each page's first section.",
  "editPanel.headerBackground.change": "Change in the Header",
  // Why several selected elements can't be changed at once (1.31).
  "bulk.shared":
    "Elements of the shared Header or Footer, or of a shared section, are changed one at a time: select one on its own.",
  "bulk.first": "{item} is already first.",
  "bulk.full": "A Columns holds at most four columns: remove one before adding another.",
  // A copy of something that already holds a Columns of five or more, from an old file (#384).
  "bulk.overfull":
    "What you're copying holds a Columns with more than four columns: remove one, then copy it again.",
  "bulk.last": "{item} is already last.",
  "editPanel.noFields": "Nothing to change here. Select another item on the page or in Layers.",
  // The Edit panel's search field (UX-13): the fields whose name has the text are shown.
  "editPanel.search": "Search options",
  "editPanel.searchPlaceholder": "Search options",
  "editPanel.noMatches": "No options match your search. Try other words, or clear the search.",
  // Back to the element's defaults (UX-13, UX-18): a field's right-click menu, and Ctrl/Cmd + Esc.
  "editPanel.resetField": "Reset to Default",
  "editPanel.resetToLook": "Reset to Theme's Look",
  "editPanel.resetGroup": "Reset Group to Default",
  // Why Reset is off: there's nothing to put back (#2251).
  "editPanel.resetField.same": "Already the default.",
  "editPanel.resetToLook.same": "Already the theme's look.",
  // An option group's header, on hover (SP-7): "Copy Spacing", "Paste Spacing", "Reset Spacing".
  "editPanel.group.copy": "Copy {group}",
  "editPanel.group.paste": "Paste {group}",
  "editPanel.group.reset": "Reset {group}",
  // Why a group's Paste or Reset is off (#1714): nothing copied; what's copied fits none of its
  // settings; nothing in it changed.
  "editPanel.group.paste.nothing": "Nothing copied: copy a group first.",
  "editPanel.group.paste.notHere": "What's copied doesn't fit this group: copy one like it first.",
  "editPanel.group.reset.nothing": "Nothing in this group is changed.",
  // Some of the group's fields are off by their own `unavailable` (List style with an icon, hover
  // speed with an instant effect, a badge on a plan that isn't featured), each saying why (#1714).
  "editPanel.group.locked": "Some options here are off for now: each says why under it.",
  /** A group heading's description when a setting in it is set here, beside its dot (#1517). */
  "editPanel.group.changed": "Changed",
  // A folded group with a warning in it: on its heading, for the pointer and a screen reader.
  "editPanel.group.warned": "Something here has a warning: open the group to see it.",
  // The Edit panel's groups (UX-13): Ctrl/Cmd + Enter on a group's title opens or closes them all.
  "editPanel.expandAll": "Expand All",
  "editPanel.collapseAll": "Collapse All",
  "editPanel.optionGroup.text": "Text",
  "editPanel.optionGroup.image": "Image",
  "editPanel.optionGroup.link": "Link",
  "editPanel.optionGroup.items": "Items",
  "editPanel.optionGroup.spacing": "Spacing",
  "editPanel.optionGroup.colours": "Colours",
  "editPanel.optionGroup.appearance": "Appearance",
  // The Colour of a background drawn as a gradient (CT-4, 3.13b): the Style tab's one chip for it.
  "editPanel.gradientSource": "Gradient (Style this {item}…)",
  // The same, in Style this ‹component›… itself: the gradient's controls are just below.
  "editPanel.gradientBelow": "Gradient (set under Background)",
  "editPanel.optionGroup.options": "Options",
  "editPanel.optionGroup.advanced": "Advanced",
  // Apply Look to Every… (2.27, ST-4), asked before it changes other pages (D7).
  "look.confirm.title.page": "Give Every {item} on This Page This Look?",
  "look.confirm.title.site": "Give Every {item} on the Site This Look?",
  "look.confirm.elements.one": "This gives 1 other {item} the same look.",
  "look.confirm.elements.other": "This gives {count} other {item} elements the same look.",
  "look.confirm.sections.one": "This gives 1 other {item} the same look.",
  "look.confirm.sections.other": "This gives {count} other {item} sections the same look.",
  "look.confirm.hidden.one": "1 of them is hidden in Layers.",
  "look.confirm.hidden.other": "{count} of them are hidden in Layers.",
  // On this page, a shared part it changes takes other pages with it.
  "look.confirm.reach.region": "The {region} is on other pages too.",
  "look.confirm.reach.shared": "Shared section “{name}” is on other pages too.",
  "look.confirm.reach.design": "The design of “{name}” is on its other posts too.",
  "look.confirm.apply": "Apply Look",
  "look.same.page": "Every {item} on this page has this look already.",
  "look.same.site": "Every {item} on the site has this look already.",
  // A value set for one device only (F-ED-4).
  // A field's per-device dot (UX-19): grey inherits Desktop's value, the accent colour has its own.
  "editPanel.dot.inherits": "{field}: same as Desktop on {device}",
  "editPanel.dot.set": "{field}: set for {device} only",
  "editPanel.dot.clear": "{field}: set for {device} only. Use the Desktop value instead",
  "editPanel.source.here": "Set here",
  "editPanel.source.device": "Set on {device}",
  "editPanel.source.custom": "Off the theme",
  "editPanel.source.class": "Class (Advanced)",
  "editPanel.source.look": "Same as the theme's look for {item}",
  "editPanel.source.themeToken": "Same as theme ({token}: {value})",
  "editPanel.source.themeTokenChosen": "Same as theme ({token}: {value}), chosen here",
  "editPanel.source.reveal": "Show where it comes from",
  // A field that may differ per device (SP-5): its rows, one per device.
  "editPanel.devices.show": "{field} on each device",
  // After the device's name, for screen readers: "Tablet, its own value".
  "editPanel.devices.own": "its own value",
  "editPanel.devices.inEffect": "In effect on the device shown",
  "editPanel.box.default": "Default",
  "editPanel.box.same": "Same on every side",
  // A side typed in px (C4a): Simple mode names no px (UI rules §8.3), Advanced shows them.
  "editPanel.box.custom": "Custom",
  "editPanel.box.customPx": "Custom ({px} px)",
  "editPanel.box.px": "{px} px",
  "editPanel.box.pxLabel": "Size in px",
  "editPanel.box.pxError": "Use a whole number from 0 to {max}.",
  // What a px field takes, under it before anything is typed (#1945); in the Edit panel, once in
  // the field's help line instead: "Space above and below it (margin); in px, 0 to 400".
  "editPanel.box.pxRange": "0 to {max}",
  "editPanel.box.pxHelp": "{help}; in px, 0 to {max}",
  // A box field with no help line of its own: the range alone (PR 1959's review).
  "editPanel.box.pxHelpAlone": "In px, 0 to {max}",
  // A rich text field's format bar (#2853), for screen readers: "Description formatting".
  "editPanel.richText.bar": "Formatting",
  // Under it, once most of the longest text there may be is used; its formatting counts.
  "editPanel.richText.used":
    "{percent}% of the room for this text is used, counting its formatting.",
  "editPanel.richText.full": "Too long: that change wasn't made. Take out more text, or add less.",
  // The Advanced tab (Advanced mode, F-ED-11): technical words are fine here, clearly labelled.
  "editPanel.advanced": "Advanced",
  // Advanced mode's CSS tab (3.14): the selected item as the export writes it, read only.
  "itemCss.tab": "CSS",
  "itemCss.note":
    "Read only: {appName} writes this from your choices each time the site changes, so changes here wouldn't last. For CSS of your own, use the Stylesheet panel.",
  "itemCss.openStylesheet": "Open Stylesheet",
  "itemCss.markup": "Markup",
  "itemCss.markup.hint":
    "As the export writes this item. One difference: a PNG image is shown with a .png fallback, which the export writes as a .jpg when the image has no transparency.",
  "itemCss.classes": "Classes by control",
  "itemCss.classes.none":
    "No Appearance control sets a class on this item. Set one in the Edit panel's Appearance.",
  "itemCss.classes.tokens": "Uses {tokens}",
  "itemCss.classes.fromLook": "(the theme's look)",
  "itemCss.rules": "Stylesheet rules",
  "itemCss.rules.none":
    "This item's classes add no rules to the stylesheet. Add some for them in the Stylesheet.",
  "itemCss.copy": "Copy",
  "itemCss.copy.label": "Copy {part}",
  "itemCss.copied": "Copied",
  "itemCss.loading": "Writing the CSS…",
  "itemCss.hidden": "This item is hidden here or can’t be shown, so the export leaves it out.",
  "itemCss.failed": "The CSS couldn't be written. It's tried again after your next change.",
  "editPanel.advanced.className": "CSS classes",
  "editPanel.advanced.classNamePlaceholder": "e.g. shadow-lg rounded-box",
  "editPanel.advanced.classNameInvalid": "Use class names separated by spaces",
  // The CSS classes field's suggestions, browser and warning (#276).
  "editPanel.classes.suggestions": "Suggested classes",
  "editPanel.classes.browse": "Browse Classes…",
  // Why Browse Classes is off until the stylesheet's classes have been read (#2187).
  "editPanel.classes.browse.reading": "Reading the stylesheet's classes: wait a moment.",
  // The list couldn't be read (#3162): beside Try Again, in Browse Classes' place.
  "editPanel.classes.browse.failed":
    "The list of classes couldn't be read. Try again, or type a class.",
  "editPanel.classes.browseTitle": "Browse Classes",
  "editPanel.classes.browseDescription":
    "Double-click a class, or press Enter, to add it to this element.",
  "editPanel.classes.none": "No class matches.",
  "editPanel.classes.previewLoading": "Getting its CSS…",
  "editPanel.classes.previewFailed":
    "Its CSS couldn't be read. Choose another class, then this one again.",
  "editPanel.classes.previewNone": "This class makes no style.",
  "editPanel.classes.unknown":
    "No style called “{name}”. Check the name: did you mean “{suggestion}”?",
  "editPanel.classes.unknownNoSuggestion":
    "No style called “{name}”: it does nothing unless your own code uses it.",
  // words: daisyUI's own name for its classes, in Advanced mode
  "editPanel.classes.category.components": "daisyUI components",
  "editPanel.classes.category.colours": "Colours",
  "editPanel.classes.category.borders": "Borders and corners",
  "editPanel.classes.category.spacing": "Spacing",
  "editPanel.classes.category.size": "Size",
  "editPanel.classes.category.layout": "Layout",
  "editPanel.classes.category.typography": "Typography",
  "editPanel.classes.category.effects": "Effects",
  "editPanel.advanced.anchorId": "Anchor ID",
  "editPanel.advanced.anchorIdPlaceholder": "e.g. opening-times",
  "editPanel.advanced.anchorIdInvalid":
    "Use lowercase letters, digits and single hyphens, starting with a letter",
  "editPanel.advanced.anchorIdTaken": "Another element on this page already uses this anchor",
  // For an element other pages show too, such as the Header. {page}: a page's title.
  "editPanel.advanced.anchorIdTakenOnPage": "Another element on “{page}” already uses this anchor",
  // {name}: a Blog's name.
  "editPanel.advanced.anchorIdTakenInDesign":
    "Another element in the design of “{name}” already uses this anchor",
  "editPanel.advanced.attributes": "Attributes",
  "editPanel.advanced.attribute": "Attribute",
  "editPanel.advanced.attributeName": "Name",
  "editPanel.advanced.attributeValue": "Value",
  "editPanel.advanced.attributeNameInvalid":
    "Use data-…, aria-…, role, title, lang, dir, translate or tabindex",
  "editPanel.advanced.attributeNameTaken": "This element already has this attribute",
  "editPanel.advanced.attributeNameReserved":
    "{appName} writes this attribute itself in the exported site",
  "editPanel.advanced.attributeValueTooLong": "Use at most 1000 characters",
  // A repeating list in the Edit panel (F-ED-6); {item} is what one item is called, and {name} is
  // one row's name, as its row shows it, so each row's buttons are told apart (#1934).
  "editPanel.list.add": "Add {item}",
  "editPanel.list.moveUp": "Move “{name}” up",
  // A list item's Move Up at the top, and Move Down at the foot (#2187).
  "editPanel.list.first": "Already first.",
  "editPanel.list.last": "Already last.",
  // Add, in a list that holds as many items as it can (#2942).
  "editPanel.list.full": "A list can hold {max} at most: you can add again when it has fewer.",
  "editPanel.list.moveDown": "Move “{name}” down",
  "editPanel.list.delete": "Delete “{name}”",
  "editPanel.list.untitled": "{item} {number}",
  "editPanel.list.empty": "Nothing in this list yet",
  // Device views of the canvas (glossary: Desktop · Tablet · Mobile).
  "device.desktop": "Desktop",
  "device.tablet": "Tablet",
  "device.mobile": "Mobile",
  // The site the editor opens with until the start screen creates sites (1.8).
  "starter.notFoundTitle": "Page not found",
} as const;
