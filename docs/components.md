# Writing a site component

Site components are what people place on their pages: sections such as a Hero, and elements such as a Heading. They live in `packages/site-components`. One render function draws each component on the canvas and in the exported site (ADR 0005), so what people see while editing is what they publish.

This page is the template for adding one (2.5). The rules come from the engineering standards (§5), the MVP spec (§3) and the decisions they name.

## Starting one: `pnpm new-component`

```bash
pnpm new-component PriceList --place section --category pricing --help-page sections --icon receipt
```

- `--category` is the Add panel's group it joins, one there is already: `pricing` for `category.pricing` ("Prices"). It refuses any other and lists them. A child has none.
- `--help-page` is the page in `docs/help` that explains it, such as `sections` or `elements` (HP-4).
- `--icon` is the Lucide icon it is known by in the Add panel and Layers, by its current name at [lucide.dev/icons](https://lucide.dev/icons). It refuses one another component has; `pnpm icons-check` then refuses one the editor uses for something else ([Icons](extending.md#icons)).

It writes a new family for the component, from the primitives below, and registers it:

- `src/catalogue/price-list.tsx`: the component, with `defineSection` (or `defineComponent` for `--place element` or `child`);
- `src/catalogue/price-list.stories.tsx` and `price-list.test.tsx`: a story and a test that render it with its defaults (the test with `renderComponent` from the test kit, see _Behaviours_);
- `packages/i18n/src/en/components/priceList.ts`: its strings;
- the family's lines in `src/catalogue/index.ts` and in the strings' `components/index.ts`;
- for a section, its default content width (`narrow`) in `src/content-width.test.tsx`, which lists every section's;
- the component on its help page: in the page's `components`, with a heading named after it and a line to word, for _Help for this element_;
- `src/catalogue-data.json` and the help pages' index, regenerated (`pnpm catalogue-data`, then `pnpm help-index`).

What it writes passes `pnpm check` and renders in Storybook as it is; then make it the component, and word its help page's heading. The type (`PriceList`) is stored in every site file, so choose it with care. A child (`--place child`) is an item of another component's repeating list: add its type to that slot's `allow`.

## Where it goes

- **One module per family:** components live in `src/catalogue/`, one file per family: `basic.tsx` (Section, Heading, Text), `header.tsx` (Header; its navigation in `header-navigation.tsx`), `footer.tsx` (Footer, with its columns and Menu links; _Start from_ in `footer-presets.ts`), `image.tsx` (Image), `button.tsx` (Button), `elements.tsx` (Spacer, Divider), `columns.tsx` (Columns; their layouts in `column-layouts.ts`), `list.tsx` (List), `icon.tsx` (Icon), `social-links.tsx` (Social links), `hero.tsx` (Hero), `sections.tsx` (Text, Text + Image, Call to action), `faq.tsx` (FAQ), `carousel.tsx` (Carousel), `embeds.tsx` (Video, Map), `gallery.tsx` (Gallery), `contact-details.tsx` (Opening hours and contact), `forms.tsx` (Contact form, Newsletter signup, Form), `features.tsx` (Features), `testimonials.tsx` (Testimonials), `quote.tsx` (Quote; what it draws as a testimonial does in `src/quote.tsx`), `team.tsx` (Team), `pricing.tsx` (Pricing), `menu.tsx` (Food and drink menu), `commerce.tsx` (Buy button), `tabs.tsx` (Tabs), `logos.tsx` (Logos), `stats.tsx` (Stats), `steps.tsx` (Steps), `custom-code.tsx` (Custom code), `announcement-bar.tsx` (Announcement bar), `latest-posts.tsx` (Latest posts), `post-tags.tsx` (Post tags), `share-buttons.tsx` (Share buttons), `accordion.tsx` (Accordion), `contact-buttons.tsx` (Contact buttons) and `table.tsx` (Table). `createLibrary` in `index.ts` lists them all.
- **A new family:** add a module and list it in `createLibrary` in `src/catalogue/index.ts` (`pnpm new-component` does both). Streams adding components in parallel then never edit the same file.
- **Its strings:** in a file of its own, `packages/i18n/src/en/components/<family>.ts`, listed in that folder's `index.ts` (2.19). The modules split from the first three families share theirs: `layout.ts` holds the Header's and the Footer's, `elements.ts` the elements' from Image to Social links, and `sections.ts` the Hero's, the FAQ's and the other ready-made sections'. Strings several families use (`field.title`, the spacing and colour choices, the starter page) are in `shared.ts`. A test fails on a key in two files.
- **Its `t()` is `@webforge/i18n/components`'s:** the components' strings are a catalogue apart from the app's, which main loads at start-up without them (#1150). `@webforge/i18n`'s `t()` doesn't take their keys, so a component file imports `t`, `template` and `plural` from `@webforge/i18n/components`, as `pnpm new-component` writes it.
- **Each module ends with its family:** a record from component type to definition, e.g. `export const basicComponents = { Section: section, Heading: heading, Text: text }`.
- **Component types** (`Hero`, `Faq`) are stored in every site file, so never rename one; add a migration if one must change.

## Defining it

Wrap an element's definition in `defineComponent`, and a section's in `defineSection` (2.19), which is `defineComponent` with the section's frame added (see [The section frame](#the-section-frame)).

- **Typed by its fields (R7):** `fields` type the rest. A default for a field the component doesn't have, or a choice a field doesn't offer, is a type error. `render` gets `values` and `slots` typed by them, so it reads `values.variant` as `"two" | "three"`, with no narrowing of its own.
- **Read from whatever the document holds:** a site file can hold anything. `defineComponent` gives `render` each value in its field's form:
  - a choice not offered becomes the default, else the first choice;
  - a toggle becomes `false`;
  - text becomes something to render;
  - an invalid image or link is left out;
  - an empty slot renders nothing.
- **Checked as the module loads:** `defineComponent` checks the conventions as the module loads, so a mistake fails every test that uses the library instead of reaching a site.

```tsx
import { optionsOf, t } from "@webforge/i18n/components";
import { contentWidthClass, defineSection, TITLE_FIELD } from "../frame.js";
import { SectionTitle } from "../typography.js";

const COLUMNS = ["two", "three"] as const;

/** Cards side by side: a title over a grid of elements. */
const cards = defineSection({
  // D2: the display name, from the glossary (research/product/01-terminology.md), via t().
  label: t("section.cards"),
  // Its own Lucide icon in the Add panel and Layers (#1753), as its items have theirs.
  icon: "square-stack",
  // Its `site-cards` class, which exported pages and tests find it by.
  name: "cards",
  category: t("category.basic"),
  // Layout variants become a Style choice, "Layout", defaulting to the first.
  variants: optionsOf("field.columns.", COLUMNS),
  fields: {
    // The title every section with a header has; TEXT_FIELD is its intro.
    title: TITLE_FIELD,
    // A token per device (F-ED-4): only design tokens may differ per device.
    gap: {
      kind: "slider",
      label: t("field.gap"),
      responsive: true,
      steps: optionsOf("field.gap.", ["small", "medium"] as const),
    },
    // Every element of the library, those added later too.
    items: { kind: "slot", label: t("field.content"), accepts: "element" },
    // No padding or margin: defineSection adds them.
  },
  // Its content width (3.21): Narrow, Medium, Wide or Full, which defineSection adds.
  defaults: { title: t("starter.cardsTitle"), gap: "medium", contentWidth: "wide", items: [] },
  // The frame's classes: its background and layout. Without it, the page's background
  // (`bg-base-100`); `() => ""` for none of its own.
  frame: () => "bg-base-100",
  // The inside of the frame. `values` and `slots` are typed by `fields`.
  render: ({ values, slots }) => {
    const Items = slots.items;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-8`}>
        <SectionTitle>{values.title}</SectionTitle>
        {/* The slot's class goes on the element that holds its elements: see Slots below. */}
        <Items
          className={
            values.variant === "two" ? "grid gap-6 md:grid-cols-2" : "grid gap-6 md:grid-cols-3"
          }
        />
      </div>
    );
  },
});
```

### The section frame

Every section is defined with `defineSection` (`src/frame.tsx`), and `defineComponent` refuses `place: "section"`, so every section has the same frame and the same frame fields:

- **Its colours:** `COLORS_FIELD` (2.4, F-DS-3), _Page colours_ or _Reversed_. A reversed section gets `data-theme="wf_inverse"` (`INVERSE_THEME` from `@webforge/model`), daisyUI's nested theme of the theme's inverse colours, so its background, text and every colour class inside it take those. A section declaring a `colors` field is refused.
- **Its content width:** `CONTENT_WIDTH_FIELD` (3.21, PF-4), _Narrow_ (768 px), _Medium_ (896 px), _Wide_ (1152 px) or _Full_ (the page less the padding), in the Style tab. It caps the section's content, never its background, which spans the page. Each section gives its default in `defaults.contentWidth` (a type error without one): the width its first layout drew before 3.21. `render` caps its outermost column with `mx-auto ${contentWidthClass(values.contentWidth)}`; a narrower reading measure inside it (an intro over a grid) keeps its own class, and `narrowerWidth` gives a measure that is never wider than the section's. A section declaring a `contentWidth` field is refused.
  - **Layouts keep the width:** switching a section's layout keeps its content width. Format 10 wrote, for each layout that drew wider or narrower than its kind's default before (a centred or text-only Hero, a Call to action or a Video or Map beside its text, an FAQ in columns), that width, so nothing saved changed. A stacked form keeps its own measure and hides the setting (`hides`).
  - **A Section at Medium on the page's colours** keeps its content where every Section's was before 3.21, so one saved then doesn't move: its column is 896 px with the padding inside it. It is still a band across the page, so its background spans the page as at every other width (#643). The padding is the column's (`paddedColumn` on `defineSection`, the column drawn with `sectionPadding` and `PADDED_COLUMN_CLASS`), and the canvas's padding grips and spacing overlay measure that column. Reversed (2.4), or at another width, its column sits inside the band's padding, as every other section's does.
  - **An Image** reads its Section's width from `SectionWidthContext`, for its `sizes`.
- **Its padding and margin:** `PADDING_FIELD` and `MARGIN_FIELD` (1.32), added after its own fields. A section declaring either is refused. The canvas's spacing handles and the Edit panel's spacing fields work on every section alike. A class of the section's own that changes with its padding, such as the gap between a Hero's text and an image that fills its half (#1587), goes in `followsPadding`, always in px (`pr-[40px]`, never `pr-10`), and the canvas lays it over its CSS at once while a handle is dragged.
- **Its frame:** `<section class="site-<name> <frame classes> <padding> <margin>">` (with `data-theme` when reversed), with the padding from `SECTION_PADDING` (`px-4 py-16`) for the sides left unset. `frame` gives its background and layout classes from its values ("hero bg-base-200"); without one, a section has the page's background, `bg-base-100` (#1997), and `() => ""` gives it none of its own. `frameAttributes` gives attributes its behaviour needs.
- **Its inside:** `render` draws what goes in the frame.
- **Elements:** an element takes `margin: MARGIN_FIELD` (from `frame.tsx`) and draws `marginClasses(values.margin)` itself.

### The Appearance group

Every section and element has the same _Appearance_ group (2.22, ST-1), first in the Style tab, so a person can style one item without classes. `defineSection` and `defineComponent` add it (`src/appearance.ts`); a component adds nothing to get it, and declaring a field of its names (`lookSize`, `lookColor`…) is refused.

- **Its controls:** Text (size from the type scale, weight, italic, underline, letter case, alignment), Colour (text and background, from the theme's colours with shades), Corners (the theme's radius scale), Border (none, thin or thick, in a theme colour), Shadow (the theme's shadow scale) and Opacity. Each is a design token, set per device, with _Theme's_ as its default: the item as it draws itself.
- **Where it lands:** an element's classes go on its root element, through a fragment or a context's provider around it (a test renders every element and checks). A section's go on its `<section>`, except Text, which styles its title: `SectionTitle` (the page's or the section's size, never `small`) reads them from `SectionTitleAppearance`. Every element resets that context for what it holds, so a section's title styling reaches no other title.
- **A section that fits a Footer column** (Opening hours and contact, Newsletter signup; HF-4, 5.39) gives `defineSection` a `column` render: what it draws in a column of the Footer, without its frame, its title in `FooterColumnTitle`. The frame draws one or the other from `FooterColumnContext`, which a Footer column provides, and the Footer column's `allow` lists the section. A section without one never goes in a column. Its anchor and Advanced options go on the root of the form it draws: code that sets something on a component's root does it through `onRoot` (`src/on-root.tsx`), which finds the element a component draws, through a context or a component of ours as well (#3202). A slot field's once names the types it holds one of at most, at any depth (the Footer's columns hold one Menu links): the Add panel, paste, drops and AI apps refuse a second (secondOfOne, overfillsSlots).
- **A section without a title** of its own (the plain Section) says `titled: false` to `defineSection`, which leaves out the Text controls; a test checks every section that draws no title does. _Border colour_ shows only while _Border_ draws one on some device (`fieldsHiddenBy`).
- **A part other than the root:** an element whose root only aligns it sets `lookTarget: true` and marks the part its Appearance belongs on with `LOOK_TARGET` (`data-wf-look`), as the Button's link and the Icon's drawing do. Only those components are searched for the mark: at any depth, the root itself and lists mapped from data included. The mark never reaches a page (a test renders every element and checks).
- **A drawing's colour:** an element whose colour colours a drawing rather than text (the Icon, Social links' logos) sets `graphic: true`. The colour field and Site Check then ask 3:1 of it, as WCAG asks of graphics, not text's 4.5:1, whatever its field is called (#670). `pnpm catalogue-data` carries the flag into the catalogue as data.
- **A gradient background (CT-4, CT-14):** the deeper controls (`DIALOG_FIELDS`, 3.13b), which `defineSection` and `defineComponent` also add, include a gradient: a direction, which turns it on, and two ends from the theme's colours. Over a picture behind the content it draws on a layer of its own, under the overlay, with _Gradient opacity_ setting how much of the picture shows (`gradientLayerClasses`).
- **A picture behind the content:** a component that draws a picture behind its text names it in `pictureBehind`: its media field, and the layouts it's behind the text in (`[{ field: "image", variants: ["background"] }]` on the Hero). `defineSection` adds the background image itself. The colour field and Site Check measure no contrast on such a picture, as its colours can't be known (`drawsPictureBehind`, #670); `defineComponent` refuses a field that isn't a picture, or a layout it doesn't have.
- **Why `!`:** the group's classes are marked to win (`underline!`, `shadow-lg!`), since a person's choice for this one item outranks how the component looks by default.
- **A Button with a colour of its own** darkens when hovered, unless its hover row says otherwise: the group's colours outrank daisyUI's own hover colours. An Outline button also keeps its look when hovered, unfilled, or daisyUI's fill would hide its label. Both only on the devices the colour is set for (`whereOwnColour`), as the colour's own classes are.
- **Its hover row (ST-2, ST-7):** _When hovered_ sits in the same group, on the Button, the Image, the Icon and the card sections only. A component spreads its fields: `HOVER_FIELDS`, `CARD_HOVER_FIELDS` for a card section's cards, and `PICTURE_HOVER_FIELDS` for the Image and the Icon, which have no text of their own to underline.
  - **The effect** (`hover`): none, lift, grow, tilt, lift and shadow, shadow, darken or underline.
  - **Tilt at rest** (`lookTilt`, #1572): on the Image, the Button and the Icon, which spread `withTilt(HOVER_FIELDS)` and draw `tiltClasses(values)`. The hover row's tilt then straightens it.
  - **Its timing** (2.28): _Speed_ (`hoverSpeed`: fast, medium, slow) and _Movement_ (`hoverEasing`: smooth, gentle stop, springy). Theme tokens: Tailwind's durations and easings, and the theme's `--ease-spring`. The first of each adds no class, so a hover set before 2.28 draws as it did. They're unavailable while the effect is instant (none or underline) on every device.
  - **One transition:** `hoverClasses(values, kind)` gives the effect's classes with a single transition, of what the effect changes and nothing else, timed by the row (#2572). `kind` says what the hover is on. A `"button"` keeps daisyUI's fade of its colours at its own speed (the theme's `--wf-button-fade`). A `"picture"` (the Image, the Icon) also fades its colour when hovered, where it has one. A `"card"` is given its section's values, whose colour when hovered is the section's. An entrance's own transition (2.12) applies only while it moves in (`wf-entering:`), so after that the hover's is the element's only one.
  - **Per device**, like the rest of the group: each device's classes across its own widths.
  - **CSS only**, with no script. The transition and everything that moves wait for `motion-safe`; for visitors who prefer less motion, a shadow, darkening or underline shows at once.
  - Its classes are marked to win too, so a hover state (which Tailwind writes after the base rule) beats the group's own shadow or decoration.
- **What a component may still do:** keep its own style fields (a Heading's size and colour), which come after the group in the _Options_ group. It can't hide the group or a control of it.
- **As data (4.8):** `catalogue-data.json` lists the group's fields once, and marks each component that has them (`appearance: "all"`, or `"noText"` for a section without a title); `CATALOGUE` puts them back, so the commands check them as any field.
- **The token rule (ST-6):** no free value in Simple mode; Advanced mode keeps ADR 0009's off-theme hex on the colour controls.
- **Apply Look to Every… (2.27, ST-4):** the editor copies the group's values, every field whose `optionGroup` is `appearance`, from one item to every other of its type, on the page or the site (`apps/desktop/src/renderer/clipboard/apply-look.ts`). A field added to the group is copied with no change there.

### Titles, text and buttons

`src/typography.tsx` is the one source of the catalogue's title, body-text and button classes, where the theme's type scale (2.3) lands. A test renders every component in each layout and fails on any other title, running-text or button classes.

- **Titles:** `<SectionTitle>` (a section's h2), `size="page"` (the Hero's h1) or `size="small"` (h3), from `TITLE_CLASSES`. The Heading element uses the same classes. A level never skips one (#1922): in the section whose title is the page's h1, its small titles are h2, and a title in a Footer column is h2 (`level="h2"`, as `FooterColumnTitle` sets it). Only the tag changes, never the classes.
- **A section's header:** `<SectionHeader title text align>` (#1997) draws its title and its intro (`SectionIntro`) under it, in a wrapper aligned `start` (the default), `centre` or `narrow` (centred at a readable width above a grid of cards), or `bare` in a column of the section's own. Its fields are `TITLE_FIELD` and `TEXT_FIELD` from `frame.tsx`. A section that gains a text later spreads `OPTIONAL_TEXT_FIELDS` into its fields instead (#2966): a **Text under the title** switch, off unless it's set, and the text, whose default is starter wording. Pass `showText={values.showText === true}`: while it's off neither the canvas nor the export draws the text, so no saved site changes. Every section with a title and an intro draws them with it, so a change to how they draw is one edit; a section with a title alone draws `<SectionTitle>`, and the Hero (the page's title) and Call to action (a larger lead) draw their own.
- **A small line:** `<SmallLine text look>` (#1640) draws one short line of plain text: a `note` (the default) under a button or a row of cards, or an `eyebrow` over a title. Use it for any new small line of a section or a card, with `smallLineField(label)` from `frame.tsx` as its field and a placing class (`className="mt-3"`), after the alignment of what it's in. It draws nothing when it's empty, so a section that gains one changes no saved site. A note is faded, and an eyebrow in the main colour, only where every theme's can be read: `defineSection` says what the section's text sits on (`TextGroundContext`), and over a picture, in a section whose background or text colour the person has set, or on a card in a brand colour each takes the colour of the text around it. Never name a field `note`, or anything else every element keeps for itself (`RESERVED_NODE_PROPS`): the person's private note would be drawn on their site, so Pricing's is `planNote` (#3010). It holds no link: a line that needs one is a rich text field, drawn with `<BodyText>`. A longer text under a title is `<SectionHeader>`'s. `src/small-line.example.tsx` shows both looks.
- **A mark in the main colour:** `useMark()` (#1589) gives the classes for an icon (`mark.icon`) and for running text whose bulleted lists have ticks (`mark.ticks`, on `<BodyText>`): the main colour on one of the page's surfaces, and the text's colour on any Background or overlay that isn't one, on paper apart (#2979). Pass `true` for a mark in a box its component fills with a surface. Another mark, such as Steps' dots, goes through `useMarkColour()("before:bg-primary", …)` in `src/on-ground.ts`. An element that is a mark itself, as the Icon is (#3009), passes its values as `own`, so its own Background counts too; with `graphic: true` and _Same as theme_ as its Colour (`followsGround`), it doesn't get the text's classes for that Background as well. Never write `text-primary` on a mark yourself.
- **Running text:** `<BodyText>` for paragraphs (`BODY_TEXT_CLASSES`), with a placing class if needed (`className="mt-4"`).
- **Buttons:** `<ButtonLink label link context kind>` for a link drawn as a button (nothing when its label is empty), or `BUTTON_CLASSES` for other buttons: `primary`, `primarySmall`, `primaryLarge`, and the icon buttons `icon`, `iconSmall` and `menu`. Placing classes come after them (`` `${BUTTON_CLASSES.primary} hidden md:inline-flex` ``).
- **A button on a Background** (#2979): `<ButtonLink>` draws an outlined button in the text's colour where what it's on isn't one of the page's surfaces. Any other button's classes go through `useOnGround()` from `src/on-ground.ts`. A filled button gets an edge there where its fill looks like what it's on (#3015): the hook names the two and the theme's stylesheet compares them. Its `place` says what the button is on, when that isn't the section or element around it: `"box"` in a box filled with a surface, `"band"` on a dark band of the section's own, `"header"` in the Header's bar, `"overlay"` over a Hero's picture. A Button passes its values as `own`, so its own colours and border stay. An element whose own Background is round its button calls it in a component of its own inside, as `PayLink` in `catalogue/commerce.tsx`: its `render` is still outside that Background. `src/on-ground.test.tsx` draws every component on a Background and fails on a button or a mark that is still in the main colour there; a new component with one joins its `KNOWN` list.
- **What the keyboard is on** (#3087): every control has one ring, a dark line between two light ones (the other way round in a dark palette), in the browser's own two colours, which is told from any colour and any picture. The theme's stylesheet (`packages/themes/src/control-rules.ts`) draws it round every button, form field, tick box and question. Give `RING_CLASS` (from `@webforge/model`) to anything else a visitor can press that isn't words alone: a linked picture, a logo, an icon, a strip that scrolls. A link of words alone needs nothing: its line is in their colour. In what a component of the site's own or Custom Code wrote, words alone keep the browser's ring, as they can be on a fill of their own. A picture that opens larger where its frame may cut the ring off takes `RING_INSIDE_CLASS`, unless its width is its file's (`w-auto`), which the line would add to, and controls under 12 px apart take `[--wf-ring-reach:4px]` round them. Never colour a ring for a place. `src/focus-rings.test.tsx` fails on a control in a story with neither.
- **A form field's edge** (#3093) is the theme's too: `input`, `textarea`, `select` and `checkbox` have one that's told from the page's surfaces and from their own fill. Don't give one a border or a Background yourself.

### Cards that take turns

A row's cards can take the theme's three colours in turn: Brand, Accent, Second accent and again, each with the text colour the theme pairs with it (#1641). `src/card-colours.example.tsx` shows every kind of text and mark on such cards.

- **The row** has the class `CARD_TURNS_CLASS` (from `@webforge/model`) on its slot, while its setting is on.
- **Each card that takes a turn** draws with `cardColours(true, around)` from `src/card-colours.ts`, and any other with `cardColours(false, around)`, which is how cards draw today; `around` is `useContext(TextGroundContext)`, so a plain card's small line isn't faded in a section whose Text colour the person chose. It gives the classes for the card's root and fainter text, and what to give `TextGroundContext` around the card's contents. Wrap those in `<OwnGround ground="turned">` too, so its marks (`useMark()`) and buttons take its text's colour. A plain card's classes for its root go through `useBox()` (_A card or another box_, below); a turned card's don't, as it has a text colour of its own. The card's root must be the row's own child.
- **The colours are the row's to give**, in the site's stylesheet (`cardTurnRules` in `@webforge/themes`), as a card doesn't know its place. Only cards that take a turn are counted, so a featured plan, or a card that isn't published, moves no other card's colour.
- **It declares `ownSurface`** with `draws: "turns"`, for the same values.
- **A section's _Card colours_** (#1571) is all of this in one place, `src/card-turns.tsx`: spread `CARD_COLORS_FIELD` as `cardColors`, hidden in layouts without cards (`withCardColors`, where only _Cards_ has them); wrap the slot in `<CardTurns value={…}>` and give it `turnsRow(classes, turned)`; wrap what the card's `render` returns in `<TurnedCardGround>`, and take the card's classes from `useCard()` in a component inside that, which declares `ownSurface: CARDS_SURFACE`. A List's _Tag colours_ is the same choice.
- **A card in the other palette** (#1592), as Pricing's reversed plan is, draws with `flippedCard(values.colors)`, its section's _Colours_: the reversed colours on the page, and the page's in a _Reversed_ section. It gives the root's classes and an attribute for it. Wrap what the card holds in `<TextGroundContext value="surface">` and `<OwnGround ground="page">`, and declare `ownSurface` with `draws: "flipped"`. Never name the theme on a card yourself: that also sets a hover's speed back.
- **A card with colours of its own sets its background and its text together:** the theme promises that text can be read on a colour only with the text colour it pairs with it.

### Images that take turns on either side

Rows of an image beside its text can put every other image on the right, as Features' _Rows_ do (#1635).

- **The list** has the class `PICTURE_ROWS_CLASS` (from `@webforge/model`) on its slot, or `PICTURE_ROWS_RIGHT_CLASS` to start on the right.
- **Each row with an image** has `PICTURE_ROW_CLASS` on its root, which must be the list's own child. Only those are counted, so a row without an image doesn't put two in turn on the same side.
- **The image's part of the row** takes its side with `order-first md:order-[var(--wf-picture-side,-1)]`: the site's stylesheet (`pictureRowRules` in `@webforge/themes`) sets the variable, as a row doesn't know its place. Write the text first, so a screen reader hears each title before its image.
- **On the canvas**, a row that shows a place for a missing image has `PICTURE_PLACE_CLASS` instead, counted among the other places.

### A frame round a screenshot

`<FramedPicture frame image alt sizes className>` in `src/device-frame.tsx` draws a browser window or a phone round an image (#1636), with `FRAME_FIELD` as its field and `drawnFrame(value)` to read it. Pass the `sizes` the image would have without a frame: a phone works out its own. The frame decides how the image is cut, so hide or explain any setting of the image's shape while there is one.

### What the editor and Site Check read from it

Code outside the catalogue never names a component type (#982), so a new component is counted and shown as its definition says:

- **`mainHeading`:** a component that writes the page's main heading, `<h1>`, says how, by its own fields. Site Check counts one per page by it (`mainHeadingsOf`). `pnpm catalogue-data` carries it into the catalogue as data. A component whose contents never write it sets `noMainHeading` (a Footer column), and `pageHeadings` counts nothing in it; what it holds draws a lower level there: in `FooterColumnContext` every Heading is an `<h2>`, whatever its size, so its size sets its look there but not its level (#1922).
  - The text in `field` is the heading while the fields in `when` have those values: `{ field: "text", when: { size: "large" } }` on the Heading, `{ field: "title" }` on the Hero.
  - With `html: true`, each `<h1>` in `field`'s own HTML counts: `{ field: "code", html: true }` on Custom Code.

  A section that draws its title with `SectionTitle size="page"` writes one, and needs this. A test renders every component in each of its own options and fails when the `<h1>`s it draws aren't what its `mainHeading` says.
- **`titleField`:** set by `defineSection` for a titled section with a `title` text field and no `mainHeading`; nothing to add. On a page with no main heading of its own, the first section with a title draws it as the page's `<h1>` in a section title's look (#1173): `SectionTitle`'s default size does it, from the render context's `pageHeading`. One function, `pageHeadings`, chooses that section for the canvas, the export and Site Check. A test fails for a section whose `title` doesn't become the `<h1>` that way, so draw a section's title with `SectionTitle`.
- **`subtitleField`:** set by `defineSection` for a titled section with a `text` field, which `SectionIntro` or `SectionLead` draws under its title; nothing to add. The colour field and Site Check measure the subtitle's colour only on a section that has one. A test draws each section and fails when it shows a subtitle it doesn't say it has (#2945). The five subtitle settings of _Style this ‹component›…_ are on every titled section, and hidden (`hiddenFieldsOf`) while it draws no subtitle: it has no `subtitleField`, or its _Text under the title_ is off. A value already stored is kept (#2947).
- **What a colour field colours** (#2945) is in one list, `COLOUR_FIELDS` in `text-colour-fields.ts`: the element's own text or drawing, a section's title, its subtitle, the ground under it (a background, a gradient's end) or its border. `colourUseOf` reads it, for the colour field's warning and Site Check alike, and measures nothing for a ground or a border. The text on a ground someone chose is `textsByColour`'s (#2980), which says the field to blame: a new text field goes in its `TEXT_FIELDS`, or a test fails. A field that colours a ground draws one of the person's own colours as chosen in reversed sections, where every other draws it fitted to their surfaces (#2946); its class must start with `bg-`, `from-` or `to-`. A test fails on a colour field that isn't in it.
- **`ownSurface`:** a component that draws itself on a colour of its own, besides its Appearance's, says which, by its own fields (`when`) and, for a child, its parent's (`whenParent`); the first that matches counts, and a field not set counts as its default (#1641). Site Check and the colour field then measure text in it on that colour (`ownSurfaceOf`). `draws` is one of:
  - `"turns"`: a card that takes the theme's colours in turn, drawn with `cardColours` (_Cards that take turns_, above).
  - `"none"`: nothing, for a setting of its parent's that takes away a box a row after it says, as an FAQ's _Lines_ does.
  - `"flipped"`: a card in the other palette, reversed on the page and in the page's colours in a _Reversed_ section.
  - `{ tint: "primary/20" }`: a see-through theme colour over one of the page's surfaces (#1574), as a List's tag has; on anything else the component draws no fill. What draws it asks `takesTint`, as what measures it does.
  - `{ ground: "base-200" }`: a theme colour its layout fills it with (#2935), as a Call to action's banner is on `neutral`. A section whose `frame` has a `bg-…` class needs one for each layout that does: a test compares them with the frame in every layout, _Colours_ and overlay colour.
- **`collects`:** a component that collects anything from a visitor says what, by its own fields: `{ what: "message" }` for a message posted through Site Settings' form service (the Contact form, Form), or `{ what: "signup", addressField }` for an email address posted to the person's own service's address in that field (the Newsletter's `action`). Its `emailNameField` names the field a service reads and visitors don't, which Find & Replace leaves alone. A sign-up takes its fields from `SIGN_UP_FIELDS` and its form from `NewsletterForm` (`catalogue/forms.tsx`), as the Newsletter and the Hero do (#1637). With `when`, only while those fields have those values; a field not set counts as its default. Site Check's forms and privacy-page checks find forms by it (`collectsOf`), never by a component's name (#1643), so a new form is checked as soon as it declares itself. `pnpm catalogue-data` carries it into the catalogue as data. A `when` value can be text or a toggle's `true` or `false`.
- **What else Site Check and the export read** (#1995), each by the component's own fields, carried into the catalogue as data by `pnpm catalogue-data` and read through `component-facts.ts`, never by its name. `pipeline/src/component-names.test.ts` fails on a component's type name in Site Check's rules or the export:
  - **`embedsThirdParty: true`:** it shows something from another site that may set cookies (the Video and Map, as sections and elements). The cookie policy says so.
  - **`ownCode: { field }`:** the field holding its own HTML, CSS and script (Custom Code's `code`). Site Check checks it for external files and its words count as used CSS; the export writes it as it is. Name it in `model`'s `OWN_CODE_FIELDS` too, with the same field: the trust prompt and the build's gate read that list, as main's start-up doesn't load the catalogue, and a test fails while the two differ.
  - **`sells: { linkField }`:** the field holding its payment link (the Buy button's `link`). Site Check checks it's there and secure.
  - **`expires: { lastDayField }`:** the date field after which it's out of date (the Announcement bar's `lastDay`). Site Check tips to delete it.
  - **`showsBusiness`:** which of Site Settings' business facts it shows (`hours`, `contact.address`, `contact.phone`, `contact.email`), each with `off`, a toggle that hides it when `false`, and `ownField`, a field whose own value it shows in Site Settings' place. A field not set counts as its default. The page's structured data says only what the page shows (Opening hours and contact, Contact buttons).
  - **`ratings: ["rating"]`:** its fields that hold a rating someone gave (a testimonial's, a slide's, the Testimonials section's overall one), each a `select`, `RATING_FIELD` or `OVERALL_RATING_FIELD` and drawn by `Stars` (`stars.tsx`), and a text beside one ("from 120 reviews"). Either, when an AI writes it, is always marked as an example, and Site Check lists it until it's checked (#1532). Never declare one to search engines: a business can't mark up ratings of itself.
  - **`saidBy: { fields: ["quote", "name", "source"] }`:** its fields that hold what somebody said, who they are and where it's from (a testimonial's, a Quote's). What an AI writes in one is always marked as an example, even without a detail in it, and Site Check lists it until it's checked (#1533). With **`samplesAreExamples: true`**, its samples read as real ones, so those an AI's element keeps are marked too (a testimonial's); without it, they only ask for words, and Site Check's `STARTER_PROMPTS` lists them.
  - **`listsDishes: true`:** it lists dishes (Menu). A food business's structured data links to the first page with one as its menu (#3044).
  - **`listsPrices: true`:** it lists prices (Pricing). A restaurant's structured data links to the first page with one as its menu, when no page lists dishes.
  - **`opensPage: true`:** it's made to open a page (the Hero). As a page's first section, its settings lead to the Header's **Background** (HH-1).
- **`sample`:** props drawn over its `defaults` in its Add panel preview only, where its defaults leave it empty (a Gallery's six images, #1175). Nothing from it is placed on a page. Slot nodes need ids of their own. The preview also gives every section sample contact details, opening hours and posts, so a section that shows the site's needs no sample for them.
- **`studioSample`:** its place, from 1, on Theme Studio's sample page, the sections drawn with a theme's colours, text and styles (the Hero, Features and Call to action).
- **`floats`:** `true` for a section that stays in the screen's corner at its own size on a site, whatever its place (the Contact buttons, pinned by the export). The Add panel's and Theme Studio's previews of the library's section draw it at its own size, as an element, not as a page scaled down to the preview's width (#1725). A shared copy of it in the Add panel is still drawn as a page, as every shared section is.
- **`themeControls`:** what Theme Studio shows with it.
  - **`buttons`:** the buttons' tokens beside its look (the Button).
  - **`cardStyle`:** it's the section drawn for the theme's card style (Features).
- **The Header and Footer** are the `layout` place, which the commands read: neither can be removed.

### What `defineComponent` refuses

As it types (R7), and again as the module loads for specs typed loosely:

- **A default for nothing:** every default is for a field.
- **A default that isn't a choice:** a `select`, `spacing` or `slider` default must be one of its choices.

As the module loads:

- **No display name (D2):** every component has a label, already translated.
- **No icon, or one Lucide doesn't have by that name now (#1753):** every component has one of its own, a child and a preset too.
- **A free value as a style (C4):** a field in the Style group, given or by its kind, must be a design token. That means `select`, `toggle`, `slider`, `color`, `spacing` or `box`; never a typed value. The one exception is a `box` side, which also takes whole px from 0 to 400, typed in Advanced mode (C4a, #1830); `field-values.test.ts` holds it to exactly that.
- **A free value per device (F-ED-4):** only design tokens may be `responsive`.
- **Broken choices:** a `select`, `color`, `spacing` or `slider` field must offer choices, each once, and its default must be one of them.
- **A missing behaviour:** each name in `behaviours` must be a file in `src/behaviours/`.
- **A clash with variants:** with `variants`, no field of its own may be named `variant`.
- **A section without its frame (2.19):** `place: "section"` must come through `defineSection`, which refuses a field of its own named `padding` or `margin`.

### Fields

`FieldDef` in `src/schema.ts` lists the kinds. `FieldValue` says what `render` gets for each, and `StoredValue` what a site file stores. A field shared by several components is a constant with `as const satisfies FieldDef` (like `PADDING_FIELD`), so it keeps its kind and the components' values stay typed.

- **Content:** `text` and `richtext`, which can be edited on the canvas with `inline`. The Edit panel edits a site's own component's `richtext`; of Webforge's own, which need `inline`, it shows only the one an item hides while it's closed, named by the item's `foldedField` (#3043). `text` can also be bound to a Site Settings value with `bindable`.
- **Media and links:** `media` and `link`.
  - **`media`** is an image from Media. Write the field as `pictureField(t("field.image"))` (`src/picture.tsx`, #1642), under the component's own label.
    - **A picture drawn as it is:** draw it with `<PlacedPicture placed={values.image} context={context} sizes="…" className="…" />`. It takes the alt text set for it, else Media's, and keeps an empty one empty, as a decorative picture's is. It draws nothing until a picture is placed, or once that picture has gone from Media.
    - **A component that lays out the rest by whether there is a picture** (the Hero's gradient, Image & text's grid, the Buy button's link description): `const picture = pictureToDraw(values.image, context)` gives the picture and its alt text, or none, and `<Picture {...picture} sizes="…" />` draws it. Ask once: in the export, each ask for a picture that has gone from Media adds a warning to the report.
    - **A component that draws more round it** (a space on the canvas until a picture is placed, alt text from a caption or a name, a link round it, as Image, Gallery and Logos do): `placedPicture(values.image, context)` finds its picture, or none, and `Picture` draws it.
  - **`link`** is rendered with `linkAttributes`.
- **Options labelled by key:** `optionsOf("field.columns.", COLUMNS)` (from `@webforge/i18n/components`, #2578) gives a select's options, a slider's steps or a section's layouts, each labelled by its key in the catalogue. The prefix ends in a dot, and a key the catalogue lacks doesn't compile. The editor's own option lists use it too.
- **Icons and code:** `icon` (one of Lucide's icons by name, chosen in the icon picker and drawn as inline SVG) and `code` (code the person writes themselves, Custom code's HTML, edited in a monospace box, never on the canvas).
- **Repeating content:** `list`, for repeating plain values.
- **Bound to a value elsewhere:** a field's binding is stored in the element's `props.bindings`, not in the field. A `bindable` text field shows a Site Settings value (1.17); in a collection's design, a text field, or a `richtext` or `media` field marked `itemBindable`, shows a field of the item the page is (6.10a, ADR 0025). Render such a field with `boundText` or `boundImage` (`src/bindings.ts`), never by reading its value directly.
- **Containers:** `slot`, for elements inside. Give a slot `accepts: "element"` to take every element, or `allow` for a fixed set (an FAQ's questions).
  - **Laying out a slot's elements:** pass a class to the slot (`<Items className="grid md:grid-cols-3" />`). It goes on the element that holds them, Puck's drop zone on the canvas and a `<div>` in the export, so a grid lays them out alike in both. A class on an element around `<Items />` would reach only the drop zone on the canvas.
  - **Cards in rows:** use `CARD_ROWS` (`card-rows.ts`) rather than a grid. It wraps rows of cards a column wide each and centres a last row that isn't full, so one or two Pricing plans sit centred and a fourth feature under three is centred under them (#1372). Each card's width is on the slot's direct children, which on the canvas are Puck's wrappers. Add the column count and gap you need there, as a literal string, with the widths in the theme's spacing unit (`var(--spacing) * 12` for the two gaps of a `gap-6` row of three), never in rem: a theme's Spacing changes the gap, and a rem width then wraps three cards to two. On the canvas a slot whose class has `flex-wrap` takes drops both ways, as a grid does, where Puck would read a flex row as running left to right only.
    - **Heights (#1511):** the cards in a row are the same height, as the browser stretches a row's items. On the canvas the canvas's own styles make each card fill Puck's wrapper, which is the item there (the engine's `WRAPPING_ROW_ELEMENT`). Don't put `h-full` on a card: on the site it stops Chromium stretching it. `items-start` on the row draws each card at its own height.
    - **Every row alike:** only Features' cards layout has **Card height**, and with _Same height_ its row is `threeGap6EveryRow`, a grid from `md` whose rows are as tall as the tallest, with rules that count the cards to centre a last row of one or two. They count the row's direct children, so while a card is dragged on the canvas Puck's placeholder is counted too, and the last row can shift until the drop. Its other layouts, and Pricing, Team and Stats, keep each row as tall as its own tallest card. A new row like that needs its own pair of counting rules for its column count.
  - **A slot that is a list:** `<Items as="ol" />` (or `"ul"`) makes that element the list, for children that are each an `<li>` (a Steps section's steps). On the canvas each child still sits in Puck's wrapper inside the list, so lay the list out with a grid or flex on the list itself, never a rule for its own `li`s (daisyUI's timeline, `> li`). A List keeps its `<ul>` or `<ol>` round the slot, as its Appearance goes on it, so its `space-y-2` reaches only the drop zone there: the engine's `SPACED_LIST_ITEM` puts that space between the items on the canvas (#3201).
- **Shown or usable only with some values:** `shownWhen` hides a field in the Edit panel while it would change nothing, keeping its value for when it shows again (an Image's _Height_, only while its _Shape_ is _Set height_ on some device; read through `fieldsHiddenBy`). `unavailable` shows it disabled instead, with a sentence saying why (a List's style while an icon takes the markers' place).
  - `shownWhen`'s second argument, `FieldSite`, also has `parent`: the type and values of the element holding this one, never one further out, and none for a section. It is read-only, as the Edit panel fills it from the selected element's parent.
  - A field shown only from some number on, its own or its parent's, goes in the component's `shownAtLeast` instead (6.16c): a Table's headings past its _Columns_, and its rows' cells by `of: "parent"`. That's data, in the catalogue as data, so Site Check skips those fields as the Edit panel hides them. The component draws only those shown. The Edit panel also leaves them out of a list of the child's elements (the Table's _Rows_).
  - A field that others' values hide goes in the component's `hidesWhen` (#1635): `{ when: … }` hides it while they match, `{ unless: … }` hides it unless they do, by its own values or, with `of: "parent"` on a child, its parent's. It's data too, so the export and Site Check leave the field out as the Edit panel does. **Use it for whatever the element's values decide.** `shownWhen`, a function Site Check can't read, is for what the site decides (its logo, its menu), or for what no match on values can say where nothing checks the field.
  - A slot of rows is drawn `as="tbody"` (a Table's), as a slot of list items is drawn `as="ol"` or `"ul"`. On the canvas, Puck wraps each row in a `div`, which a rule in the engine's canvas styles (`chrome.tsx`) draws as the row: the `<tr>` passes its cells through, so they lay out in the wrapper and take the pointer for it. Put a row's lines and spacing on its cells, not on the `<tr>`, which has no box on the canvas.
- **Where visitors' money or details go:** mark a field that holds such an address `sensitive: true` (a Buy button's _Payment link_, a Newsletter's _Form address_). An AI app's change to it then always asks the person first, naming where it sends visitors now and would (S18, #658). Run `pnpm catalogue-data` after marking one.
- **A button's link:** a `link` field that a button opens names the text field labelling that button, `button: "buttonLabel"` (a Hero's, a Button's). Draw the button with `ButtonLink` (`src/typography.tsx`): with text and no link it is left out of the export, never a link to `#`, and drawn disabled with a hint on the canvas; Site Check's _Buttons without a link_ lists it (#1256). Run `pnpm catalogue-data` after adding one.
- **Spacing:** padding and margin per side use `box`, with `PADDING_FIELD` and `MARGIN_FIELD` from `frame.tsx`, rendered by `boxClasses` and `marginClasses`.
  - Every section takes both.
  - Every element takes `margin: MARGIN_FIELD`, since its sides are its section's.

### Repeating items: a `list` or child elements

- **Child elements (slot plus child):** use these when an item has an image, a link, its own spacing, or text people should edit on the canvas. Examples are an FAQ question, a Carousel's slide (2.10), a testimonial with a photo or a gallery image.
  - The items are components of their own with `place: "child"` (`pnpm new-component <Name> --place child --help-page <page> --icon <icon>`).
  - The parent holds them in a slot that `allow`s just that type.
  - The Edit panel still edits them as a list, and each one gets a row in Layers.
  - **What the section tells them:** `createItemsContext<Layout>(fallback)` (`src/section-items.tsx`, #1997) gives the provider the section wraps its items in, with its layout and its cards' hover effect (`hoverClasses(values)`), and the hook each item reads them with: `const [CardsItems, useCardsItems] = createItemsContext<CardsLayout>("cards");`. For anything more, `createFactsContext<Facts>(fallback)` beside it gives a provider and a hook for facts of the section's own, each a text or a yes or no (Pricing's list style and highlighted plan).
  - **What it's placed with:** `starterItems(type, idPrefix, props)` gives the starter items in its `defaults`, each with the id `<idPrefix>-<n>`, so a new section is edited rather than built. A stored site keeps those ids until the section is placed, so a list's prefix and count never change (`sections.golden.test.tsx` pins the defaults of the sections and elements there were when they took it). A preview's `sample` items use it too.
  - **A card or another box:** something filled with one of the page's surfaces (`bg-base-200`) takes its classes through `useBox()` (`src/box-text.ts`, #2965). Its text is then in the page's colour over a section's picture too, where the text around it is in the overlay's, and on a Background someone chose. A box with only a border, or with a text colour of its own, doesn't. It declares it too, as `ownSurface: [{ draws: { box: "card" } }]` (`"base-100"` or `"base-200"` for one filled with that surface in every theme), with `when` or `whenParent` for the layouts that have it, so the Edit panel and Site Check measure its text on the box (ADR 0031). A test in `own-surface.test.ts` fails on a child element that draws one and doesn't say so.
  - **Something in a colour of its own, straight on the section:** text takes the colour of the text around it, which follows a Background someone chose (`src/text-on-background.ts`, #2974). What doesn't by itself, such as a mark in red or a tick in the page's text colour, asks `useByText()` (`src/box-text.ts`) for its classes on each device, from the colour of the text around it and whether someone chose that. An icon's button is an `IconButton` (`src/icon-button.tsx`), which does. Read either in a component the `render` draws, not in the `render` itself, which runs outside its own section.
- **A `list` field:** use this for short plain values, such as opening hours or a price list's lines.
  - Its items can only hold `text`, `select`, `toggle`, `slider`, `color` and `spacing` values (`ListItemFieldDef`), edited in the Edit panel's rows, not on the canvas. A site's own component's list may also ask for `media`, `link` and `richtext` (#2942), as its items have no elements of their own to edit on the canvas. The rows edit those too, so a list of Webforge's could use them, but an item with a picture or a link is better as a child element (above).

**A section with items, end to end:** a Cards section whose cards are laid out as a grid or a list, with a hover effect, placed with two cards. These lines are `src/section-items.example.tsx`; its test draws them, and fails when this page's copy differs. `pnpm new-component --place section` leaves items out on purpose: most sections start from a header, and add items like this when they need them.

```tsx
// Its words are the Features family's, to keep it short; a family of its own adds its strings
// to a file of its own, as above.
const CARDS_LAYOUTS = ["cards", "list"] as const;
type CardsLayout = (typeof CARDS_LAYOUTS)[number];

// What the section tells each card: its layout, and its cards' hover effect.
const [CardsItems, useCardsItems] = createItemsContext<CardsLayout>("cards");

/** A card, as its section's layout draws it. */
function CardView({ title, text }: { readonly title: ReactNode; readonly text: ReactNode }) {
  const { layout, hover } = useCardsItems();
  // Its text is in the page's colour, over a section's picture too (#2965).
  const box = useBox();
  return (
    <div
      className={box(
        `site-card rounded-box bg-base-200 p-6${layout === "list" ? " md:flex" : ""}${hover}`,
      )}
    >
      <SectionTitle size="small">{title}</SectionTitle>
      <BodyText className="mt-2">{text}</BodyText>
    </div>
  );
}

const card = defineComponent({
  label: t("element.feature"),
  icon: "star",
  place: "child",
  fields: { title: TITLE_FIELD, text: TEXT_FIELD },
  defaults: { title: t("starter.featureTitle"), text: `<p>${t("starter.featureText")}</p>` },
  render: ({ values }) => <CardView title={values.title} text={values.text} />,
});

const cards = defineSection({
  label: t("section.features"),
  icon: "star",
  name: "cards",
  variants: optionsOf("field.featuresLayout.", CARDS_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.features"), allow: ["Card"] },
    // Every card alike under the pointer.
    ...CARD_HOVER_FIELDS,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.featuresTitle"),
    text: `<p>${t("starter.featuresText")}</p>`,
    // Placed with two cards alike, ids card-0 and card-1.
    items: starterItems(
      "Card",
      "card",
      Array.from({ length: 2 }, () => ({
        title: t("starter.featureTitle"),
        text: `<p>${t("starter.featureText")}</p>`,
      })),
    ),
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader title={values.title} text={values.text} align="narrow" />
        <CardsItems layout={values.variant} hover={hoverClasses(values, "card")}>
          <Items
            className={values.variant === "list" ? "grid gap-4" : "grid gap-6 md:grid-cols-3"}
          />
        </CardsItems>
      </div>
    );
  },
});
```

### Rendering

- **Markup:** daisyUI 5 component classes and Tailwind utilities only, chosen from the field's token, never built from what the person typed.
- **Class names in full:** write each class out (`"md:grid-cols-3"`), never assembled (`` `md:grid-cols-${n}` ``), so the Storybook's Tailwind scan finds it, and so the code reads as the HTML it gives.
  - The export and the canvas compile the classes in the rendered HTML, so they don't need it.
  - `boxClasses` is the one exception: its classes are listed for the Storybook (`@source inline` in `.storybook/sources.css`, which a test keeps complete).
- **Static HTML that works without JavaScript:** an FAQ's question and an Accordion's item are each a `<details>`, drawn by `<Disclosure>` (`src/disclosure.tsx`), and a menu shows on focus until its script runs. `Disclosure`'s `group` gives a set of them one `<details name>`, unique on the page, so opening one closes the others with no script. Its `opening` says whether the list's first item starts open and which icon is on which side (`Opening`, #1542), and its `look` draws a box or leaves lines to the list (`disclosureLines`, #1606). An item that draws itself differently when a visitor sees it first sets `asksIfFirst` in its definition and reads `useIsFirstShown()`: the export and the canvas both tell it, past any item set to Don't Publish. A click on the canvas doesn't open an item, so an item whose rich text is hidden while it's closed names that field in `foldedField`, and the Edit panel shows it too (#3043); a test of the catalogue fails when one doesn't.
- **Reading order is the document's order:** the keyboard and screen readers follow the HTML, not where the layout puts things. CSS columns (the Gallery's "Natural shapes") fill down each column, so its items read down the first column, then the next; a grid reads along each row. Prefer a grid where the order matters, and say so in the component's description where it doesn't.
- **Behaviours:** a component that needs a script names it in `behaviours`. Each is a plain, readable classic script in `src/behaviours/<name>.js`, a self-contained IIFE (decisions X1, X4). The export's `webforge.js` includes only the behaviours its pages use.
  - **Type-checked as written (R7):** `tsconfig.behaviours.json` checks each file with the DOM's types (`checkJs`), with no `@ts-check` line, so sites get the script as it is. Give the types TypeScript can't work out in JSDoc (`/** @param {boolean} open */`).
  - **Unit-tested:** `src/behaviours/<name>.test.ts` renders the component with the export's renderer into a happy-dom page of its own, runs the script on it, and checks what it does: `aria-expanded`, the focus, Escape.
  - **The test kit** (`src/component-test-kit.test-helper.ts`, #1982) is where those tests start: `openWindow(options?)` gives a happy-dom window that closes after the test (so open it inside a test, never at a `describe`'s level, in `beforeAll` or as the module loads), `pageOf(html)` a page of it to query, `renderComponent(type, props?, context?)` a component over its defaults as the export renders it, and `runBehaviour(name, window, globals?)` runs a script with the window's `document`, `window` and DOM names, `globals` adding or replacing one (a fake `IntersectionObserver`, `ResizeObserver: undefined`). Use it rather than a window list or a `new Function` of your own. It imports Vitest, so only this package's tests take it.
  - **Its words:** a script that fills a message in itself ("{n} of {total}") gets it from a data attribute, written with `template("siteText.slideOf")`; `t()` would want its params now (B10).
  - **Its attributes are the export's own:** name the ones a behaviour reads `data-wf-<name>`. Advanced mode can't set `data-wf-*` (nor the consent banner's `data-measurement-id`), and a site file that has them opens without them (#650), so an element of the page can't stand in for one a component or the export wrote.
  - **After adding or changing one, run `pnpm behaviours`.** It writes `src/behaviours/index.ts`, the scripts as strings, so the package loads without Vite. A test fails while it's out of date.
  - **One that shows what a link goes to** (a tab, a fading Carousel's slide) follows the page's `#anchor` on `hashchange`, and on `wf-same-link`, which `same-link.js` sends when the link followed is to where the page already is: a browser says nothing then. Add it to `NEED_SAME_LINK` (`src/behaviours.ts`), and the pages that use it get `same-link` too (#2984).
  - **In a site's own component (#2164):** it can't name one in `behaviours`, nor write an attribute one reads. It marks a place with a helper of `@webforge/component`, and `fillHoles` (`src/own-fill.tsx`) writes the markup there after the cleaning. To offer one more: its name, its tag and where it may go in `PARTS` (`src/own-parts.ts`), its markup in `framesIn` (`src/own-frame.tsx`), shared with the built-in component's as `carouselFrame` and `tabsFrame` are, its length in `FRAME_LENGTHS` and when it's used in `behavioursIn` (both `src/own-cleaned.ts`), and its helper and words in `packages/component`, whose contract then gets a new number, as version 1 is closed (#2165). ADR 0028's amendment of 29 Dec 2026 says which aren't offered, and why.
- **No external requests (C8):** icons are inline SVG, and fonts and images come with the site.
  - **Forms** (F-CM-1, F-CM-6) are plain HTML that posts without a script: `<SiteForm>` around `<FormField>`s (`src/form.tsx`), which adds the honeypot (B6) and the submit button. `formAction(context.formService)` turns Site Settings' form service into where it posts, or why there's nowhere to send (no service, Netlify Forms until 3.7, an address that isn't `https://`; `httpsAddress` is the one https check). A form with nowhere to send has no `action` (it would post to the page itself), its button is disabled, it's marked `data-wf-form-unset` with the reason for Site Check (3.7), and `context.formHint` says on the canvas what to do. Give each field an id unique on the page: the component's `id`, then the field's name.
  - **Embeds** (a video or map from another site, F-CM-4) draw `<EmbedFrame>` (`src/embed-frame.tsx`) with an address from `videoEmbed` or `mapEmbed` (`src/embed.ts`), and name the `embed` behaviour. The page shows a placeholder and asks nothing of the other site until the visitor clicks; the behaviour then loads the player or map, from the addresses `EMBED_SOURCES` starts only. Without JavaScript the placeholder's link opens it on its own site.
  - **Slides** return `carouselFrame({ … })` (`src/carousel-frame.tsx`) with their own children in it (called, so its `<section>` is the component's root, where its Appearance and Advanced options go) and name the `carousel` behaviour (#1646): the strip that swipes without JavaScript, the arrows, the pause button (`autoplayMs`), the dots (`dots`, one of `CAROUSEL_DOTS`) and the fade (`change`). Each child is a slide and must be a `<div>`, as the script gives it `role="group"`, which a `<figure>` with a caption may not take (#1156); one as wide as the strip has `CAROUSEL_SLIDE_CLASSES`. With several in view the arrows move by what's in view, or by one with `step="item"`.
  - **Anything that moves by itself** has a `<PauseButton>` (`src/pause-button.tsx`), which stops it and starts it again (WCAG 2.2.2): its script finds the button by `attribute` and sets `data-playing` on its Tailwind group. A new group is a line of literal classes in that file.
  - **A line that runs sideways for good** is drawn by `<MovingStrip>` (`src/moving-strip.tsx`, #2093), which has the button: the component spreads `STRIP_FIELDS` and `STRIP_DEFAULTS` and names the `strip` behaviour. Its child is one element holding the things that move. It stands still on the canvas, on paper, for less motion and without the script, so draw it there as lines that wrap.
- **Context:** `props.context` resolves links, images and settings. On the canvas they go nowhere; in the export they're the site's.
- **Edit-only previews (UX-26):** what the canvas can show that a site never shows by itself, such as the Header's small-screen menu open (_Show mobile menu_). A component reads `context.previews` and marks what it draws for one with `PREVIEW_ATTRIBUTE` (`data-webforge-preview="mobile-menu"`). `renderNodesToHtml` renders without previews, so none reaches a site; a test renders every component with every preview on and checks the export doesn't change. A new preview adds its flag to `EditPreviews` (`previews.ts`), which fails to compile until `samePreviews` and that test cover it.

### A new field kind

The field kinds are a closed vocabulary. A component almost always fits the kinds there are, or slot plus child for repeating items with fields of their own. A new kind's checklist is one list, in the comment on `FIELD_KINDS` (`apps/desktop/src/renderer/fields/field-kinds.ts`), which [Kinds of field](extending.md#kinds-of-field) explains: the seven places `pnpm scaffold field-kind` writes, then its Edit panel group, a file it holds, the export's renderer and the model, as the kind needs them. What it may hold goes in `src/field-values.ts` (`fieldValueSchema`): AI apps' values are checked with it, and the Edit panel, its paste, list edits and canvas drags check theirs through `acceptsFieldValue`. The action bar changes too if the kind acts on the canvas, and its labels and any wording its renderer shows go through `t()`.

## The schema entry

`@webforge/site-components/schema` (`src/schema.ts`) has the package's types only: `FieldDef`, `RenderContext`, `ComponentPlace`, and a definition's values and render props (`DefaultsOf`, `ValuesOf`, `RenderPropsOf`). It loads without React or Vite, in plain Node too, for tools that need what a component's fields are. A test in `tools/` imports it in Node and fails if anything from React or Vite comes with it, so keep it to types.

## Stories

Every component has stories for its main variants, next to it in `src/catalogue/<family>.stories.tsx`.

- **Rendering:** stories render with `SiteNodes` (`src/stories/site-nodes.tsx`), the export's own renderer, so a story is what a site shows. Its context has a navigation, the image `photo` and the site name. It runs no script of the site's; a story of what only a behaviour shows (a Carousel's dots) has `play: () => runBehaviours("carousel")` (`src/stories/run-behaviours.ts`).
- **Running them:** `pnpm --filter @webforge/site-components storybook` opens them, with toolbars for the theme and the device width.
- **Visual checks:** `pnpm visual` runs axe on every story, plus a keyboard check, on Desktop and Mobile in the three development presets; `VISUAL_ALL_THEMES=1` checks every preset, as the nightly run does. A story tagged `tablet` is checked at Tablet's 768 px too, for a layout that changes there (the Steps' row). One tagged `wide` is checked at 1920 × 1080 too, in `light` only, for a section with something as wide or as tall as the window: a background, a picture behind the text, content at _Full_ (#2638). CI's Linux container also compares screenshots; make a new story's screenshots before CI with `pnpm visual:docker` (the same container, in Docker) and commit them with the PR.

```tsx
import type { Meta, StoryObj } from "@storybook/react-vite";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = { title: "Site components/Basic", component: SiteNodes } satisfies Meta<
  typeof SiteNodes
>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Cards in three columns. */
export const Cards: Story = {
  args: {
    nodes: [
      { type: "Cards", props: { id: "cards", title: "Our cakes", variant: "three", items: [] } },
    ],
  },
};
```

## The canvas against the site

`e2e/app/canvas-matches-site.spec.ts` (#3028) draws every section and element on the real canvas and in Preview, at Desktop and Mobile, and fails when one is laid out differently: where each text, picture and box is, its size, which part of a picture shows, its font, colours and borders, the numbers in a list, and where the whole thing ends. It takes the kinds from the library, so a new component is in it with nothing to add. It draws each as it's first added, with its first item not published, and filled in for each layout.

When it names your component:

- **A fault:** put it right. The usual cause is Puck's wrapper round each element, or its drop zone round a slot's, coming between two elements that a CSS rule expects to be parent and child (`> li`, `space-y-2`, a grid's `place-items`). Put the class on the slot itself; where that can't be done, add a rule to the canvas's styles (`chrome.tsx`), with its selector in `puck-dom.ts`.
- **Only the editor or a script draws it** (a hint, a close button): add its selector, with why, to `ONLY_ON_THE_CANVAS` or `ONLY_ON_THE_SITE`. It's hidden on that side and the rest is still compared, so prefer this.
- **The whole thing is meant to differ** (Tabs, all open on the canvas): add its name to `meant`, with why. One that draws nothing yet goes in `nothing`.
- **A fault for later:** add its name to `faults`, beside `meant` in the list for how it was drawn (`ADDED` or `FILLED`), with its issue; one whose picture shows another part of it goes in `pictures` there instead, so the rest of it is still compared. The check fails once it's put right, until its name comes out.
- **A setting with no default to fill in** (an address, a payment link): add it to `FILLED` in `canvas-drawings.ts`, or the filled-in page still shows its hint and the check says so.

## Checklist

- [ ] **Module:** a module in `src/catalogue/` (or added to its family's), and its family listed in `index.ts`.
- [ ] **`defineSection` or `defineComponent`:** a section has its frame; titles, text and buttons come from the primitives; the label and field labels go through `t()`, with English text in its family's `packages/i18n/src/en/components/<family>.ts`.
- [ ] **Icon:** one no other component has, that says what it is at a Layers row's size (14 px) in Dark and Light; `pnpm icons-check` passes.
- [ ] **Stories:** for its variants, passing axe on Desktop and Mobile in the three development presets (every preset nightly); the one that fills the window tagged `wide`.
- [ ] **Tests:** unit tests for anything its render works out. The export's golden files change only on purpose.
- [ ] **Behaviours:** a new or changed script type-checks, has its unit test, and `pnpm behaviours` has been run.
- [ ] **Edit panel:** each field shows in the Edit panel with a meaningful undo label ("Changed Cards layout").
- [ ] **Main heading:** if it writes an `<h1>`, its `mainHeading` says how (#982).
- [ ] **Forms:** if it collects a message or a sign-up, its `collects` says so (#1643), so Site Check checks where it posts and that the site has a privacy page.
- [ ] **On the canvas as on the site:** `pnpm e2e app/canvas-matches-site.spec.ts` passes (_The canvas against the site_).
- [ ] **Other facts:** if it embeds another site, has code of its own, sells, expires, shows the business's hours or contact details, lists prices or opens a page, it declares it (#1995).
