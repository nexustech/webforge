/**
 * Site components: what several families share. Field names every kind of component uses, the
 * spacing and colour choices, and the starter page's text.
 */
export const shared = {
  "category.text": "Text",
  "field.text": "Text",
  "field.title": "Title",
  // The words quoted: a testimonial's and a Quote's.
  "field.quote": "Quote",
  // A section's text under its title that can be left out (#2966), as the Header's button can. The
  // text itself is edited on the page, so only AI apps read its help.
  "field.showText": "Text under the title",
  "field.showText.help": "A line or two under the title. Click it on the page to change its words.",
  "field.showText.textHelp":
    "Drawn only while Text under the title is on: to show a text, set both.",
  // A section's colours (2.4, F-DS-3): the page's, or the theme's light and dark ones swapped.
  "field.sectionColors": "Colours",
  "field.sectionColors.page": "Page colours",
  "field.sectionColors.inverse": "Reversed",
  "field.sectionColors.help":
    "Reversed swaps the theme's light and dark colours: a dark band on a light page, a light one on a dark page.",
  // How wide a section's content is at most (3.21, PF-4), or the Header's or Footer's (HF-10); its
  // background still spans the page. It doesn't say "section": the Header and Footer have it too.
  "field.contentWidth": "Content width",
  "field.contentWidth.help":
    "How wide the content inside can be. Its background still goes across the page.",
  "field.contentWidth.narrow": "Narrow",
  "field.contentWidth.medium": "Medium",
  "field.contentWidth.wide": "Wide",
  "field.contentWidth.full": "Full",
  // Plain names for padding and margin (F23, #1180), the CSS names in their help.
  "field.padding": "Space inside",
  "field.padding.help": "Space between the section's edges and its content (padding)",
  "field.margin": "Space outside",
  "field.margin.help": "Space above and below it (margin)",
  // How a section or element moves in as visitors scroll to it (2.12, F-DS-5), and after how long.
  "field.entrance": "Entrance animation",
  "field.entrance.help":
    "Plays once as visitors scroll to it. Visitors who prefer less motion never see it move.",
  // A section's entrance (5.44, MO-1): first, the site's Animations setting (Off, Subtle or Lively),
  // which an unset one follows; None then stays still whatever it says. A site made from a template
  // or an example starts on Subtle, Blank and older sites Off (MO-2, 5.47). The setting is the Theme
  // tab's Animations row (5.46), which the help line points to.
  "field.entrance.theme": "Same as theme",
  "field.entrance.sectionHelp":
    "Same as theme follows the Theme tab's Animations, except inside another section. None never moves, and nothing moves for visitors who prefer less motion.",
  "field.entrance.none": "None",
  "field.entrance.fade": "Fade in",
  "field.entrance.slideUp": "Slide up",
  "field.entrance.slideLeft": "Slide in from the left",
  "field.entrance.slideRight": "Slide in from the right",
  "field.entrance.zoom": "Zoom in",
  "field.entranceDelay": "Delay",
  "field.entranceDelay.none": "None",
  "field.entranceDelay.short": "Short",
  "field.entranceDelay.medium": "Medium",
  "field.entranceDelay.long": "Long",
  // A frame round a screenshot (#1636): an Image's, a Hero's, and one for all of Features' rows.
  "field.frame": "Frame",
  "field.frame.help":
    "Draws a browser window or a phone round a screenshot. A tall screenshot shows its top, or its focal point if it has one. For Phone, use a screenshot from a phone.",
  "field.frame.none": "None",
  "field.frame.browser": "Browser window",
  "field.frame.phone": "Phone",
  // A section's background image and the overlay that keeps its text readable (2.26, ST-5).
  "field.backgroundImage": "Background image",
  "field.backgroundImage.help":
    "Shown behind the section, cut to fit with its focal point in view. Choose an overlay to keep the text readable.",
  "field.overlay": "Overlay",
  "field.overlay.help":
    "A layer of colour over the background image, so the text on it is easier to read.",
  "field.overlay.0": "None",
  "field.overlay.20": "Light",
  "field.overlay.40": "Medium",
  "field.overlay.60": "Strong",
  // A Hero's overlay saved before it had a choice: 70%, between Strong and Very strong (HH-3).
  "field.overlay.70": "As before",
  "field.overlay.80": "Very strong",
  "field.overlay.lowContrast":
    "The text may be hard to read on some images: its contrast can fall to {ratio}:1, below the {required}:1 most people need. Choose a stronger overlay.",
  // Simple mode's words for it, with no ratio (UI rules §8.3, #1738).
  "field.overlay.lowContrastSimple":
    "The text may be hard to read on some images. Choose a stronger overlay.",
  "field.overlayColor": "Overlay colour",
  "field.overlayColor.base": "Page background",
  "field.overlayColor.neutral": "Neutral",
  // What a button (and later a card) does under the pointer (2.12, F-DS-5).
  // A section's cards each in the next of the theme's three colours (#1571), and a List's tags (#1574).
  "field.cardColors": "Card colours",
  "field.cardColors.help":
    "Take turns gives each card the next of the theme's three colours: Brand, Accent and Second accent. A fourth starts with Brand again.",
  "field.cardColors.same": "Same",
  "field.cardColors.turns": "Take turns",
  "field.hoverEffect": "When hovered",
  "field.cardHoverEffect": "Cards when hovered",
  "field.hoverEffect.tiltHelp": "Tilt turns it a little, or straightens it if it's already tilted.",
  "field.hoverEffect.none": "None",
  "field.hoverEffect.lift": "Lift",
  "field.hoverEffect.grow": "Grow",
  "field.hoverEffect.tilt": "Tilt",
  "field.hoverEffect.liftShadow": "Lift and shadow",
  "field.hoverEffect.shadow": "Shadow",
  "field.hoverEffect.darken": "Darken",
  "field.hoverEffect.underline": "Underline",
  // How long a hover effect takes, and how it moves (2.28, ST-7).
  "field.hoverSpeed": "Speed",
  "field.hoverSpeed.fast": "Fast",
  "field.hoverSpeed.medium": "Medium",
  "field.hoverSpeed.slow": "Slow",
  "field.hoverEasing": "Movement",
  "field.hoverEasing.smooth": "Smooth",
  "field.hoverEasing.gentle": "Gentle stop",
  "field.hoverEasing.springy": "Springy",
  "field.hoverTiming.unavailable":
    "Nothing to time yet: choose an effect when hovered, other than Underline, first.",
  // A component's layout variants (2.5): "Image on the left", "Three columns".
  "field.variant": "Layout",
  "field.side.top": "Top",
  "field.side.right": "Right",
  "field.side.bottom": "Bottom",
  "field.side.left": "Left",
  "field.spacing.none": "None",
  "field.spacing.s": "S",
  "field.spacing.m": "M",
  "field.spacing.l": "L",
  "field.spacing.xl": "XL",
  "field.color": "Colour",
  "field.color.default": "Text colour",
  // An Icon's (#3009): Brand, or the text's colour on a Background that isn't one of the page's.
  "field.color.theme": "Same as theme",
  "field.color.primary": "Primary",
  "field.color.secondary": "Secondary",
  "field.color.accent": "Accent",
  // The theme's colour roles, by their glossary names (UX-25).
  "colour.role.brand": "Brand",
  "colour.role.accent": "Accent",
  "colour.role.secondAccent": "Second accent",
  "colour.role.surface": "Surface",
  "colour.role.text": "Text",
  "colour.custom": "Another colour…",
  "colour.customHex": "Another colour",
  "colour.darker": "Use a darker shade",
  "colour.lighter": "Use a lighter shade",
  "colour.hexCode": "hex code",
  // A one-off made one of the person's colours (TC-3, #1221): offered once it's used twice.
  "colour.addToColours": "Add to Your Colours…",
  "colour.addUsed.one":
    "This colour is used {count} time on your site. Add it to your colours to use it by name, and change it everywhere at once.",
  "colour.addUsed.other":
    "This colour is used {count} times on your site. Add it to your colours to use it by name, and change it everywhere at once.",
  "colour.addAbout":
    "Add this colour to your colours to use it by name, and change it everywhere at once.",
  "colour.addName": "Name",
  "colour.addConfirm": "Add to Your Colours",
  // Why Add to Your Colours is off, with no name typed (#1677).
  "colour.addConfirm.noName": "No name yet: type one first.",
  // Off for a moment while it adds (#2187).
  "colour.addConfirm.adding": "Adding the colour: wait for it to be added.",
  "colour.addLater": "Not Now",
  "colour.addFull":
    "Your colours are full. Delete one in the Theme tab or Theme Studio to make room for this one.",
  "colour.addTaken": "You already have a colour called “{name}”. Choose another name.",
  "colour.newName": "Colour {n}",
  "colour.offTheme": "Off the theme: changing the theme leaves this colour as it is.",
  // One of the person's own colours (TC-1a) a field uses that the theme no longer has: it draws
  // nothing until another colour is chosen.
  "colour.ownGone": "A colour no longer in your theme",
  "colour.yourColours": "Your colours",
  "colour.shade": "Shade",
  "colour.shadeStep": "Shade {step}",
  // A colour with its shade, in a sentence (CT-13): "Brand, shade 100".
  "colour.shadeOf": "{colour}, shade {step}",
  "colour.opacity": "Opacity",
  "colour.opacityStep": "{step}%",
  "field.color.lowContrast":
    "Hard to read on the page: contrast {ratio}:1, less than the {needed}:1 this text needs.",
  // An Icon's or Social links' colour (#670): graphics need 3:1 (WCAG 1.4.11).
  "field.color.lowContrastGraphic":
    "Hard to see on the page: contrast {ratio}:1, less than the {needed}:1 an icon or logo needs.",
  // Text on a gradient (CT-13): measured on the end where it's hardest to read, with a theme text
  // colour that reads on both when one does.
  "field.color.lowContrastGradient":
    "Hard to read on the gradient: contrast {ratio}:1 at one end, less than the {needed}:1 this text needs.",
  "field.color.lowContrastGradientSuggested":
    "Hard to read on the gradient: contrast {ratio}:1 at one end, less than the {needed}:1 this text needs. {colour} reads on both ends.",
  // The same four in Simple mode's words, with no ratio (UI rules §8.3, #1738).
  "field.color.lowContrastSimple": "Hard to read on the page.",
  "field.color.lowContrastGraphicSimple": "Hard to see on the page.",
  "field.color.lowContrastGradientSimple": "Hard to read on one end of the gradient.",
  "field.color.lowContrastGradientSuggestedSimple":
    "Hard to read on one end of the gradient. {colour} reads on both ends.",
  // The text on a Background, on a gradient or on the colour when hovered, under that field, and a
  // Text colour in the pale boxes it goes into (#2980): a question's, a card's.
  "field.color.textOn":
    "The text on it is hard to read: contrast {ratio}:1, less than the {needed}:1 it needs. Choose another colour for one of them.",
  "field.color.textOnSimple":
    "The text on it is hard to read. Choose another colour for one of them.",
  // An Icon there that follows it (#3009): a drawing, which needs less contrast than text.
  "field.color.iconOn":
    "The icon on it is hard to see: contrast {ratio}:1, less than the {needed}:1 it needs. Choose another colour for one of them.",
  "field.color.iconOnSimple":
    "The icon on it is hard to see. Choose another colour for one of them.",
  "field.color.iconHovered":
    "The icon is hard to see with the pointer on it: contrast {ratio}:1, less than the {needed}:1 it needs. Choose another colour.",
  "field.color.iconHoveredSimple":
    "The icon is hard to see with the pointer on it. Choose another colour.",
  "field.color.iconInBox":
    "Icons are hard to see in the boxes inside it: contrast {ratio}:1, less than the {needed}:1 they need. Choose another colour.",
  "field.color.iconInBoxSimple":
    "Icons are hard to see in the boxes inside it. Choose another colour.",
  "field.color.textOnGradient":
    "The text is hard to read on one end of the gradient: contrast {ratio}:1, less than the {needed}:1 it needs. Choose two colours that are closer to each other.",
  "field.color.textOnGradientSimple":
    "The text is hard to read on one end of the gradient. Choose two colours that are closer to each other.",
  "field.color.textOnGradientSuggested":
    "The text is hard to read on one end of the gradient: contrast {ratio}:1, less than the {needed}:1 it needs. As the text's colour, {colour} reads on both ends.",
  "field.color.textOnGradientSuggestedSimple":
    "The text is hard to read on one end of the gradient. As the text's colour, {colour} reads on both ends.",
  "field.color.textHovered":
    "The text is hard to read with the pointer on it: contrast {ratio}:1, less than the {needed}:1 it needs. Choose another colour.",
  "field.color.textHoveredSimple":
    "The text is hard to read with the pointer on it. Choose another colour.",
  // A section's title or subtitle with a colour of its own, on the section's when hovered (#3065).
  "field.color.titleHovered":
    "The title is hard to read with the pointer on the section: contrast {ratio}:1, less than the {needed}:1 it needs. Choose another colour.",
  "field.color.titleHoveredSimple":
    "The title is hard to read with the pointer on the section. Choose another colour.",
  "field.color.subtitleHovered":
    "The subtitle is hard to read with the pointer on the section: contrast {ratio}:1, less than the {needed}:1 it needs. Choose another colour.",
  "field.color.subtitleHoveredSimple":
    "The subtitle is hard to read with the pointer on the section. Choose another colour.",
  // Before a warning, or Site Check's words for one, that isn't about every device (#3031).
  "colour.only.phones": "On phones only.",
  "colour.only.tablets": "On tablets only.",
  "colour.only.phonesAndTablets": "On phones and tablets only.",
  "colour.only.computers": "On computers only.",
  "colour.only.computersAndPhones": "On computers and phones only.",
  "colour.only.computersAndTablets": "On computers and tablets only.",
  "field.color.textInBox":
    "Hard to read in the boxes inside it: contrast {ratio}:1, less than the {needed}:1 this text needs. Choose another colour.",
  "field.color.textInBoxSimple": "Hard to read in the boxes inside it. Choose another colour.",
  // The Appearance group on every section and element (2.22, ST-1): theme tokens only, per device.
  // "Same as theme" leaves the item as it draws itself.
  // The theme's three fonts (3.22, PF-5), by the Theme tab's names; one for every device.
  "field.look.font": "Font",
  "field.look.font.help": "The theme's fonts, chosen in the Theme tab.",
  "field.look.font.default": "Default",
  "field.look.font.heading": "Headings",
  "field.look.font.body": "Body text",
  "field.look.font.accent": "Accent",
  "field.look.size": "Text size",
  "field.look.size.default": "Same as theme",
  "field.look.size.small": "Small",
  "field.look.size.body": "Body",
  "field.look.size.h6": "Heading 6",
  "field.look.size.h5": "Heading 5",
  "field.look.size.h4": "Heading 4",
  "field.look.size.h3": "Heading 3",
  "field.look.size.h2": "Heading 2",
  "field.look.size.h1": "Heading 1",
  "field.look.weight": "Weight",
  "field.look.weight.default": "Same as theme",
  "field.look.weight.normal": "Regular",
  "field.look.weight.medium": "Medium",
  "field.look.weight.semibold": "Semibold",
  "field.look.weight.bold": "Bold",
  "field.look.italic": "Italic",
  "field.look.underline": "Underline",
  "field.look.case": "Letter case",
  "field.look.case.default": "Same as theme",
  "field.look.case.normal": "As typed",
  "field.look.case.uppercase": "CAPITALS",
  "field.look.case.lowercase": "lower case",
  "field.look.case.capitalize": "Each Word",
  "field.look.align": "Text alignment",
  "field.look.align.default": "Same as theme",
  "field.look.align.left": "Left",
  "field.look.align.centre": "Centre",
  "field.look.align.right": "Right",
  "field.look.color": "Text colour",
  "field.look.background": "Background",
  "field.look.borderColor": "Border colour",
  "field.look.colour.theme": "Same as theme",
  "field.look.colour.base-100": "Surface",
  "field.look.colour.base-200": "Surface, darker",
  "field.look.colour.base-300": "Surface, darkest",
  "field.look.colour.base-content": "Text",
  "field.look.colour.primary": "Brand",
  "field.look.colour.secondary": "Accent",
  "field.look.colour.accent": "Second accent",
  "field.look.colour.neutral": "Neutral",
  "field.look.corners": "Corners",
  "field.look.corners.default": "Same as theme",
  "field.look.corners.none": "Square",
  "field.look.corners.small": "Small",
  "field.look.corners.medium": "Medium",
  "field.look.corners.large": "Large",
  "field.look.corners.full": "Round",
  "field.look.border": "Border",
  "field.look.border.default": "Same as theme",
  "field.look.border.none": "None",
  "field.look.border.thin": "Thin",
  "field.look.border.thick": "Thick",
  // How an Image, a Button or an Icon sits at rest (#1572); *When hovered* has a Tilt too.
  "field.look.tilt": "Tilt",
  "field.look.tilt.help":
    "Sets it at a slight angle. With Tilt under When hovered, it straightens as the pointer moves over it.",
  "field.look.tilt.none": "None",
  "field.look.tilt.left": "A little left",
  "field.look.tilt.right": "A little right",
  "field.look.shadow": "Shadow",
  "field.look.shadow.default": "Same as theme",
  "field.look.shadow.none": "None",
  "field.look.shadow.small": "Small",
  "field.look.shadow.medium": "Medium",
  "field.look.shadow.large": "Large",
  "field.look.opacity": "Opacity",
  "field.look.opacity.default": "Same as theme",
  "field.look.opacity.100": "100%",
  "field.look.opacity.90": "90%",
  "field.look.opacity.75": "75%",
  "field.look.opacity.50": "50%",
  "field.look.opacity.25": "25%",
  // Style this ‹component›…'s deeper groups (3.13b, CT-2): in the dialog only, theme tokens only.
  "styleGroup.background": "Background",
  "styleGroup.border": "Border",
  "styleGroup.corners": "Corners",
  "styleGroup.shadow": "Shadow",
  "styleGroup.title": "Title",
  "styleGroup.spacing": "Spacing",
  "styleGroup.hover": "When hovered",
  "field.look.gradient": "Gradient",
  "field.look.gradient.default": "None",
  "field.look.gradient.toBottom": "Top to bottom",
  "field.look.gradient.toRight": "Left to right",
  "field.look.gradient.toBottomRight": "Diagonal, downwards",
  "field.look.gradient.toTopRight": "Diagonal, upwards",
  "field.look.gradientFrom": "Gradient starts with",
  "field.look.gradientTo": "Gradient ends with",
  // Over a background picture only (CT-14): how much of the picture the gradient covers.
  "field.look.gradientOpacity": "Gradient opacity",
  "field.look.gradientOpacity.help": "How much of the image shows through the gradient.",
  "field.look.borderTop": "Top border",
  "field.look.borderRight": "Right border",
  "field.look.borderBottom": "Bottom border",
  "field.look.borderLeft": "Left border",
  "field.look.borderStyle": "Line",
  "field.look.borderStyle.default": "Solid",
  "field.look.borderStyle.solid": "Solid",
  "field.look.borderStyle.dashed": "Dashed",
  "field.look.borderStyle.dotted": "Dotted",
  "field.look.cornerTopLeft": "Top left corner",
  "field.look.cornerTopRight": "Top right corner",
  "field.look.cornerBottomRight": "Bottom right corner",
  "field.look.cornerBottomLeft": "Bottom left corner",
  "field.look.shadowInner": "Inner shadow",
  "field.look.shadowInnerHint":
    "Draws the shadow inside the edges instead of below, at the Shadow's strength (medium when it's the theme's).",
  "field.look.titleColor": "Title colour",
  "field.look.subtitleSize": "Subtitle size",
  "field.look.subtitleWeight": "Subtitle weight",
  "field.look.subtitleCase": "Subtitle case",
  "field.look.subtitleColor": "Subtitle colour",
  "field.look.subtitleAlign": "Subtitle alignment",
  "field.look.padding": "Space inside",
  "field.look.padding.help": "Space between its edges and what's inside it (padding)",
  "field.look.spacing.default": "Same as theme",
  "field.look.hoverColor": "Background when hovered",
  // Where an element or a section's content sits across it.
  "field.alignment": "Alignment",
  "field.alignment.left": "Left",
  "field.alignment.centre": "Centre",
  "field.alignment.right": "Right",
  "field.buttonLabel": "Button text",
  "field.buttonLink": "Button link",
  "field.image": "Image",
  "field.caption": "Caption",
  "starter.heading": "Welcome to our business",
  "starter.text": "Tell visitors what you do and why they will love it.",
  "starter.notFoundHeading": "Sorry, this page doesn't exist",
  "starter.notFoundText":
    "It may have moved or been renamed. Use the menu above to find what you're looking for.",
} as const;
