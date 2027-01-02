---

id: styling
title: Styling
summary: Change how a section or element looks, and give the same look to others like it.
related: [edit-panel, themes, sections, elements]
updated: 2027-01-02
---

# Styling

Most of your site's look comes from its [theme](themes.md): change a colour or a font there and every page follows. When one section or element should look different, change it in the Edit panel's **Style** tab. Your choices still come from the theme's colours, sizes and corners, so the site stays consistent and changing the theme later still works.

## Appearance

The **Appearance** group, at the top of the Style tab, is on every section and element except the Header and Footer. The blank Section has no text options.

- **Text:**
  - **Font:** _Default_, or the theme's _Headings_, _Body text_ or _Accent_ font.
  - **Text size**, **Weight**, **Italic**, **Underline**.
  - **Letter case:** _As typed_, _CAPITALS_, _lower case_ or _Each Word_.
  - **Text alignment**.
- **Colour:** **Text colour** and **Background**.
- **Box:** **Corners**, **Border**, **Border colour** and **Shadow**, and **Space inside** (padding) on elements, which in Advanced mode also takes a size in px.
- **Opacity**.

_Same as theme_ means the item follows the theme. In a colour list it shows as a swatch with a line through it, so it can't be taken for white; _Another colour…_ shows a plus until you choose a colour of your own. Every option except Font can be [different on each device](edit-panel.md#different-on-each-device).

The items inside a section, such as a Feature, a Step, a Testimonial, a team member, a pricing plan or an FAQ question, have no Appearance group, and no **Style** on their bar. They take their look from their section and the theme, so the items in a section match:

- **For one section's items:** select the section and change its Style tab, or open **Style This…** for it. Its **Background** is behind the items, and sections of cards have **Cards when hovered** ([Hover effects](#hover-effects)). Its text settings change only its own title. In sections of cards, **Card colours** set to _Take turns_ gives each card the next of your theme's three colours (see [Sections](sections.md#cards-in-your-themes-colours)).
- **For every card on the site:** change **Card style** in the [theme](themes.md), or the Card look in Theme Studio's **Sections and elements**.

## Colours

Colour pickers list your theme's colours one to a row, each with its whole name, by their role: Brand, Accent, Second accent, Surface and Text, and Neutral for backgrounds. Under them, **Your colours** lists the [colours you've added to your theme](themes.md#your-colours), by their names. Some have lighter and darker **shades**, as your colours do, and you can make any colour see-through with **Opacity**. If it's the colour of text, an icon or a social logo and would be hard to read against what's behind it, the picker warns you, and in Advanced mode says by how much, such as 4.4:1 where the text needs 4.5:1. Icons and social logos need less contrast than text. On an image, such as a section's background image or a Hero's image behind its text, it can't tell, so check that yourself.

Choose **Another colour…** for a colour that isn't in your theme, in the [colour picker](themes.md#the-colour-picker). The picker also offers the other colours like this your site already uses, so you can use one again without typing its code. Such a colour is marked _off the theme_: it stays the same when you change the theme. When the picker warns that it would be hard to read, **Use a darker shade** (or **Use a lighter shade**) picks the nearest shade of it that reads well. To go back to the theme, choose one of its colours.

Once you use the same colour like this a second time, {appName} offers to **add it to your colours**. Give it a name and click **Add to Your Colours** (it waits for a name, and says so): it joins [your colours](themes.md#your-colours), and everything on your site that uses it now uses that colour, each at its own opacity, so changing it in the Theme tab or Theme Studio changes them all. In a section set to **Reversed**, your colours are made a little lighter or darker for text, icons and borders where they'd be hard to see, so a use there may change slightly once it's one of yours. A background or a gradient always shows the colour you chose. It's one step you can undo. **Not Now** leaves them as they are. You can add any such colour at any time with **Add to Your Colours…**, under it or in the colour picker.

When you choose a **Background** for a section or an element, its text changes to a colour that can be read on it, links included. On a lighter or darker shade, a colour of your own or a gradient, that's the theme's Text or Surface colour, or black or white where neither can be read. Outlined buttons, icons and ticks that would be Brand take the text's colour there too, and over a background image. An **Icon** element set to _Same as theme_, as a new one is, does so too; one you gave a colour keeps it. A filled button that would be lost, because its colour is the Background's or close to it, gets a thin line round it in the colour of its words, unless you give it a border of your own. Cards, form fields and other boxes inside keep the page's text colour. A **Text colour** you choose yourself always wins. A visitor who moves through your site with the keyboard sees a ring round the button, image, field or question they're on, whatever is behind it; a link in a text has a line round it in the text's colour. On a Background you've made see-through, the text goes by what's really seen there: it changes only when it couldn't be read on that, so it may be dark over a pale section and light over a dark one, and it follows a section, or a box in one, whose Background changes when hovered. One thing to check, and choose other colours if it's hard to read: a gradient between a light colour and a dark one, as no colour can be read on both.

A colour row warns you when your text would be hard to read where it is: on the section's or the element's background, on a card or a question's box, on the second surface your theme gives every other section, or on what shows through a see-through Background. The **Background**, a gradient and the **Background when hovered** warn you too, when the text on them can't be read or an icon that takes its colour from them can't be seen, and a **Text colour** when it goes into a box inside, such as a question's, and can't be read there. A section's **Background when hovered** also warns you about a title or a subtitle with a colour of its own. Each colour is checked on computers, tablets and phones, except that phones never show a **Background when hovered**. A warning about the device you're looking at says what's wrong; one that's only on others says which first, such as _On phones only._ Switch to [that view](edit-panel.md#different-on-each-device) to see the text there and choose another colour for it. A shared section is checked on every page your visitors can see it on, so a row can warn you about a text that you can read on the page you have open. No row says anything over an image, whose colours vary.

A section's **Colours** option is _Page colours_ or _Reversed_. Reversed swaps the theme's light and dark colours, to make a dark band on a light page.

## Hover effects

**When hovered**, on buttons, Buy buttons, images and icons, sets what they do when a visitor points at them:

- _Lift_, _Grow_, _Tilt_, _Lift and shadow_, _Shadow_ or _Darken_, and _Underline_ on buttons. _Tilt_ turns it a little, or straightens it if it's already [tilted](#tilt).
- **Speed:** _Fast_, _Medium_ or _Slow_.
- **Movement:** _Smooth_, _Gentle stop_ or _Springy_.

**Speed** and **Movement** time the effect itself, and an image or icon's _Background when hovered_. A button's colours always change with a quick fade of their own.

Sections of cards (Features, Testimonials, Team and Pricing) have **Cards when hovered**. Nothing moves for visitors whose device asks for less motion.

## Tilt

**Tilt**, in the **Appearance** of a button, an image or an icon, sets it at a slight angle: _A little left_ or _A little right_. _None_ sets it straight, as it starts. It can differ on each device.

With _Tilt_ under **When hovered** too, it straightens as a visitor points at it. The other hover effects keep it tilted.

## Entrance animation

**Entrance animation** sets how an item appears as visitors scroll to it: _Fade in_, _Slide up_, _Slide in from the left_, _Slide in from the right_ or _Zoom in_. Add a **Delay** to make items appear one after another. It plays once, and never for visitors whose device asks for less motion.

A section's list starts with _Same as theme_, which is what a section shows until you choose: it follows the Theme tab's **Animations** (see [Animations](themes.md#animations)). _Off_ moves nothing, _Subtle_ fades sections in, and _Lively_ slides them up. A site made from a template or an example starts on _Subtle_. A Blank site starts _Off_, as does a site made before {appName} had the setting, so nothing moves there until you turn Animations on or choose an entrance yourself. A section's own choice always wins. _None_ keeps it still, even when the Animations are on; before there was an Animations setting, _None_ and an unset section were the same. On _Lively_, the cards of any section that moves in come in one after another, whichever entrance the section has: those of Features, Stats, Team and Testimonials in their _Cards_ layout, those of Testimonials' _Wall_, and Pricing's plans in either layout. A _Wall_'s cards fade in where they stand; the others slide up. Their other layouts move in with their section. If the section has a **Delay**, its cards wait for it too. Only the page's own sections follow the setting: a section inside a Section moves only with an entrance of its own, and without one, its cards move with the Section, all at once. What's already on screen when a page opens shows at once, without moving in. Elements don't follow the theme: an element moves only with an entrance of its own.

The page in the editor stays still while you work on it. Open **Preview** to see the sections move.

## Style this

**Style This…** opens the selected item's look in a window that fills {appName}'s window. Open it from:

- the button at the top of the Style tab;
- **Style** on the item's bar;
- the right-click menu, or **Edit › Style**.

It offers more than the Style tab: gradients, a border on each side, each corner's rounding, inner shadows, a background when hovered, and the look of a section's title. A section's background image is content, so you choose it in the Edit panel's **Content** tab; here you set the **Overlay** over it.

- **On the left**, the settings use the window's full height, in one column. Each group's name stays at the top while you scroll through its settings.
- **On the right**, previews show the item on Desktop and Mobile as you go, one above the other. A section is shown as it looks on a page, made smaller to fit. An element, such as a button or a divider, is shown at its own size, as it would be in a column as wide as the preview; a tall one, such as an image, is made smaller to fit. In a smaller window, one preview shows at a time: choose **Desktop** or **Mobile** above it.
- **Your images** show in the previews as on the page: a section's background image under its overlay, a Gallery's images or an Image on its own.
- **Your contact details** show in the previews as on the page, such as Contact buttons with your phone number. One you haven't added yet shows as a sample, and a line under the previews names it. An item with nothing to show yet, such as Social links before you add your profiles, has no preview: the line in its place says what to add, as the canvas does. Your site shows nothing in its place until you add yours in [Site Settings](site-settings.md) › **Contact & hours**.
- **Your blog posts** show in the previews as on the page. A **Latest posts** section shows your newest posts, drafts too. On a [post](blog.md), an element of the blog's design shows that post's own title, date, tags and share buttons. When the post has no date or tags for it to show, or your site has no web address for the share buttons, the line in the preview's place says what to add.
- **To give the previews more room**, drag the line between them and the settings, or select it and use the arrow keys.
- **At the bottom**, where it applies, **Cancel** and **Apply** are always in view.

If you undo a step from before it opened, such as with the **Undo** of a notice like _Deleted Heading_, the window closes: what you changed in it is undone with that step, as [Undo History](undo-and-history.md) undoes every step after the one you choose.

A colour picker here has its own **Done** and **Cancel**, which close only the picker. The window's **Cancel** and **Apply** are for everything you changed in it.

Once you've changed something, a click outside the window doesn't close it, and **Esc** or its **×** asks _Discard your changes?_ before taking them back: **Keep Editing** returns to the window, **Discard** puts the item back as it was. **Cancel** takes them back without asking.

### Gradients

A gradient blends one colour into another across the background. To add one, choose a direction in **Gradient** under **Background**. It starts as **Brand** to **Accent**; change either colour in **Gradient starts with** and **Gradient ends with**, which show once the gradient has a direction. Either end can be one of your colours. If you chose a colour before, it's kept. Choosing **None** turns the gradient off and keeps its colours, so choosing a direction again brings the same gradient back.

Like the other choices here, a gradient can differ by device: choosing a direction while viewing Mobile adds it on Mobile only.

On a section with a background image, or a Hero with **Image behind the text**, the gradient is drawn over the image. **Gradient opacity** (100%, 75%, 50% or 25%) sets how much of the image shows through; it starts at 50%.

Text on a gradient has to be easy to read at both ends. If a text colour is too faint at one end, its colour row says so and suggests a theme colour that reads on both, and Site Check lists it under **Colour contrast**.

The bar at the bottom says where your changes apply, such as **Applies to: This ‹item› only**. Click **Change** to choose another:

- **This ‹item› only**
- **Every ‹item› on this page**
- **Every ‹item› on the site**
- **Make it the theme's look for ‹item›:** every item of this kind without a look of its own follows it, on every page, now and later.

Each choice says how many other items it changes. Choosing one, or pressing Escape, closes the choices again. Click **Apply** to make the change; it's one step you can undo.

## Copy and paste a look

- **Copy Style** (Ctrl+Alt+C) and **Paste Style** (Ctrl+Alt+V) copy one item's Style settings onto another of the same kind.
- **Apply Look to Every ‹item› on This Page**, or **on the Site**, gives the selected item's look to every other item of its kind (**Apply Look to All Like It on This Page**, or **on the Site**, where the item has no kind's name to give), in the Header, the Footer, shared sections and a [blog](blog.md)'s design too. {appName} asks first when other pages would change, unless **Ask before changes that reach beyond this page** in [Settings](settings.md#interface) is off. The blog's design changes once, for every post.

These are on the right-click menu and in **Edit › Style**. On a Mac, use Cmd instead of Ctrl.
