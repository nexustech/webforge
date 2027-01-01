/** The Theme area (`apps/desktop/src/renderer/theme/`): the Theme tab (2.3a). */
export const theme = {
  "theme.panelTitle": "Theme",
  "theme.heading": "Theme: {name}",
  // Site › Show Theme Tab (#452, #1016): shows the Theme tab. No "…", as it asks nothing (T8), and
  // named for what it shows, beside Theme Studio… (product owner, 28 Nov 2026, #1457).
  "theme.show": "Show Theme Tab",

  // The option groups, in the tab's order (UX-13).
  "theme.group.preset": "Theme",
  "theme.group.colors": "Colours",
  // These and the text's two start folded (TS-20). Every colour has the five above again, with codes.
  "theme.group.imageColours": "Colours from an image",
  "theme.group.ownColours": "Your colours",
  "theme.group.everyColour": "Every colour",
  "theme.group.reversed": "Reversed sections",
  "theme.group.fonts": "Fonts",
  "theme.group.textSizes": "Text sizes",
  "theme.group.textEach": "Size of each kind of text",
  "theme.group.textWeight": "Weight and line height",
  "theme.group.headings": "Headings",
  "theme.group.buttons": "Buttons",
  "theme.group.links": "Links",
  "theme.group.radius": "Corners",
  "theme.group.images": "Images",
  "theme.group.cards": "Cards",
  "theme.group.sections": "Sections",
  "theme.group.spacing": "Spacing",
  "theme.group.shadow": "Shadows",
  "theme.group.border": "Borders",
  "theme.group.effects": "Effects",
  "theme.group.animations": "Animations",

  // The preset (S3); each preset's name is the templates area's (`theme.preset.<name>`).
  "theme.preset.label": "Theme",
  // Switching (D7): asked first, with the pages it changes.
  "theme.preset.confirm": "Switch to the Theme “{name}”?",
  "theme.preset.confirmDescription":
    "Its colours, fonts and styles replace the site's, on every page.",
  "theme.preset.confirmButton": "Switch Theme",

  // Colours (the glossary's names are `colour.role.*`) and what their contrast lacks (WCAG AA).
  // A change applies at once, its toast saying how far it reached, with Undo (LF-15).
  // names: a colour's role, the app's own word (Accent)
  "theme.changed.color.one": "{name} colour changed on 1 page",
  // names: a colour's role, the app's own word (Accent)
  "theme.changed.color.other": "{name} colour changed on {count} pages",
  // names: a colour's role, the app's own word (Accent)
  "theme.changed.colorReversed.one": "{name} colour changed in reversed sections on 1 page",
  // names: a colour's role, the app's own word (Accent)
  "theme.changed.colorReversed.other":
    "{name} colour changed in reversed sections on {count} pages",
  "theme.role.surface2": "Second surface",
  "theme.role.surface3": "Third surface",
  "theme.role.onBrand": "Text on Brand",
  "theme.role.onAccent": "Text on Accent",
  "theme.role.onSecondAccent": "Text on Second accent",
  "theme.role.neutral": "Neutral",
  "theme.role.onNeutral": "Text on Neutral",
  "theme.role.info": "Information",
  "theme.role.onInfo": "Text on Information",
  "theme.role.success": "Success",
  "theme.role.onSuccess": "Text on Success",
  "theme.role.warning": "Warning",
  "theme.role.onWarning": "Text on Warning",
  "theme.role.error": "Error",
  "theme.role.onError": "Text on Error",
  // A colour hard to read on another, in the words Site Check's row has too (#1174); the Theme
  // tab's folded groups and Theme Studio add the ratio. A shade that reads is offered, one click away.
  "theme.contrast.hardToRead": "{foreground} is hard to read on {background}",
  "theme.contrast.hardToReadRatio":
    "{foreground} is hard to read on {background}: {ratio}:1, needs {needed}:1",
  "theme.contrast.darker": "Use a darker shade",
  "theme.contrast.lighter": "Use a lighter shade",

  // Fonts (F-DS-2): a tested pairing, or a font for headings and one for the rest.
  "theme.fonts.pairing": "Font pairing",
  "theme.fonts.own": "Your own",
  // Under the Theme tab's lists, where a built-in theme or pairing says who it suits (#2109).
  "theme.fonts.ownAbout": "These fonts aren't one of the listed pairs",
  "theme.preset.ownAbout": "A theme of your own, which began as “{name}”",
  // A built-in theme an AI changed, or that took a brand colour as the site was made.
  "theme.preset.changedAbout": "Began as “{name}”, with changes since",
  "theme.fonts.heading": "Headings",
  "theme.fonts.body": "Body text",
  // The third font (3.22, PF-5): only what an element's or a title's Font sets to Accent uses it.
  "theme.fonts.accent": "Accent",
  "theme.fonts.accentHelp": "For text whose Font is set to Accent in its Style tab.",
  // A Theme Studio change that restyles every one of a kind, said after it with Undo (M1).
  "theme.changed.look.one": "Changed every {item} on your site (1)",
  "theme.changed.look.other": "Changed every {item} on your site ({count})",
  // A style token's change, said after it with Undo (M1): "Changed corner style on 4 pages".
  "theme.changed.style.one": "{change} on 1 page",
  "theme.changed.style.other": "{change} on {count} pages",
  // A change applies at once, with Undo (LF-15); the accent alone changes only what is set in it.
  "theme.changed.fonts.one": "Fonts changed on 1 page",
  "theme.changed.fonts.other": "Fonts changed on {count} pages",
  "theme.changed.accentFont.one": "Accent font changed on 1 page",
  "theme.changed.accentFont.other": "Accent font changed on {count} pages",

  // The type scale.
  "theme.textStyle.h1": "Heading 1",
  "theme.textStyle.h2": "Heading 2",
  "theme.textStyle.h3": "Heading 3",
  "theme.textStyle.h4": "Heading 4",
  "theme.textStyle.h5": "Heading 5",
  "theme.textStyle.h6": "Heading 6",
  "theme.textStyle.body": "Body text",
  "theme.textStyle.small": "Small text",
  "theme.textSize.option": "{px} px",
  // The one text size for the whole site (LF-16): every style a step smaller or larger than the
  // theme has them. Each style's own is in a group that starts folded, and in Theme Studio.
  "theme.textScale": "Text size",
  "theme.textScale.smaller": "Smaller",
  "theme.textScale.standard": "Standard",
  "theme.textScale.larger": "Larger",
  "theme.textScale.own": "Your own",

  // Each token the theme has (the model's theme schema), and its values.
  "theme.token.headings.case": "Heading letters",
  "theme.token.headings.case.normal": "As written",
  "theme.token.headings.case.uppercase": "Capitals",
  "theme.token.headings.case.small-caps": "Small capitals",
  "theme.token.headings.tracking": "Heading letter spacing",
  "theme.token.headings.tracking.tight": "Tight",
  "theme.token.headings.tracking.normal": "Normal",
  "theme.token.headings.tracking.wide": "Wide",
  "theme.token.buttons.shape": "Button shape",
  "theme.token.buttons.shape.square": "Square",
  "theme.token.buttons.shape.rounded": "Rounded",
  "theme.token.buttons.shape.pill": "Pill",
  "theme.token.buttons.size": "Button size",
  "theme.token.buttons.size.s": "Small",
  "theme.token.buttons.size.m": "Medium",
  "theme.token.buttons.size.l": "Large",
  "theme.token.buttons.style": "Button style",
  "theme.token.buttons.style.filled": "Filled",
  "theme.token.buttons.style.outline": "Outline",
  "theme.token.buttons.style.ghost": "Text only",
  "theme.token.links.underline": "Underline links",
  "theme.token.links.underline.always": "Always",
  "theme.token.links.underline.hover": "On hover only",
  "theme.token.radius.box": "Corners of boxes and cards",
  "theme.token.radius.box.none": "Square",
  "theme.token.radius.box.s": "Slight",
  "theme.token.radius.box.m": "Medium",
  "theme.token.radius.box.l": "Large",
  "theme.token.radius.box.xl": "Extra large",
  "theme.token.radius.box.full": "Round",
  "theme.token.radius.field": "Corners of buttons and fields",
  "theme.token.radius.field.none": "Square",
  "theme.token.radius.field.s": "Slight",
  "theme.token.radius.field.m": "Medium",
  "theme.token.radius.field.l": "Large",
  "theme.token.radius.field.xl": "Extra large",
  "theme.token.radius.field.full": "Round",
  "theme.token.radius.selector": "Corners of checkboxes and badges",
  "theme.token.radius.selector.none": "Square",
  "theme.token.radius.selector.s": "Slight",
  "theme.token.radius.selector.m": "Medium",
  "theme.token.radius.selector.l": "Large",
  "theme.token.radius.selector.xl": "Extra large",
  "theme.token.radius.selector.full": "Round",
  "theme.token.images.corners": "Image corners",
  "theme.token.images.corners.square": "Square",
  "theme.token.images.corners.rounded": "Rounded",
  "theme.token.images.corners.soft": "Soft",
  "theme.token.cards.style": "Card style",
  "theme.token.cards.style.flat": "Flat",
  "theme.token.cards.style.outlined": "Outlined",
  "theme.token.cards.style.raised": "Raised",
  "theme.token.sections.rhythm": "Section backgrounds",
  "theme.token.sections.rhythm.plain": "All the same",
  "theme.token.sections.rhythm.alternating": "Alternating",
  "theme.token.spacing": "Room around things",
  "theme.token.spacing.compact": "Compact",
  "theme.token.spacing.normal": "Normal",
  "theme.token.spacing.roomy": "Roomy",
  // The site's movement (MO-1, 5.44): absent is Off.
  "theme.token.animations": "Animations",
  "theme.token.animations.help":
    "How sections move in as visitors scroll to them. A section's own Entrance animation wins.",
  "theme.token.animations.off": "Off",
  "theme.token.animations.subtle": "Subtle",
  "theme.token.animations.lively": "Lively",
  "theme.token.shadow": "Shadows",
  "theme.token.shadow.none": "None",
  "theme.token.shadow.soft": "Soft",
  "theme.token.shadow.strong": "Strong",
  "theme.token.shadow.hard": "Hard",
  "theme.token.shadow.help":
    "Hard is solid, with no blur. Raised and outlined cards get an outline in the text's colour too.",
  "theme.token.border": "Border width",
  "theme.token.border.thin": "Thin",
  "theme.token.border.thick": "Thick",
  "theme.token.effects.depth": "Depth on buttons and fields",
  "theme.token.effects.noise": "Grain on surfaces",

  // Theme Studio (2.3b, F-DS-7): the theme in full, in a large dialog.
  "theme.studio.open": "Open Theme Studio",
  "theme.studio.command": "Theme Studio…",
  "theme.studio.title": "Theme Studio",
  "theme.studio.description":
    "The site's theme in full. Each change applies to every page, and is one step you can undo.",
  "theme.studio.sections": "Theme Studio sections",
  "theme.studio.section.themes": "Themes",
  "theme.studio.section.colors": "Colours",
  // Your colours (TC-1b, #1218): the business's own, beside the theme's.
  "theme.studio.own.title": "Your colours",
  "theme.studio.own.about":
    "Your business's own colours, beside the theme's. Use them in any colour field, with their shades.",
  "theme.studio.own.none":
    "Add your business's own colours, to use in any colour field beside the theme's.",
  "theme.studio.own.full.one":
    "A theme can have {count} colour of your own. Delete it to add another.",
  "theme.studio.own.full.other":
    "A theme can have {count} colours of your own. Delete one to add another.",
  "theme.studio.own.add": "Add a Colour",
  // Why Add a Colour is off (#2187).
  "theme.studio.own.add.full": "Your colours are full: delete one to make room first.",
  "theme.studio.own.newName": "Colour {n}",
  "theme.studio.own.search": "Find a colour by name",
  "theme.studio.own.noMatch": "No colour has that name. Try another, or clear the search.",
  "theme.studio.own.colour": "{name}: its colour",
  "theme.studio.own.name": "{name}: its name",
  "theme.studio.own.delete": "Delete “{name}”",
  "theme.studio.own.deleteTitle": "Delete “{name}”?",
  "theme.studio.own.used.one": "It's used once on your site. What should it become?",
  "theme.studio.own.used.other": "It's used {count} times on your site. What should it become?",
  "theme.studio.own.replaceWith": "Another of your colours:",
  "theme.studio.own.replace": "Use That Colour",
  "theme.studio.own.keep": "Keep Each as It Looks",
  "theme.studio.own.cancel": "Cancel",
  // A colour of theirs hard to read as text on a surface: worth knowing, not wrong, since a pale
  // colour kept for backgrounds is fine until it's text.
  "theme.studio.own.hardToRead":
    "As text, hard to read on {background}: {ratio}:1, needs {needed}:1",
  // Colours outside your theme (5.32, TC-4): every one-off the site uses, and where.
  "theme.studio.oneOff.title": "Colours outside your theme",
  "theme.studio.oneOff.about":
    "Colours your site uses that aren't in your theme: they stay the same when you change it. Add one to your colours to change it everywhere at once, or use the nearest of your colours instead.",
  "theme.studio.oneOff.none": "Your site uses only your theme's colours.",
  "theme.studio.oneOff.uses.one": "Used once",
  "theme.studio.oneOff.uses.other": "Used {count} times",
  "theme.studio.oneOff.where": "Where {hex} is used",
  "theme.studio.oneOff.whereSimple": "Where this colour is used",
  "theme.studio.oneOff.show": "Show {where} on the page",
  // A use that can't be shown: in a shared section placed on no page, or a design with no posts.
  "theme.studio.oneOff.notShown": "(not on any page)",
  "theme.studio.oneOff.add": "Add to Your Colours…",
  "theme.studio.oneOff.nearest": "Use “{name}” Instead",
  "theme.studio.oneOff.nearestLabel":
    "Use “{name}” Instead, the nearest of your colours, everywhere {hex} is used",
  "theme.studio.oneOff.nearestLabelSimple":
    "Use “{name}” Instead, the nearest of your colours, everywhere this colour is used",
  "theme.studio.own.hardToReadReversed":
    "As text, hard to read on {background} in reversed sections: {ratio}:1, needs {needed}:1",
  "theme.studio.section.text": "Text",
  "theme.studio.section.styles": "Styles",
  // The glossary's words for them, never "Components" (UR-8, #1748).
  "theme.studio.section.components": "Sections and elements",
  // The kind list beside the tabs, for a screen reader: not the tab's own name (#1748).
  "theme.components.kinds": "Section or element to style",
  "theme.components.sections": "Sections",
  "theme.components.otherElements": "Other elements",
  "theme.components.perDevice":
    "Set per device: a change here changes Desktop's, and Tablet and Mobile keep theirs.",
  "theme.components.card": "Card",
  "theme.components.cardHelp": "The cards in Features, Stats, Team and Testimonials.",
  "theme.components.help":
    "How every {item} looks, unless one has its own Appearance. A change here restyles every {item} on the site.",
  "theme.components.preview": "{item}, as it looks in this theme",
  "theme.components.buttons": "Every button",
  "theme.components.look": "Look for every {item}",
  "theme.components.reset": "Reset {item} to Default",
  /** What the reset does, as its tooltip (#1517): the look only, not what Style This… set. */
  "theme.components.resetHelp":
    "Every {item} takes the theme's colours, text and styles again. One styled with Style This… keeps its style.",
  /** A kind in the list whose look is changed (#1517). */
  "theme.components.kindChanged": "{item} (changed)",
  "theme.components.none": "Each {item} uses the theme's defaults already.",
  "theme.look.confirm": "Change How Every {item} Looks?",
  "theme.look.confirm.one": "This restyles the one on the site that has no look of its own.",
  "theme.look.confirm.other":
    "This restyles the {count} on the site that have no look of their own.",
  "theme.look.confirmButton": "Change Look",
  // A theme change cancelled at its question, for a name or before every page changes (#614).
  "theme.notChanged": "Not changed",
  "theme.studio.current": "In use",
  "theme.studio.cardHeading": "Welcome",
  "theme.studio.cardText": "Fresh bread every morning, from seven.",
  "theme.studio.cardButton": "Visit us",
  "theme.studio.cardReversed": "Reversed section",
  "theme.studio.page": "Page",
  "theme.studio.reversed": "Reversed sections",
  // names: a colour's role, the app's own word (Accent)
  "theme.studio.shades": "Shades of {name}",
  "theme.studio.shade": "{name} {step}",
  "theme.studio.size": "Size",
  "theme.studio.weight": "Weight",
  "theme.studio.leading": "Line height",
  // A row of the Theme tab's Weight and line height: {style} is Heading 1, Body text…
  "theme.textPart.weight": "{style} weight",
  "theme.textPart.leading": "{style} line height",
  "theme.studio.weight.300": "Light",
  "theme.studio.weight.400": "Regular",
  "theme.studio.weight.500": "Medium",
  "theme.studio.weight.600": "Semibold",
  "theme.studio.weight.700": "Bold",
  "theme.studio.weight.800": "Extra bold",
  "theme.studio.leading.tight": "Tight",
  "theme.studio.leading.normal": "Normal",
  "theme.studio.leading.relaxed": "Relaxed",
  // The sample sentence round a link, one message so a language can put the link where it falls (#1754).
  "theme.studio.sample": "See {link} before you visit.",
  "theme.studio.linkText": "our opening times",

  // A palette from an image (2.3b, PG-2): brand colours proposed from a logo or photo in Media.
  "theme.image.title": "Colours from an image",
  "theme.image.choose": "Colours from an Image…",
  "theme.image.hint": "Choose your logo or an image, and see the brand colours it suggests.",
  "theme.image.pickerTitle": "Choose an Image",
  "theme.image.pickerDescription":
    "Double-click an image, or press Enter, to see the colours it suggests. It stays on this computer.",
  "theme.image.noImages": "Add your logo or an image to Media first.",
  "theme.image.proposal": "Colours from “{name}”",
  "theme.image.noColours": "That image has no colours to suggest: it's all clear.",
  "theme.image.unreadable": "That image couldn't be read. Try another.",
  "theme.image.use": "Use These Colours",
  "theme.image.dismiss": "Not Now",
  "theme.changed.image.one": "Colours from “{name}” used on 1 page",
  "theme.changed.image.other": "Colours from “{name}” used on {count} pages",
  // The nearest of the person's colours used for a one-off everywhere (TC-4, #1222).
  "theme.changed.oneOffToNearest.one": "“{name}” used in place of {hex} on 1 page",
  "theme.changed.oneOffToNearest.other": "“{name}” used in place of {hex} on {count} pages",
  // Simple mode's, with no hex (UI rules §8.3, #1738).
  "theme.changed.oneOffToNearestSimple.one":
    "“{name}” used in place of a colour outside your theme on 1 page",
  "theme.changed.oneOffToNearestSimple.other":
    "“{name}” used in place of a colour outside your theme on {count} pages",

  // Undo steps (D2): one per change, named for what changed.
  "theme.history.preset": "Changed theme to “{name}”",
  "theme.history.color.brand": "Changed brand colour",
  "theme.history.color.accent": "Changed accent colour",
  "theme.history.color.secondAccent": "Changed second accent colour",
  "theme.history.color.surface": "Changed surface colour",
  "theme.history.color.text": "Changed text colour",
  "theme.history.fonts": "Changed fonts",
  "theme.history.textSize": "Changed text size for {style}",
  "theme.history.textScale": "Changed text size",
  "theme.history.textStyle": "Changed text style for {style}",
  // names: a colour's role, the app's own word (Accent)
  "theme.history.color": "Changed {name} colour",
  // names: a colour's role, the app's own word (Accent)
  "theme.history.colorReversed": "Changed {name} colour in reversed sections",
  // Your colours (TC-1b, #1218): each add, rename, change and delete one step.
  "theme.history.ownAdded": "Added colour “{name}”",
  // A one-off colour made one of the person's colours, every use of it with it (TC-3, #1221).
  "theme.history.ownFromOneOff": "Made “{name}” one of your colours",
  // Every use of a one-off given the nearest of the person's colours (TC-4, #1222). No hex: a
  // step's label is kept, so it can't follow the editor's level, and Simple mode shows no codes
  // (UI rules §8.3, #1738).
  "theme.history.oneOffToNearest": "Used “{name}” in place of a colour outside your theme",
  "theme.history.ownRenamed": "Renamed colour “{from}” to “{name}”",
  "theme.history.ownChanged": "Changed colour “{name}”",
  "theme.history.ownDeleted": "Deleted colour “{name}”",
  "theme.history.image": "Changed brand colours from “{name}”",
  "theme.history.headings": "Changed heading style",
  "theme.history.buttons": "Changed button style",
  "theme.history.links": "Changed link style",
  "theme.history.radius": "Changed corner style",
  "theme.history.images": "Changed image corners",
  "theme.history.cards": "Changed card style",
  "theme.history.sections": "Changed section rhythm",
  "theme.history.spacing": "Changed spacing",
  "theme.history.shadow": "Changed shadows",
  "theme.history.border": "Changed border width",
  "theme.history.effects": "Changed effects",
  "theme.history.animations": "Changed animations",
  "theme.history.look": "Changed the theme's look for {item}",
  "theme.history.lookReset": "Reset the theme's look for {item}",
  "theme.history.created": "Created theme “{name}”",
  "theme.history.renamed": "Renamed theme to “{name}”",

  // Your own themes (2.23, PH2-17): built-in themes are read-only, so the first change to one
  // saves the person's own version, without asking, under a name they can change in Theme Studio
  // (LF-15); numbered when they have one by that name already.
  "theme.own.name": "Theme name",
  "theme.own.defaultName": "{name} (yours)",
  "theme.own.defaultNameNumbered": "{name} (yours, {number})",
  "theme.own.mine": "My themes",
  "theme.own.builtIn": "Built-in themes",
  "theme.own.none": "Themes you create are listed here. Start one with New Theme…",
  // The list on this computer couldn't be read (#3162): in place of the line above, which would say
  // they have none.
  "theme.own.unread": "{appName} couldn't read your own themes, so some may be missing here.",
  // The file they're in is damaged (#3165), which trying again wouldn't mend; the site's own theme
  // may be listed below it all the same.
  "theme.own.damaged":
    "The themes you've saved can't be read. {appName} keeps the file they're in, and starts a new list when you save a theme.",
  // Once a theme has been saved, which can be by itself, as the site's own theme changes.
  "theme.own.newList":
    "Your earlier themes can't be read, so {appName} started a new list. It kept the file they were in.",
  "theme.own.new": "New Theme…",
  "theme.own.newTitle": "New Theme",
  "theme.own.newDescription":
    "Start from a built-in theme or the site's theme, then change it as you like.",
  "theme.own.startFrom": "Start from",
  "theme.own.siteTheme": "The site's theme ({name})",
  // names: is the new name, which the person then edits
  "theme.own.newName": "{name} copy",
  "theme.own.create": "Create Theme",
  "theme.own.rename": "Rename “{name}”…",
  "theme.own.renameTitle": "Rename Theme",
  "theme.own.renameButton": "Rename",
  "theme.own.delete": "Delete “{name}”…",
  "theme.own.deleteTitle": "Delete the Theme “{name}”?",
  "theme.own.deleteDescription": "It's deleted from My themes on this computer.",
  "theme.own.deleteInUse":
    "It's removed from My themes on this computer. This site keeps its copy, so it looks the same.",
  "theme.own.deleteButton": "Delete Theme",
  "theme.own.full":
    "My themes is full, so this theme is kept in the site only: delete a theme you don't need to make room.",
  "theme.own.keepFailed":
    "The theme “{name}” couldn't be saved in My themes. The site keeps it, and {appName} tries again with your next change.",
  // Renaming one the open site doesn't use (#3162): said in the dialog, with the name still there.
  "theme.own.renameFailed": "{appName} couldn't rename the theme in My themes. Try again.",
  // The theme isn't in My themes any more, and there's no room to put it back.
  "theme.own.renameFull":
    "My themes is full, so the theme couldn't be renamed: delete a theme you don't need to make room.",
  "theme.own.removeFailed": "The theme couldn't be removed from My themes. Try again.",
  // Style this ‹kind›… (3.13a, CT-2): the selected item's Appearance, previewed, and where it applies.
  "style.command": "Style This {item}…",
  // The selected item, named so when it has no kind to name.
  "style.item": "item",
  "style.command.any": "Style This…",
  // Why Style This… and Apply Look are off (#1801): the shared Header or Footer, which has its own
  // Style tab; a part of one (its menu, a Footer column), which takes the Header's or Footer's.
  "style.command.inShared": "Part of the shared {region}: style it in the Edit panel's Style tab.",
  "style.command.inSharedPart": "Part of the shared {region}: select the {region} to style it.",
  // A child item on a page (a List item, an FAQ's Question), styled through what holds it (#1815).
  "style.command.inParent": "Inside the {parent}: style the {parent} instead.",
  // Style This and Apply Look on what has no look of its own, inside nothing that has one (#2187).
  "style.command.none": "This has no style of its own: select a section or element that has one.",
  "style.title": "Style This {item}",
  "style.tabs": "What to show",
  "style.description":
    "Changes show on the page as you make them. Choose where they apply, then select Apply.",
  "style.preview": "Preview",
  // Under Style This…'s previews when they fill in contact details the site hasn't set (#1772),
  // naming them (#1785): "Sample phone number and email address: add yours in Site Settings ›
  // Contact & hours". {section} is Site Settings' tab for them (site.settings.section.contact).
  "style.preview.sample": "Sample {details}: add yours in Site Settings › {section}",
  "style.preview.sample.contact.businessName": "business name",
  "style.preview.sample.contact.phone": "phone number",
  "style.preview.sample.contact.email": "email address",
  "style.preview.sample.contact.address": "address",
  // In place of a preview of an item that shows nothing, when the canvas has no words for why.
  "style.preview.nothing": "Nothing to show yet",
  "style.scope": "Where it applies",
  "style.scope.this": "This {item} only",
  "style.scope.page": "Every {item} on this page",
  "style.scope.site": "Every {item} on the site",
  "style.scope.theme": "Make it the theme's look for {item}",
  "style.scope.noOthers": "No others",
  "style.scope.others.one": "1 other",
  "style.scope.others.other": "{count} others",
  // Where it applies, on one line until Change opens the choices (H3).
  "style.scope.summary.this": "Applies to: This {item} only",
  "style.scope.summary.page": "Applies to: Every {item} on this page",
  "style.scope.summary.site": "Applies to: Every {item} on the site",
  "style.scope.summary.theme": "Applies to: The theme's look for {item}",
  "style.scope.change": "Change",
  "style.scope.theme.hint":
    "Every {item} without a look of its own follows the theme, on every page.",
  "style.apply": "Apply",
  "style.cancel": "Cancel",
  // Why Apply and Cancel are off for a moment (#2187).
  "style.applying": "Applying the style: wait for it to finish.",
  "style.history.this": "Styled {item}",
  "style.history.page": "Styled every {item} on this page",
  "style.history.site": "Styled every {item} on the site",
  "style.history.theme": "Made the theme's look for {item}",
  // Theme Studio's and Style this ‹kind›…'s frame: the controls, the preview beside them (CT-11, H3).
  "styling.resizePreview": "Resize the preview",
  "styling.previewOn": "Preview on {device}",
  // The switch between Desktop and Mobile in a short dialog's preview (H3).
  "styling.device": "Preview",
  "theme.studio.samplePage": "A sample page in your theme",
} as const;
