---

id: sections
title: Sections
summary: Every section you can add to a page, what it's for and what you can change.
components: [Section, Hero, TextSection, TextImage, CallToAction, Faq, FaqItem, Gallery, GalleryImage, Video, Map, ContactDetails, ContactForm, Newsletter, Features, Feature, Testimonials, Testimonial, Team, TeamMember, Pricing, PricingPlan, Logos, Logo, Stats, Stat, Steps, Step, ContactButtons, Menu, MenuItem, ScrollingText]
related: [elements, add-panel, edit-panel, forms, header-and-footer]
updated: 2027-01-01
---

# Sections

A **section** is a full-width band of a page: a Hero at the top, a Gallery, a Contact form and so on. Sections stack one under another. Inside each one are **elements** such as headings, text, images and buttons (see [Elements](elements.md)).

To add a section, open the **Add** panel's **Sections** tab and click one: it goes after the selected section. You can also drag it onto the page, or click the **+** between two sections on the page. It sits on the line between them, or, under a short section with little space at its foot, just below that line or along it, so it never covers the section's text. See [The Add panel](add-panel.md).

## What every section has

Select a section and open the Edit panel's **Style** tab. Its options come first, then its look, background before text, then its spacing:

- **Layout:** most sections come in two or more layouts, listed below.
- **Colours:** _Page colours_, or _Reversed_, which swaps the theme's light and dark colours to make a dark band on a light page (or a light band on a dark one).
- **Content width:** _Narrow_, _Medium_, _Wide_ or _Full_. The background always fills the page's width; this sets how wide the content inside is. On a computer, the content of sections at the same width lines up, a Hero's text and image too, and so do the Header and Footer at that width. On a phone, a Hero keeps a little more space at its sides.
- **Space inside** and **Space outside:** the room inside the section's edges (padding) and above and below it (margin). In Advanced mode, each also takes a size in px under its sizes, from 0 to 400, as its help line says; Simple mode shows a side set that way as _Custom_. See [Editing on the page](editing-on-the-page.md#spacing-and-sizes).
- **Background image** (in the Content tab, on every section but the Hero, which has _Image behind the text_ with the same Overlay settings), with an **Overlay** (_None_ to _Very strong_) and **Overlay colour** that darken or lighten the image so text stays readable. Cards, questions, form fields and a highlighted plan keep the page's own colours on it, so what's in them stays readable too. {appName} warns you when the text would be hard to read. A gradient from **Style This…** is drawn over the image and under the overlay; its **Gradient opacity** sets how much of the image shows through (50% unless you change it).
- **Entrance animation:** _Same as theme_, _None_, _Fade in_, _Slide up_, _Slide in from the left_, _Slide in from the right_ or _Zoom in_, with a _Delay_. It plays once, when a visitor scrolls to the section, and never for visitors whose device asks for less motion. _Same as theme_ follows the Theme tab's [Animations](themes.md#animations) (_Subtle_ on a site made from a template or an example, _Off_ on a Blank or older site), and _None_ keeps the section still whatever it says (see [Entrance animation](styling.md#entrance-animation)).
- **Appearance:** background colour, corners, border, shadow and opacity, then its text. See [Styling](styling.md).

Many sections hold a list of items, such as a Gallery's images or an FAQ's questions. Add, remove and reorder them in the Edit panel's **Content** tab. While the section is selected, the Add panel's **Suggested** group offers its kind of item too.

## Hero

The large opening section of a page: a title, a short text, a button and an image.

- **Layouts:** _Image beside the text_, _Centred, image below_, _Image behind the text_, _Text only_.
- **Line above the title:** a few words, small, over the title: who you are or why to trust you, such as _Family bakery since 1982_. It takes the theme's accent font and main colour, or the text's colour over an image, and shows in capitals in a theme whose titles do. Left empty, it isn't shown.
- **Under the text:** _Buttons_ or _Email sign-up_. _Email sign-up_ puts an email box and a button there instead, for a waiting list or a newsletter. It works as the [Newsletter signup](#newsletter-signup) section does, with the same **Form address**, **Email field's name**, **Ask for a name** and **Consent line**, and its own **Button text**. Your buttons and their note are kept for when you change back.
- **Alignment:** _Centre_ or _Left_, for the title, text and buttons. _Centre_ puts them in the middle of the section, or beside the image, in the middle of their half. _Left_ lines them up on the left: in _Image behind the text_ and _Text only_, at the left of the section's content, at either **Text width**; beside the image, on the left of their half. _Centred, image below_ is always centred, so it doesn't offer it.
- **Height:** _Fits its content_, _Tall_ or _Whole screen_. _Tall_ is most of the window's height; _Whole screen_ fills the window, below the Header when the Header has its own band, or with the Header on it when its **Background** is _The first section's_. An **Announcement bar** above the Header keeps its own room, and the Hero grows to fill it when a visitor closes the bar or after its last day. A Hero is never shorter than its content: on a small screen it grows to show all of it. The title, text and buttons stay in the middle, or at the bottom of the image if you choose.
- **Second button text** and **Second button link:** a second button beside the first, such as _Book a table_ beside _See the menu_. It shows once it has text, outlined so the first stands out, and on a phone it moves under the first when there isn't room. Over an image it takes the text's colour. If your theme already outlines its buttons, the second is shown as a link instead, so the two never look alike. {appName} reminds you in Site Check if it has text but no link.
- **Note under the buttons:** one short line in small text, such as _We reply within a day_. Left empty, it isn't shown.
- **Image fit**, once the Hero has an image: how the image sits in its layout. When it's cropped to fit, its [focal point](media.md) stays in view.
  - In _Image beside the text_: _Its own shape_, set beside the text, or _Fills its half_, from the middle of the section to the edge of the window and from top to bottom. On a phone it's above the text, as wide as the screen.
  - In _Image behind the text_: _Edge to edge_, filling the section, or _Inset_, a card with rounded corners and a margin round it. The margin is the page's colour, or the section's own background if you give it one.
- **Frame**, in _Image beside the text_ with the image at _Its own shape_, and in _Centred, image below_: _None_, _Browser window_ or _Phone_, drawn round a screenshot of your website or app. See [Image](elements.md#image) for what each does with the image's shape.
- **Text on the image**, in _Image behind the text_: _Middle_ or _Bottom_, with the **Alignment** you chose. At the bottom, the image's subject stays in view above the title, text and button. It shows most with a **Height** of _Tall_ or _Whole screen_.
- **Text width** (in the **Style** tab, beside **Content width**), in every layout but _Image beside the text_: _Narrow_ or _Wide_. _Narrow_, a new Hero's, keeps the title and text at a width that's easy to read. _Wide_: as wide as the section's **Content width**, so in _Centred, image below_ they're as wide as the image. They're never wider than about **Content width**'s _Wide_, since much longer lines are hard to read: at _Full_, the image is wider. It's one setting for every device: on a phone, both fill the screen.
- **Overlay** and **Overlay colour**, in _Image behind the text_ once it has an image: how strongly a layer of colour covers the image (_None_ to _Very strong_), in the theme's _Neutral_ colour or the _Page background_, so the title and text stay readable. The text takes the colour that suits the overlay's. A new Hero starts at _Strong_, in _Neutral_. A Hero made before you could choose keeps the overlay it had, shown as _As before_; once you choose another, _As before_ isn't offered again. {appName} warns you when the text would be hard to read.
- **Header** (at the top of the **Style** tab's Options, on a Hero that opens its page): says whether the Header sits on this Hero or has its own band. **Change in the Header** selects the Header, where its **Background** is set for every page. See [The Header on the first section](header-and-footer.md#the-header-on-the-first-section).

## Text

A title and formatted text: paragraphs, bold, links and lists.

## Text + Image

Text beside an image. **Layouts:** _Image on the right_ or _Image on the left_.

## Call to action

Asks visitors to do one thing, with a title, a short text and a button. **Layouts:** _Banner_, centred in the theme's dark colour (or in the reversed colours when its _Colours_ are _Reversed_), or _Button beside the text_. **Note under the buttons** adds one short line in small text under the button, such as _We reply within a day_.

## Features

What you offer, or the reasons to choose you. Each **Feature** has an icon, a title and a text, and in _Rows_ an image.

- **Layouts:** _Cards_, _Centred icons_, _List_ or _Rows_. In the first three, a last row that isn't full is centred, as in Testimonials, Team, Pricing, Stats and Latest posts: four features in rows of three put the fourth in the middle under them.
- **Card height**, for the _Cards_ layout: _Same height_ makes every card as tall as the tallest, on every row, from a tablet's width up. _Fit the text_ makes each card as tall as its own text. On a phone each card fits its text either way.
- **Card colours**, for the _Cards_ layout: see [Cards in your theme's colours](#cards-in-your-themes-colours).
- **Rows** puts an image beside each feature's text, taking turns on the left and the right, so a page can walk through what you do. On a phone each image is above its text.
  - Choose each feature's **Image** in the feature itself. It takes the icon's place; a feature without one shows its icon and text across the row. In the other layouts the images aren't shown, but they're kept.
  - **First image on the right** starts the turns on the right.
  - **Frame** draws every image in a _Browser window_ or a _Phone_, for screenshots. See [Image](elements.md#image).
- **Cards when hovered** sets what the cards do under the pointer (see [Styling](styling.md#hover-effects)). In _Rows_ it's the images that move.

### Cards in your theme's colours

**Card colours**, in the **Style** tab, is on every section that draws cards: Features, Stats, Pricing and Steps in _Cards_, and Testimonials in _Cards_ or _Wall_.

- _Same:_ every card in your theme's own card colour, as they start.
- _Take turns:_ the first card is in Brand, the second in Accent and the third in Second accent. A fourth starts with Brand again. What's on each card, its icon and its button too, takes the colour your theme pairs with it, so it can be read.
- A card set to **Don't publish** takes no turn, so the others keep their order on your website. Nor does a highlighted plan in Pricing, which keeps its own style.

To give one card a colour of its own, select it and choose its **Background** instead (see [Styling](styling.md)).

## Gallery

A set of images, each with an optional caption.

- **Layouts:** _Grid_, _Natural shapes_ (each image keeps its own shape), _First image large_ or _Row_.
- **Row** puts the images in one line that visitors scroll sideways, with part of the next image showing at the edge. Previous and next buttons move it one image at a time; on a phone, visitors swipe. When all the images fit, there are no buttons and nothing scrolls. While you edit, scroll the row itself to reach its other images; the buttons show in [Preview](preview.md) and on your website.
- **Text under the title:** turn it on in the **Style** tab to add a line or two. Click the text on the page to change it.
- In the **Style** tab:
  - **Images across:** two to six on a wide page. A phone shows two, so no image is too small to tap, and a tablet at most three. _First image large_ at four across keeps four on a tablet, as it always has.
  - **Shape:** for _Grid_, _First image large_ and _Row_, every image cut to one shape: _Square_, _Landscape (4:3)_, _Wide (16:9)_ or _Portrait (3:4)_, each around its focal point (see [Media](media.md)).
  - **Space between images:** _None_, _Small_ or _Medium_.
- **A link on an image:** select the image and set its **Image link**, as an [Image's](elements.md#image): a page, an email address, a phone number, a web address or a file. Clicking it goes there, and its alt text names the link, else its caption.
- On your site, clicking an image without a link opens it larger, with previous and next buttons; visitors can also use the arrow keys or swipe. Images with a link aren't part of it, so previous and next go past them.

## Testimonials

What your customers say: a quote, their name, who they are, an optional image and an optional rating.

- **Layouts:** _Cards_, _Large quotes_, _Image beside each quote_, _One at a time_ or _Wall_.
- **One at a time** shows each testimonial as large as a page's main quote, with arrows and dots to move to the next. On a phone, visitors swipe. It never moves by itself. **Dots** puts them _Above_ the testimonials, _Under_ them, or _Off_. While you edit, the testimonials are shown one under another, so you can change each; the arrows and dots show in [Preview](preview.md) and on your website.
- **Wall** keeps each card at the height of its own words and fits them together in columns: three on a computer, two on a tablet, one on a phone. Visitors read down the first column, then the next. Four testimonials stand in two columns, and three or fewer in a row.
- **Card colours**, for _Cards_ and _Wall_: see [Cards in your theme's colours](#cards-in-your-themes-colours).
- **Rating:** click a testimonial and choose _1 star_ to _5 stars_ in its **Content** tab. The stars show with its quote, in every layout. _None_ shows no stars.
- **Overall rating:** in the section's **Content** tab, a rating from 1 to 5 in tenths, such as 4.7, shown under the title as stars and a number. **Text beside the rating** adds a few words, such as "from 120 reviews". Either can be used without the other.
- Give only a rating you really have. The ratings are for your visitors to read: search engines don't show stars in their results for a rating a business gives itself.
- **Text under the title:** turn it on in the **Style** tab to add a line or two, such as "Families I've worked with since 2015". Click the text on the page to change it.

## Team

The people behind the business: an image, a name, what they do and a short text. **Layouts:** _Cards_, _Round images_ or _List_.

## Pricing

Your plans or a price list. Each **Plan** has a name, a price, what it's per ("a month", "a session"), what's included and a button. It can also have a **Description**, one short line such as who it's for, and an **Icon** or an **Image**.

- **Layouts:** _Cards_ or _Price list_. As cards, one or two plans are centred, each as wide as one of three.
- **Full width for one plan** (in _Cards_): a single plan fills the section's width, with what's included beside its price. On a phone it's a card like any other.
- **Card colours**, for _Cards_: see [Cards in your theme's colours](#cards-in-your-themes-colours). A highlighted plan keeps its own style.
- **List style:** _Bullets_ or _Ticks_, for the lists in **What's included**. Numbered lists keep their numbers.
- Turn on **Highlight this plan** to make one plan stand out from the others. Only a highlighted plan shows its **Badge** ("Most popular"). The section's **Highlighted plan** then sets its look: _Outlined_, in your brand colour, or _Reversed_, in your theme's opposite colours.
- **Icon** and **Image:** at the top of a card, or beside the name in a price list. A plan with both shows its image. Give every plan one, or none, so their prices line up.
- **Note under the plans:** one small line for all of them, such as "Prices include VAT".
- For a café's or a restaurant's dishes and drinks, or any list of prices without buttons, use the [Food and drink menu](#food-and-drink-menu).

## Food and drink menu

Your menu, or any list of prices: each **Dish or drink** has a name and a price, joined by a dotted line, with a **Description** under them. A new menu comes with breakfast and drinks to change.

- **Groups:** give a dish a **Group heading** ("Starters", "Drinks") to start a group above it. The dishes after it are in that group until the next one with a heading.
- **No price:** leave the **Price** empty for a dish that has none ("Ask at the counter"). It then has no dotted line.
- On a phone, a long name wraps, with the dotted line and the price on its last line.

## FAQ

Questions and answers. A new FAQ comes with three sample questions to change, such as _When are you open?_ **Layouts:**

- _Questions that open:_ visitors click a question to see its answer. This works even when the visitor's browser has scripts turned off.
- _Two columns._
- _All answers shown._

**To change an answer,** click its question on the page and type in **Answer**, under **Question** in the [Edit panel](edit-panel.md). In the editor, a click selects a question and doesn't open it. An answer that's showing can be changed on the page too.

What you can change:

- **Text under the title:** a line or two under the title. It's off until you turn it on.
- **Button:** shown under the questions once it has a **Button text** and a **Button link**, for whatever they didn't answer. **Line over the button** adds a few words above it, such as _Still have a question?_
- **Title place:** _Above the questions_, or _Beside the questions_ on a wide screen, with the text and the button under the title. It needs **Content width** set to _Wide_ or _Full_, and isn't there in _Two columns_.
- **Question style:** _Boxes_, or _Lines_ between the questions.
- **Numbered questions:** 01, 02 and so on before each question. They stay in order when you move a question.
- **Question open at first:** _The first question_ starts open, so visitors see that the others open too.
- **Icon** and **Icon side:** an arrow, or a plus that becomes a minus, after or before each question.

With _All answers shown_ there's nothing to open, so the last two aren't there.

## Stats

A row of numbers you're proud of ("25 years in business"). Each **Stat** is a number and what it counts. The numbers are shown as you type them.

**Layouts:** _Row_, _Cards_ or _Beside the text_. _Cards_ can take turns in [your theme's colours](#cards-in-your-themes-colours).

## Steps

How it works, in a few steps: "Get in touch", "Get a quote", "We get to work". Each **Step** has a title, some text and a **Date**. The steps are numbered for you, in their order, and read out as a numbered list by screen readers. Side by side on a computer or tablet, one under another on a phone.

**Layouts:**

- _Numbered:_ each step under its number.
- _Timeline:_ each step's date ("Week 1", "March") along a line, instead of its number.
- _Cards:_ each step on a card, with its number. The cards can take turns in [your theme's colours](#cards-in-your-themes-colours).

## Logos

"As seen in", your customers or your partners: a row of logos, each with an optional link. **Layouts:** _Row_, _Grid of tiles_ or _Strip_.

In a _Strip_ the logos move slowly across the page, over and over, as many as you add. Choose **Speed** and **Direction** in the Style tab. The strip stands still while you edit: use **Preview** to see it move. Visitors can stop it and start it again with the button above it, and it waits while the mouse is on it. For visitors who prefer less motion, and on paper, it stands still with every logo showing. One logo on its own always stands still.

## Video

A YouTube or Vimeo video with a title and text. **Layouts:** _Text above_ or _Text beside_. Paste the video's address from YouTube or Vimeo into **Video address**; other addresses show no video.

Your site shows a placeholder with a _Play the video_ button first. Nothing loads from YouTube or Vimeo until the visitor clicks it, or accepts all in the cookie banner, which keeps your site fast and private. YouTube videos use its privacy-enhanced player.

## Map

A map of your address. **Layouts:** _Text above_ or _Text beside_. Type the address, or show the one from [Site Settings](site-settings.md#contact-details-and-opening-hours). Like a video, the map loads only when a visitor clicks _Show the map_, or accepts all in the cookie banner. Your site uses Google Maps for an address, or OpenStreetMap when you paste an OpenStreetMap link.

## Opening hours and contact

Your opening hours, address, phone number and email, taken from [Site Settings](site-settings.md#contact-details-and-opening-hours). Change them there, once, and every page that shows them updates.

- Turn **Show opening hours** and **Show contact details** on or off.
- Anything left empty in Site Settings is left out of your website. With no opening hours, or no contact details, that part's heading is left out too, and the other takes the whole width.
- **Layouts:** _Side by side_ or _One above the other_.
- It can go in a column of the [Footer](header-and-footer.md#header-and-footer) too, where it shows without its background and spacing, its title as the column's. There, its **Style** tab offers only what shows in the column: **Show opening hours** and **Show contact details**.

## Contact form

A ready-made form asking for a name, an email address, a message and, if you turn on _Ask for a phone number_, a phone number. **Layouts:** _Text above_ or _Text beside_.

Messages are sent to the form service you choose in Site Settings. Until you choose one, the form's button is turned off and the page reminds you. See [Forms](forms.md).

## Newsletter signup

An email signup for a newsletter service you already use. {appName} doesn't include one of its own. Paste the service's form address (starting `https://`) into **Form address**, and the name it expects for the email field into **Email field's name**. Turn on **Ask for a name** if your service takes one.

**Consent line** is a small line under the button. Use it to tell visitors what they're signing up for: what you'll send, how often, and how to stop it, such as _One email a month. Unsubscribe at any time._ It starts empty and isn't shown until you write it.

This section sends sign-ups straight to that service, not to the form service in Site Settings.

It can go in a column of the [Footer](header-and-footer.md#header-and-footer) too, where it shows without its background and spacing, its title as the column's. There, it has no layout, colours, spacing or entrance to set: the column draws none of them.

## Section

A blank band to fill with any elements you like. **Space between elements** sets how far apart they sit.

## Contact buttons

Round **Call**, **WhatsApp** and **Email** buttons that stay at the bottom left of the screen while visitors scroll, so they can get in touch from anywhere on the page. Adding them from the Add panel puts them after the Footer, so they're on every page; on the canvas they show there, and on your site they stay in the corner. They use the phone number and email address in Site Settings › Contact & hours, unless you type others in the Edit panel. Turn each button on or off; **WhatsApp** is off until you turn it on, and needs the number with its country code (+44 7700 900123). A button with no number or address isn't shown. With all three turned off, the canvas says to turn one on. Each is a plain link: your site loads nothing from anyone until a visitor taps one.

## Scrolling text

A thin band of short phrases that moves across the page, such as _Fresh every morning_, _Open till late_ and _Free delivery_. Two to six short phrases work best.

Type the **Phrases** in the Edit panel, where you can also add, remove and reorder them. In the Style tab:

- **Symbol between them:** _Dot_, _Star_ or _Sparkle_.
- **Speed:** _Slow_ or _Medium_.
- **Direction:** _Forwards_ goes to the left, or to the right for languages read from right to left, such as Arabic. _Backwards_ goes the other way.

The band stands still while you edit, on more than one line if it needs to: use **Preview** to see it move. Visitors can stop it and start it again with the button at its end, and it waits while the mouse is on it. For visitors who prefer less motion, and on paper, it stands still with every phrase showing.
