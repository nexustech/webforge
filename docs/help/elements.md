---

id: elements
title: Elements
summary: Every element you can put inside a section, what it's for and what you can change.
components: [Heading, Text, List, ListItem, Image, Carousel, CarouselSlide, EmbedVideo, Button, Spacer, Divider, Icon, SocialLinks, Columns, Column, Tabs, Tab, EmbedMap, Form, FormField, BuyButton, Accordion, AccordionItem, Table, TableRow, Quote]
related: [sections, add-panel, edit-panel, media, links, forms, custom-code]
updated: 2027-01-01
---

# Elements

An **element** is anything inside a section: a heading, some text, an image, a button. Open the **Add** panel's **Elements** tab and click one to add it to the selected section, or drag it into a section. A page needs a section before it can hold elements.

The Elements tab groups them as below. Every element but the Spacer has a **Space outside** (margin), most have an **Entrance animation**, and all of them have the **Appearance** group in the Style tab (see [Styling](styling.md)).

## Text

### Heading

A title. **Size** is _Large_, _Medium_ or _Small_. The size also tells search engines and screen readers how important the heading is, so give each page one Large heading (or a Hero). A page with neither has its first section's title as its main heading. In the [Footer](header-and-footer.md), a heading's size sets only how big it looks, and a Large one is never the page's main heading.

### Text

Formatted text: paragraphs, bold, italic, links and lists. Click it on the page and type. See [Editing on the page](editing-on-the-page.md).

### List

A list of short items. **Style** is _Bullets_, _Numbers_, _No markers_ or _Tags_. Choose an **Icon instead of markers** to show the same icon before every item; Style is then _No markers_ or _Tags_.

**Tags** puts the items side by side in small rounded labels, such as "Vegan" or "Same-day repair", on as many lines as they need. They're to read, not to click: for something that goes somewhere, use a [Button](#button).

- **Tag colours:** _Same_ gives every tag a pale Brand, or an outline on a Background or an image. _Take turns_ gives each the next of Brand, Accent and Second accent, and a fourth starts with Brand again.
- To put tags that wrap in the middle, set the List's own **Align**, in **Appearance**.

### Quote

What one person said, such as a customer, or a line from a newspaper. Click the words on the page and type. **Who said it** goes under them, with **Where from** below it, such as a book, a newspaper or their job. **Where from** starts empty, so type it in the Edit panel. Leave either empty and your website shows nothing in its place. **Style** is _Line at the side_ or _Large quotation mark_.

For what several customers say, with an image and a star rating each, add the **Testimonials** section (see [Sections](sections.md)).

## Images and media

### Image

An image from [Media](media.md).

- **Width:** _Small_, _Medium_, _Large_ or _Full width_. In a [Footer column](header-and-footer.md), **Size** takes its place, and Shape's: _Small_, _Medium_ or _Large_, as high as the Header's logo.
- **Shape:** _Original_, _Square_, _Landscape (4:3)_, _Wide (16:9)_, _Portrait (3:4)_ or _Set height_. Every shape but Original cuts the image to fit, keeping its focal point in view. It never stretches the image.
- **Frame:** _None_, _Browser window_ or _Phone_, drawn round a screenshot of a website or an app. A frame sets the image's shape, so **Shape** can't be changed while there's one, and Height and Rounded corners are hidden.
  - _Browser window_ shows the image at its own shape. One that's taller than it is wide, such as a whole page's screenshot, is cut to a square.
  - _Phone_ is always as wide as a phone, so Width is hidden, and cuts the image to a phone's screen. Use a screenshot taken on a phone: a wide one shows only its middle.
  - A cut image shows its top, or its [focal point](media.md) if you've set one. **Open larger when clicked** shows the whole image, without its frame.
- **Height** (with _Set height_), **Caption**, **Alignment** and **Rounded corners**. A shadow from [Appearance](styling.md), one it has only when hovered too, follows the rounded corners, or the frame's, unless you choose **Corners** there too.
- **Tilt:** sets the image at a slight angle, its caption and frame too (see [Styling](styling.md#tilt)).
- **Image link:** where a click on the image goes, as a button's [link](links.md): a page, an email address, a phone number, a web address or a file. The image is the link, named by its alt text, so describe it: [Site Check](site-check.md) says when a linked image has none. An image in a Blog's design can't have one, as it would be every post's.
- **Open larger when clicked:** on your site, a click shows the whole image larger. An image with a link goes there instead, so this is hidden while it has one, and comes back as it was if you remove the link. In the editor a click still selects it.
- **Alt text here:** a description for this one place. Leave it empty to use the image's own alt text from Media. Choosing or pasting another image clears it, as it described the old image, and {appName} says so and asks you to describe the new one.

### Carousel

Slides that visitors move through, one at a time.

- **Layouts:** _Images_, _Testimonials_ or _Logos_. Each **Slide** has an image, a text and a name, and in _Testimonials_ a **Rating** too, shown as stars. If an AI chooses _Testimonials_ or writes the slides in it, their words and names are marked as [examples](editing-on-the-page.md#examples) for you to check. In _Images_, each image is as wide as the carousel and cut to a wide shape, around its focal point: in a section whose content width is _Full_, that's nearly the whole window.
- **Dots:** _Off_, _Above_ the slides (beside the arrows) or _Under_ them. They show visitors where they are, and a click on one goes there. Each stands for one slide; in _Logos_, for the logos in view together. In a section whose content width is _Full_, dots under the slides can start off the bottom of the screen, so _Above_ is the safer choice there.
- **Change by:** _Sliding_, or _Fading_ from one slide into the next in the same place. For visitors whose device asks for less motion, the slide changes at once. _Logos_ always slide.
- **Play automatically**, with **Next slide after** _5_, _7_ or _10 seconds_. The slides pause while a visitor points at or moves into them. They never play by themselves for visitors whose device asks for less motion.
- When every slide fits at once, as a few logos can, the arrows and dots don't show: there's nowhere to go.
- **Name for screen readers:** what the carousel shows, such as "Our work".
- In the editor the slides are shown one under another, so you can edit each. The arrows, the dots and the fade show in [Preview](preview.md) and on your website.

### Embed video

The [Video](sections.md#video) section's player as an element, to place beside other elements. Paste a YouTube or Vimeo address. Nothing loads until a visitor clicks to play, or accepts all in the cookie banner.

## Basic

### Button

A link that looks like a button.

- **Button text**, **Button link** (see [Links](links.md)) and an optional **Icon**.
- **Style:** _Theme's style_ (follows your theme's buttons), _Filled_, _Second colour_ or _Outline_. A style you choose yourself stays when you change the theme.
- **Size:** _Small_, _Medium_ or _Large_.
- **When hovered:** what it does under the pointer (see [Styling](styling.md#hover-effects)).
- **Tilt:** sets it at a slight angle (see [Styling](styling.md#tilt)).

### Booking button

A Button that reads "Book now". Paste the link to your booking page, from whichever booking service you use, into **Button link**. It's added by clicking it in the Add panel.

### Spacer

Empty room between elements. **Height** is _Small_ to _Extra large_, and can differ on each device.

### Divider

A line between elements, with optional **Text on the line**, such as "or".

### Icon

One icon. Choose it with **Choose an Icon…**, then set its **Size**, **Colour** and **Alignment**. Its colour starts as _Same as theme_: Brand, or the text's colour on a Background or an image where Brand could be hard to see. Any other colour you choose stays as it is wherever the icon goes. If the icon means something on its own, such as a phone icon used as a link, describe it in **Name for screen readers**. If it's only decoration, leave that empty. **Tilt** sets it at a slight angle (see [Styling](styling.md#tilt)).

### Social links

Icons linking to your social profiles. Add the profiles once, in [Site Settings › Social & sharing](site-settings.md#social--sharing); every Social links element shows them. Set **Size**, **Colour** and **Alignment** here.

## Layout

### Columns

Places elements side by side, in 1 to 4 **Columns**. Select it to see the **Add column** and **Remove last column** buttons. _Remove last column_ removes the last column and everything in it.

- **Column widths:** _Equal_, _First one wider_, _Last one wider_, _Middle one wider_ or _One under another_. Set it per device: _One under another_ on Mobile is usually what you want.
- **Space between columns:** _Small_, _Medium_ or _Large_.
- **Line up:** where the columns sit when one is taller than another: _Top_, _Middle_ or _Bottom_. Short text beside a tall image, lined up in the _Middle_, sits level with the middle of the image. With **Show column outlines** on, the outlines follow each column's own height.
- **Last column first:** draws the columns in the opposite order, on the devices you turn it on for. For two or three columns. Turned on for Mobile, an image in the right-hand column shows above its text on a phone. With _First one wider_, the wider column is still the one drawn first.
  - The order changes only on screen. Someone moving through the page with the Tab key, or listening with a screen reader, still meets the columns in the order they're in here, on every device: a web page has one order underneath for every screen size. Use it where the order makes no difference to the meaning, such as an image and its text. For steps that must be read in order, move the columns instead.
  - **Remove last column** removes the last column here, which on a device where it's turned on is the one drawn first.

### Tabs

Panels under labels, one shown at a time on your site. Each **Tab** has a **Label** and holds any elements. Visitors can use the arrow keys to move between tabs.

In the editor, and for visitors whose browser has scripts turned off, every panel is shown in turn under its label.

### Accordion

Items that open and close: each **Accordion item** has a **Title**, which visitors click or tap to show its **Text** under it, and click again to hide it. Use it for details most visitors can skip, such as delivery times or what to bring to a first visit. For questions and answers, the FAQ section does the same.

**To change an item's text,** click its title on the page and type in **Text**, under **Title** in the [Edit panel](edit-panel.md). In the editor, a click selects an item and doesn't open it. A text that's showing can be changed on the page too.

- **One open at a time:** opening an item closes the one that was open. Leave it off to let visitors open several.
- **Item open at first:** _The first item_ starts open, so visitors see that the others open too.
- **Icon** and **Icon side:** an arrow, or a plus that becomes a minus, after or before each title.

It needs no scripts, so it works for every visitor, and with the keyboard: Tab to an item's title, then Enter or Space opens it.

### Table

Prices, sizes or a timetable, in rows under column headings. Click a cell to change its text, or select the Table to edit its rows as a list.

- **Columns:** 2 to 6. Type each column's heading in **Heading 1**, **Heading 2** and so on. Leave **Heading 1** empty for a comparison: the first cell of each row then names its row, and on a phone it's shown as the title of that row's list.
- **Rows:** add, move or delete them in the Table's **Rows**, or select a **Table row** to change its cells. To move a row on the page, drag it by its edge to where it goes, use **Move up** or **Move down** on its bar, or move it in Layers. Dragging from its text selects the text instead.
- **Dropping the last column:** choose one fewer in **Columns**. Its heading and cells are hidden, not deleted: choose more columns again to get them back. To drop a column in the middle, move its text into the columns after it, then drop the last one.

On a phone, each row is shown as a list of headings and values, so visitors never scroll sideways. Screen readers read it as a table.

## Contact

### Embed map

The [Map](sections.md#map) section's map as an element. Type an address or use the one from Site Settings. It loads only when a visitor clicks it, or accepts all in the cookie banner.

### Form

A form you build yourself. It starts with name, email and message fields. Each **Form field** asks for one of these:

- _A line of text_
- _An email address_
- _A phone number_
- _A message_
- _A tick box_
- _A choice from a list_

Give each field a **Label**, and say whether it's **Required**. **What the form is for** names the form for screen readers.

The form sends to the form service in Site Settings, like the Contact form. See [Forms](forms.md).

## Shop

### Buy button

Sells one thing: an image, a price and a button to a payment page you've set up elsewhere.

- **Price:** type it as visitors should read it, with its currency: "£12" or "From €40".
- **Payment link:** the `https://` link from Stripe Payment Links, PayPal or your online shop. The payment happens there; {appName} never handles money.
- Without a payment link, or with one that doesn't start with `https://`, the button is turned off in the editor and left out of your site. [Site Check](site-check.md) lists each one, and won't publish a Buy button with no link.

## Advanced

### Custom Code

Your own HTML, for things like a booking widget a service gave you. It's only in the Add panel in Advanced mode. See [Custom Code](custom-code.md).

## An item that can't be shown

A site made or changed in a newer version of {appName} can hold a section or an element this version doesn't have. On the page it's a box saying this version can't show it, in its place, and in [Layers](layers.md) it's an **Item that can't be shown**. You can select it, move it or delete it, and undo that, but the Edit panel has nothing in it to edit. What it holds is kept in your site, as it was, so opening the site in the newer version shows it again.

It's left out of your website when you [preview](preview.md), [export](export.md) or [publish](publish.md). An export's list of things **worth a look** names each page with one, or says it's in the Header or Footer. [Site Check](site-check.md) lists it too, and so does the message that your site is live after you publish.

## A section or element made for your site

A site can hold sections and elements made for it alone, kept in its file with a name of their own. They're in the Add panel under **Made for your site**, the first group on each tab. The page shows one as it is, and draws it again as you change it in the Edit panel. You can select it, move it, duplicate it, delete it and undo that, like any other. Your website has it too when you [preview](preview.md), [export](export.md) or [publish](publish.md), as plain HTML.

### Adding one from a file

Someone who writes code, or an AI, can make a section or an element for you and send it as a file ending in `.tsx` or `.txt`.

1. Choose **Add from a File…** at the end of either tab of the [Add panel](add-panel.md), or in **Search Commands…**, and pick the file.
2. {appName} checks it. If something in it may not look or work as you expect, such as a form, which your website leaves out, you're told before you decide.
3. If you trust whoever made it, choose **Keep the Code and Add**. It's now in the Add panel, under **Made for your site**, ready to place on any page. **Cancel** leaves your site as it was.

**Keep the code only if you trust whoever made it.** {appName} runs it on this computer to draw it, sealed off from your files and the internet. Your visitors get the finished page, with none of this code.

If the file has mistakes, nothing is added and you see a list of them. **Copy the List** copies it, to send to whoever made the file. Most say which line of the code they're on, and which others have the same mistake.

### Asking an AI to make one

The [assistant](assistant.md), or an [AI app](ai-apps.md), can write a section or an element for you when none of {appName}'s own does what you ask, such as a price list with an image beside each dish. Say what it should show and what you'd like to change in it later.

- {appName} checks the code first, as it checks a file's. If the check finds mistakes, the AI is told what they are and can try again, up to three times.
- It joins the Add panel under **Made for your site**, and the AI can place it on a page. Making it is one step in [Undo History](undo-and-history.md).
- **Its code isn't kept until you say so.** A box stands where it would be, and it's left off your website: {appName} asks about it before you preview, export or publish. [Look at it first](#reviewing-what-an-ai-made), then keep it or discard it.
- Its starting words are the AI's. Those that are examples for you to replace, such as a made-up review, are marked when it's placed. [Site Check](site-check.md) lists them once you've kept its code.

An AI can change the code of one your site has, whoever made it. It changes on every page that has it, and {appName} asks you first if that's more than one, naming anything that would lose some of what you wrote. The rest of what's in it stays. If the code has changed since the AI read it, because you undid something or added a newer file, the AI's change isn't made. It's told to read the code again if that's found as it makes the change; if it's found as you click **Apply Changes**, the card tells you to ask again. You're asked to keep the new code, even if you'd kept the old, and **Undo** brings the old one back.

### Reviewing what an AI made

{appName} draws what an AI made or changed, so you can see it before you keep it. Open it in any of these ways:

- **Review** under the assistant's reply that wrote it.
- Click the box on the page, then **Keep the Code…** in the Edit panel.
- In the Add panel, right-click it under **Made for your site**, or choose its **…**, then **Keep the Code…**. This works before it's on a page.
- **Review** in the question {appName} asks before you preview, export or publish.

You see it as a computer and a phone show it: with what's in it where your site first uses it, or with its starting words. {appName} says which AI wrote it, and whether you'd kept the code it had before. It also tells you what to check first, such as a form, which your website leaves out, or a part that's past the edge of a phone's screen.

- **Keep the Code** keeps the code you were shown, and it shows on your pages and your website. Only do this if you trust it. It isn't a step in Undo History.
- **Discard** deletes one the AI made, and asks first if a page has it. For one the AI changed, it brings back the code from before the change. What your pages had in a part the new code had no place for doesn't come back with it: to get that back, go to before the change in [Undo History](undo-and-history.md). What your pages had in a part only the new code had goes with it, and **Undo** brings it back. **Discard** is off in Content mode.
- **Not Now** leaves it as it is, to review later.

If the AI changes it again while you're looking, you're shown the new one. If {appName} can't draw it, you can't keep it: choose **Try Again** if it's there, ask the AI to fix it, or discard it.

Once you close the site, {appName} no longer knows that an AI wrote it. You can still keep its code, as in [On another computer](#on-another-computer), without seeing it first.

### Replacing one with a newer file

Add the newer file in the same way. If your site already has a section, or an element, with that name, the new one replaces it. {appName} says so first, with how many pages it's on, and names anything in it that would lose some of what you wrote or chose, because the new one has no place for it. If you trust whoever made it, choose **Keep the Code and Replace**.

Every page that has it shows the new one, in the same place, with the rest of what's in it as you left it. **Undo** brings back the old one and everything in it. To have both, ask for the new one to have another name.

### On another computer

{appName} remembers whose code you've kept on this computer only. When you open the site on another one, or someone sends you a site, a box stands where it would be until you say you trust its code. Click the box, then **Keep the Code…** in the Edit panel. In the Add panel it says **Code not kept yet** until you do.

### Changing what's in it

Click it on the page, then change it in the Edit panel. Text with paragraphs has a toolbar above it for bold, italic, underline, colours, links, lists and alignment. Unlike {appName}'s own text, you can't type straight onto the page.

Some have a list, such as the people in a team. Click an item in the Edit panel to open it, then write its text, choose its image and add its link. An item is called by its first text, or by its number until it has one. A list holds up to 100 items.

### Deleting it from your site

Deleting one on a page leaves it in the Add panel. To take it out of your site, right-click it there, or choose its **…**, then **Delete**. If any page shows it, {appName} says how many and asks first, as every one of them goes too. **Undo** brings it all back.

### What shows on the page and on your website

If it has a button with no link yet, the page shows the button greyed, and your website leaves it out until you choose a link. [Site Check](site-check.md) lists it under **Buttons without a link**. An image you've deleted from Media counts as one you haven't chosen.

A button that its code gives nothing to do, not even a link round it, is greyed too, and your website leaves it out. There's no link to choose for it, so ask whoever made it to give it one. An image in it can open larger when a visitor clicks it: try it in a [preview](preview.md), as it doesn't on the page.

It can have slides or tabs, as a **Carousel** or **Tabs** do. The page shows every slide, one under another, and every tab's content under its label, so you can edit them all. A preview and your website show them as visitors get them.

If it shows the date or the time, that's when your website was made, and it never changes for a visitor. So it can't say whether you're open now, or count down to a day. {appName} tells you when a file you add, or an AI's code, uses today's date or time. For the year in a line such as "© {year} Rosie's Café", type `{year}` in one of its texts in the Edit panel, as you can [in any text](header-and-footer.md).

Your website has what it shows at the start, and nothing its code would do after that, such as counting up, or loading a list once the page is open. {appName} tells you when it finds code like that.

### When a page has too many styles

A page with a great many of these can have more styles than the page view can show at once. One of them is then shown without some of its own, and the Edit panel says so when you click it. Your website isn't affected: a [preview](preview.md) shows it as visitors get it.

### When it can't be shown

When {appName} can't show one, a box in its place gives its name and says why:

- **It isn't ready to show yet.** {appName} is still drawing it, or couldn't just then. It tries again after a minute, and as you change the page.
- **You haven't chosen to keep its code.** The site came from somewhere else, so {appName} doesn't run the code in it. If you trust it, click the box and choose **Keep the Code…** in the Edit panel.
- **It can't be shown with what's in it now.** Change it in the Edit panel, or undo your last change.
- **Something is wrong in its code.** Delete it, or ask whoever made it to fix it. When {appName} can tell what's wrong, such as a list item that isn't in a list or too many classes, the box says so, for whoever fixes it.
- **It was made for a newer version of {appName}.** It shows again in that version.
- **It has nothing to show.** Fill in its fields in the Edit panel. An image it takes from another website doesn't show either: ask whoever made it to put the image in it.

One that can't be shown is left out of your website. An export's list of things **worth a look** names it, says why, and gives its page, or says it's in the Header or Footer. [Site Check](site-check.md) lists it too, once you've chosen to keep its code and {appName} has tried to show it, and so does the message that your site is live after you publish. One whose code takes too long or stops working gets one more try in an export or a publish before it's left out: on a very busy computer that can happen to one with nothing wrong, so check that list after you publish.

If {appName} itself has trouble drawing one, the export, the publish or the page you're [saving as an image or a PDF](preview.md) stops and names it. Try again in a minute, or set it to **Don't publish** to go on without it.
