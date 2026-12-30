/**
 * `@webforge/component`: what a site's own component imports (ADR 0028). This file is the module's
 * types, written by hand. It's what the code view checks a component against, and what an AI app
 * reads to write one, so its comments are for both.
 *
 * A component is one file of TypeScript and React. Its default export is what
 * {@link defineCustomComponent} returns:
 *
 * ```tsx
 * import { defineCustomComponent, Picture, RichText } from "@webforge/component";
 *
 * export default defineCustomComponent({
 *   label: "Price card",
 *   place: "section",
 *   fields: {
 *     title: { kind: "text", label: "Title" },
 *     tone: {
 *       kind: "select",
 *       label: "Colour",
 *       options: [
 *         { value: "plain", label: "Plain" },
 *         { value: "brand", label: "Brand" },
 *       ],
 *     },
 *     blurb: { kind: "richtext", label: "Description" },
 *     prices: {
 *       kind: "list",
 *       label: "Prices",
 *       itemLabel: "Price",
 *       fields: {
 *         name: { kind: "text", label: "Name" },
 *         price: { kind: "text", label: "Price" },
 *         photo: { kind: "media", label: "Photo" },
 *       },
 *       defaults: { name: "New price", price: "£0" },
 *     },
 *   },
 *   defaults: {
 *     title: "Our prices",
 *     tone: "plain",
 *     blurb: "<p>Everything is baked here each morning.</p>",
 *     prices: [{ id: "1", name: "Sourdough", price: "£4" }],
 *   },
 *   render: ({ title, tone, blurb, prices }) => (
 *     <section className={tone === "brand" ? "bg-primary p-8 text-primary-content" : "p-8"}>
 *       <h2 className="text-3xl font-bold">{title}</h2>
 *       <RichText value={blurb} />
 *       <ul>
 *         {prices.map((item) => (
 *           <li key={item.id}>
 *             <Picture value={item.photo} className="h-12 w-12 object-cover" />
 *             {item.name}: {item.price}
 *           </li>
 *         ))}
 *       </ul>
 *     </section>
 *   ),
 * });
 * ```
 *
 * What to know when writing one:
 *
 * - **It's drawn once, to plain HTML.** The website has no React. Hooks work, but an effect or an
 *   event handler (`onClick`) never runs. So the date and the time are those of when the website
 *   was made, and never change for a visitor: don't show whether it's open now, or count down.
 * - **It imports only `react` and this module.** Any other import is refused, and so are
 *   `import()`, `require`, `eval` and a TypeScript `namespace`.
 * - **It loads nothing from the web.** No web address for a picture, a font or a script, nor in a
 *   class or a style. An `<img>` of its own shows only a picture written into the code (`data:`).
 * - **A picture or a link the person chooses is a field,** `media` or `link`, shown with
 *   {@link Picture} or {@link Link}. An `<a>` of its own goes only to an email address (`mailto:`),
 *   a phone number (`tel:`) or a place on the same page (`#prices`): any other address is taken out.
 * - **It's styled with Tailwind CSS and daisyUI class names.** The site's theme gives the colours:
 *   `bg-primary` is the brand colour, and `text-primary-content` the text that reads on it.
 *   A box of its own in a page colour (`bg-base-100`, `bg-base-200` or `bg-base-300`) needs
 *   `text-base-content` with it: without it, its text takes the section's colour, which may not
 *   read there.
 * - **Lists and tables are whole:** every `<li>` is in a `<ul>` or `<ol>`, every row and cell in a
 *   `<table>`, and all a table shows in a cell or its `<caption>`. A component that starts with an
 *   `<li>` or a `<td>` isn't shown, wherever it's put: wrap it in a `<ul>`, or in a `<table>` with its
 *   `<tbody>` and `<tr>`. A browser moves such a tag, and the page round it could break.
 * - **An icon can be drawn as an inline `<svg>`** of paths and simple shapes, with fills and
 *   strokes. `<use>` and `<clipPath>` are taken out, so what a clip would cut is shown whole, and
 *   so is any HTML inside the `<svg>`, but for its text. An `<img>` can't show an SVG.
 * - **It styles only itself.** A class that would style the page around it is taken out, such as
 *   `modal`, `drawer-open`, or a variant in brackets with a selector that doesn't start with `&`.
 *   So is one in brackets with an at-rule but `@media`, `@supports`, `@container` or
 *   `@starting-style`, and any with a `{`, `}`, `;`, `\` or a comment in it. A value can't hold a `/`
 *   straight before a quote (`before:content-['/']`), nor `theme(…)` or `--alpha(…)`: write
 *   `bg-primary/50` for a see-through colour, and `var(--color-primary)` for a theme's value.
 * - **What it draws can have up to 400 different classes.** With more, it isn't shown. An ordinary
 *   section has under a hundred.
 * - **It moves only by what this module offers.** A script, or an attribute of one of Webforge's own
 *   (`data-wf-…`), does nothing, and a `data-wf-behaviour` this module didn't write stops the whole
 *   component from showing. A picture opens larger with `<Picture enlarge>`, slides move in a
 *   {@link Carousel} and panels are shown one at a time in {@link Tabs}. For the rest there's CSS:
 *   `hover:`, `group-hover:`, and `<details>` for what opens and closes. `hover:` does nothing on a
 *   touch screen, so never keep something to read or press for it alone.
 * - **A tag or an attribute this doesn't name may be taken out,** and what it did goes with it. Two
 *   that are: `<progress>`, so draw a bar with two boxes, one in the other; and `tabindex`, so use
 *   `<details>` for what must work by tap and by keyboard. Nothing sends a form either.
 * - **What's wider than the page can't be scrolled to,** so on a phone a visitor never sees the rest:
 *   put a wide table in a box with `overflow-x-auto`. What reaches more than 40 pixels past the
 *   component is cut, and in Safari anything past its edge is, so a shadow may not show there.
 * - **No class picks out the controls Webforge draws,** such as the button that stops a carousel. One
 *   that styles other tags than its own (`*:p-4`, `[&_button]:hidden`, `space-y-4`) is taken off a
 *   carousel, off tabs, and off whatever is round them. One that styles what comes after it
 *   (`[&~*]:hidden`) is taken off what's before them too. In a slide, or in a tab with neither in it,
 *   both stay. Elsewhere, give each tag its own classes.
 * - **Those controls still take what's round them:** the text's colour, and how see-through it is. Set
 *   a slide's text colour on the {@link Slide}, not on the {@link Carousel} or round it, or white text
 *   for a dark slide makes the arrows white on a light page too. Put nothing over them either, such
 *   as a `fixed inset-0` in a slide: Webforge doesn't stop it.
 * - **A `<button>` of its own does nothing,** so the editor shows it greyed and the website leaves it
 *   out, with what's in it. A carousel's arrows are {@link CarouselButton}. For a button that goes
 *   somewhere, use {@link Link} with the class `btn`. A `<button>` in a link is drawn as a `<span>`
 *   with its classes, and goes where the link does.
 * - **An `id` is safe to use,** with what refers to it (`aria-labelledby`, `url(#shade)`,
 *   `href="#more"`): each copy of the component on a page gets ids of its own.
 * - **What it draws can be up to 100,000 characters of HTML,** with the values it's given. An
 *   ordinary section is under 10,000, but a large illustration repeated in a list can pass it, and
 *   then it isn't shown. Pictures, links and rich text don't count in that, but with them it can be
 *   up to 500,000: show a long text once, not in each item of a list.
 */

import type { ReactNode } from "react";

/** What every field has. */
type Common = {
  /** What the Edit panel calls it: "Title". */
  readonly label: string;
  /** A line in plain words on what it's for, which an AI app reads too. */
  readonly help?: string;
};

/** A choice can be about what the component says, or how it looks. */
type Grouped = {
  /** The Edit panel's tab it's in: Style, unless this says Content. */
  readonly group?: "content" | "style";
};

/** One choice of a `select` or a `slider`: what's stored, and what the person sees. */
type Choice = { readonly value: string; readonly label: string };

/** Some choices, at least one, each `value` once. They may be a list the code keeps in a variable. */
type Choices = readonly Choice[];

/** On or off: `render` gets true or false. */
type Toggle = Common & { readonly kind: "toggle" };

/** One of a few choices, from a menu: `render` gets its `value`. */
type Select = Common & { readonly kind: "select"; readonly options: Choices };

/** One of a few steps in order, such as sizes, on a slider: `render` gets its `value`. */
type Slider = Common & { readonly kind: "slider"; readonly steps: Choices };

/**
 * Text with paragraphs, bold, lists and links. Its default is written as HTML, and `render` gets a
 * value only {@link RichText} can show.
 */
type RichTextOf = Common & { readonly kind: "richtext" };

/**
 * A picture from the site's Media, which only {@link Picture} can show. It has no default: it's empty
 * until the person chooses one.
 */
type Media = Common & { readonly kind: "media" };

/**
 * Where a click goes: a page, a document, an email address, a phone number or a website, which only
 * {@link Link} can use. It has no default: it's empty until the person chooses.
 */
type LinkTo = Common & { readonly kind: "link" };

/** A field of a list's items. */
type ItemField =
  | (Common & { readonly kind: "text" })
  | Toggle
  | Select
  | Slider
  | RichTextOf
  | Media
  | LinkTo;

/** A field: something the person can change in the Edit panel. */
type Field =
  /** Plain text. With `inputType: "date"`, a date: `YYYY-MM-DD`, or empty. */
  | (Common & { readonly kind: "text"; readonly inputType?: "date" })
  | (Toggle & Grouped)
  | (Select & Grouped)
  | (Slider & Grouped)
  | RichTextOf
  | Media
  | LinkTo
  /**
   * Items the person adds, removes and reorders, each with the same fields. In the component's
   * `defaults`, each item also has an `id` of its own: `"1"`, `"2"`. An item's picture, link or rich
   * text is shown as the component's own is: `<Picture value={item.photo} />`.
   */
  | (Common & {
      readonly kind: "list";
      /** What one item is called: "Price". */
      readonly itemLabel: string;
      /** Each item's fields. None is called `id`, `type`, `props`, `constructor` or `prototype`. */
      readonly fields: Readonly<Record<string, ItemField>>;
      /** What a new item starts with: a value for each of its fields but a `media` or `link` one. */
      readonly defaults: Readonly<Record<string, string | boolean>>;
    });

declare const richText: unique symbol;

/**
 * The value of a `richtext` field, which {@link RichText} shows. It isn't text: React refuses to
 * print it.
 */
export interface RichTextValue {
  readonly [richText]: true;
}

declare const picture: unique symbol;

/** The value of a `media` field, which {@link Picture} shows. It says nothing of the picture. */
export interface PictureValue {
  readonly [picture]: true;
}

declare const link: unique symbol;

/** The value of a `link` field, which {@link Link} uses. It says nothing of where it goes. */
export interface LinkValue {
  readonly [link]: true;
}

/** The value of a field that is plain: text, a switch or a choice. */
type PlainValue<F> = F extends { readonly kind: "toggle" }
  ? boolean
  : F extends { readonly options: readonly { readonly value: infer Value }[] }
    ? Value
    : F extends { readonly steps: readonly { readonly value: infer Value }[] }
      ? Value
      : string;

/** The value of a list item's field, or of a field of the same kind: undefined for an empty place. */
type ItemValue<F> = F extends { readonly kind: "richtext" }
  ? RichTextValue | undefined
  : F extends { readonly kind: "media" }
    ? PictureValue | undefined
    : F extends { readonly kind: "link" }
      ? LinkValue | undefined
      : PlainValue<F>;

/** A list's item: its `id`, unlike any other's in the list, for React's `key`; and its fields' values. */
type Item<Fields> = { readonly id: string } & {
  readonly [Name in keyof Fields]: ItemValue<Fields[Name]>;
};

/** What `render` gets for a field: undefined for rich text, a picture or a link that's empty. */
type Value<F> = F extends { readonly kind: "list"; readonly fields: infer Fields }
  ? readonly Item<Fields>[]
  : ItemValue<F>;

/** An item in a list's default: its `id`, and a default for every field that has one. */
type DefaultItem<Fields> = { readonly id: string } & {
  readonly [Name in Defaulted<Fields>]: Default<Fields[Name]>;
};

/** What a field's default is written as: rich text as HTML, any other as `render` gets it. */
type Default<F> = F extends { readonly kind: "richtext" }
  ? string
  : F extends { readonly kind: "list"; readonly fields: infer Fields }
    ? readonly DefaultItem<Fields>[]
    : Value<F>;

/** What `render` gets: a value for every field. */
type Values<Fields> = { readonly [Name in keyof Fields]: Value<Fields[Name]> };

/** The names of the fields that have a default: all but pictures and links. */
type Defaulted<Fields> = {
  [Name in keyof Fields]: Fields[Name] extends { readonly kind: "media" | "link" } ? never : Name;
}[keyof Fields];

/** A default for every field that has one. */
type Defaults<Fields> = [Defaulted<Fields>] extends [never]
  ? Readonly<Record<string, never>>
  : { readonly [Name in Defaulted<Fields>]: Default<Fields[Name]> };

/** Refuses what `T` has beyond `Names`. */
type Only<T, Names extends PropertyKey> = { readonly [Name in Exclude<keyof T, Names>]: never };

/** Refuses what a choice has beyond its `value` and `label`. */
type OnlyChoices<List> = { readonly [Index in keyof List]: Only<List[Index], keyof Choice> };

/** Refuses what a list has beyond its options, in its items' fields and in its `defaults`. */
type OnlyItems<Items, New> = {
  readonly fields: Known<Items, ItemField>;
  readonly defaults: { readonly [Name in Defaulted<Items>]: Default<Items[Name]> } & Only<
    New,
    Defaulted<Items>
  >;
};

/** Refuses an option that a field's kind doesn't have among `Of`, at any depth. */
type Known<Fields, Of> = {
  readonly [Name in keyof Fields]: Fields[Name] extends { readonly kind: infer Kind }
    ? Only<Fields[Name], keyof Extract<Of, { readonly kind: Kind }>> &
        (Fields[Name] extends { readonly options: infer List }
          ? { readonly options: OnlyChoices<List> }
          : unknown) &
        (Fields[Name] extends { readonly steps: infer List }
          ? { readonly steps: OnlyChoices<List> }
          : unknown) &
        (Fields[Name] extends { readonly fields: infer Items; readonly defaults: infer New }
          ? OnlyItems<Items, New>
          : unknown)
    : never;
};

type Capital =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H"
  | "I"
  | "J"
  | "K"
  | "L"
  | "M"
  | "N"
  | "O"
  | "P"
  | "Q"
  | "R"
  | "S"
  | "T"
  | "U"
  | "V"
  | "W"
  | "X"
  | "Y"
  | "Z";

/** The names a component's own field can't take, as Webforge uses them itself. */
type RefusedName =
  | "id"
  | "layerName"
  | "hidden"
  | "editorHidden"
  | "note"
  | "examples"
  | "advanced"
  | "bindings"
  | "contentWidth"
  | "colors"
  | "padding"
  | "margin"
  | "entrance"
  | "entranceDelay"
  | "backgroundImage"
  | "overlay"
  | "overlayColor"
  | "variant"
  | "key"
  | "ref"
  | "children"
  | "puck"
  | "editMode"
  | "hover"
  | "hoverSpeed"
  | "hoverEasing"
  | "constructor"
  | "prototype"
  | `look${Capital | number}${string}`;

/** Refuses a field by its name, with why. */
type NoneRefused<Fields> = {
  readonly [Name in keyof Fields]: Name extends RefusedName
    ? "This name is Webforge's own: choose another"
    : unknown;
};

declare const component: unique symbol;

/** What {@link defineCustomComponent} returns: only for a component's default export. */
export interface CustomComponent {
  readonly [component]: true;
}

/** Describes a component and how it's drawn. Its result is the file's default export. */
export declare function defineCustomComponent<
  const Fields extends Readonly<Record<string, Field>>,
>(definition: {
  /** Its name, as the Add panel and Layers show it: "Price card". */
  readonly label: string;
  /** Where it goes: straight on a page, as a `section`, or inside one, as an `element`. */
  readonly place: "section" | "element";
  /**
   * Words the Add panel's search finds it by, besides its name: "prices menu". It isn't a group
   * there: what's made for a site is all in one, whatever this says.
   */
  readonly category?: string;
  /**
   * What the person can change, by name. A name is a letter, then letters and digits, starting in
   * lower case, 40 at most. These are Webforge's own, and are refused: `id`, `note`, `hidden`,
   * `layerName`, `editorHidden`, `examples`, `advanced`, `bindings`, `contentWidth`, `colors`,
   * `padding`, `margin`, `entrance`, `entranceDelay`, `backgroundImage`, `overlay`, `overlayColor`,
   * `variant`, `hover`, `hoverSpeed`, `hoverEasing`, `key`, `ref`, `children`, `puck`, `editMode`,
   * `constructor`, `prototype`, and any that starts with `look` and a capital or a digit
   * (`lookSize`). A list's items' own fields may have all of them but `id`, `type`, `props`,
   * `constructor` and `prototype`.
   */
  readonly fields: Fields & Known<Fields, Field> & NoneRefused<Fields>;
  /** What each field holds in a new one: every field has a default but a `media` or `link` one. */
  readonly defaults: Defaults<NoInfer<Fields>>;
  /**
   * Draws it. It gets every field, each a value the field allows, so it never has to check for a
   * missing one. Rich text, a picture or a link is undefined while it's empty, so what's round it
   * can be left out: `{photo && <figure><Picture value={photo} /></figure>}`.
   */
  readonly render: (values: Values<NoInfer<Fields>>) => ReactNode;
}): CustomComponent;

/**
 * Shows a `richtext` field's value: `<RichText value={blurb} />`. It writes paragraphs and lists, so
 * put it in a `<div>` or a `<section>`, never in a `<p>`, which a browser would close before it, nor
 * in a {@link Link}, as its text can hold links. Its lists, links and the space between its
 * paragraphs are styled already. Its size and colour are those of what it's in, its links' too, which
 * are underlined. Nothing while it's empty.
 */
export declare function RichText(props: { readonly value: RichTextValue | undefined }): ReactNode;

/**
 * Shows a `media` field's picture: `<Picture value={photo} className="h-48 w-full object-cover" />`.
 * On the website it's an `<img>`, in a `<picture>`, in the sizes and formats browsers load fastest,
 * with the alt text the person gave it. While it's empty, the editor shows a hint in its place, and
 * the website nothing.
 */
export declare function Picture(props: {
  readonly value: PictureValue | undefined;
  readonly className?: string;
  /**
   * How wide it shows, as an `<img>`'s `sizes` says it, so a small picture loads a small file:
   * `"(min-width: 1024px) 50vw, 100vw"`. As wide as the window, unless this says less.
   */
  readonly sizes?: string;
  /**
   * Whether a click opens it larger, over the page, as the _Open larger_ of an Image does. Without
   * JavaScript the click opens its file. In a link or a button it does nothing.
   *
   * To hide one, use the window's width (`hidden md:block`) or hide what's round it. With a class that
   * goes by the picture's own place or state (`first:hidden`, `peer-checked:hidden`), or two that
   * contradict each other (`hidden block`), the keyboard still stops where the hidden picture is.
   */
  readonly enlarge?: boolean;
}): ReactNode;

/**
 * An `<a>` to where a `link` field goes: `<Link value={button} className="btn btn-primary">{label}</Link>`.
 * While it's empty, a button (one with the class `btn`, or with nothing in it but one that has) isn't
 * on the website, and the editor shows it greyed. What's in any other still shows, without the look
 * of a link (`link`, `underline`, `hover:…`): a card's words with those of a button in it, and a
 * button with an icon beside it, not in it.
 * Leave out what's round a button too, with `{button && <p><Link value={button}>{label}</Link></p>}`.
 * Never put one link in another.
 */
export declare function Link(props: {
  readonly value: LinkValue | undefined;
  readonly className?: string;
  readonly children?: ReactNode;
}): ReactNode;

/**
 * Slides, one after another, in a strip a visitor swipes, or moves with its arrows and the arrow
 * keys:
 *
 * ```tsx
 * <Carousel label="What people say" dots="under" autoplay={7}>
 *   {quotes.map((item) => (
 *     <Slide key={item.id} className="p-6">{item.text}</Slide>
 *   ))}
 * </Carousel>
 * ```
 *
 * Webforge draws the arrows, the dots and, for one that moves by itself, the button that stops it.
 * Without JavaScript the strip still scrolls. The editor shows each slide under the last. Only
 * {@link Slide}s go straight in it, and with none it isn't shown. It never goes in another carousel, a
 * link or a button.
 *
 * It can have up to 100 slides, and a component up to 100 carousels and {@link Tabs} in all. With
 * more, the whole component isn't shown: the editor has a box in its place, and the website leaves it
 * out, as Site Check says. Draw no more than the first 100 items of a list
 * (`items.slice(0, 100)`).
 */
export declare function Carousel(props: {
  /** What a screen reader calls it: "Our work". */
  readonly label: string;
  readonly className?: string;
  /** A dot for each slide, between the arrows or under the slides. None, unless this says so. */
  readonly dots?: "above" | "under";
  /** Whether the strip slides along, or one slide fades into the next. It slides, unless this says so. */
  readonly change?: "slide" | "fade";
  /**
   * How many seconds each slide shows before the next comes by itself. It never does, unless this
   * says so, nor for a visitor who asked for less motion.
   */
  readonly autoplay?: 5 | 7 | 10;
  /**
   * Its arrows as the component draws them, each a {@link CarouselButton}, with what's round them.
   * They're shown once they work, straight above the slides (`mb-3` leaves a gap). Webforge still
   * draws the arrow that isn't there, the dots, and the button that stops it, above them. To put them
   * over the slides, place them, half way down for the middle of the slides:
   *
   * ```tsx
   * controls={
   *   <div className="absolute inset-x-2 top-1/2 flex -translate-y-1/2 justify-between">
   *     <CarouselButton goes="previous" className="btn btn-circle">←</CarouselButton>
   *     <CarouselButton goes="next" className="btn btn-circle">→</CarouselButton>
   *   </div>
   * }
   * ```
   */
  readonly controls?: ReactNode;
  readonly children?: ReactNode;
}): ReactNode;

/**
 * A slide of a {@link Carousel}, as wide as the strip. A width of its own shows several at once:
 * `className="basis-1/3"`, or `basis-1/2 md:basis-1/4` for fewer on a phone. The strip leaves a gap
 * between slides, so a little less (`basis-[calc((100%-2rem)/3)]`) shows three whole.
 */
export declare function Slide(props: {
  readonly className?: string;
  readonly children?: ReactNode;
}): ReactNode;

/**
 * An arrow of the component's own, only in a {@link Carousel}'s `controls`, once for each way. With no
 * words in it that a screen reader hears, it's named "Next slide" or "Previous slide", in the site's
 * language. It's at least 32 pixels each way, and it shows when the keyboard is on it, so
 * `opacity-0 group-hover:opacity-100` is fine on it, or on what's round it in `controls`. A class that
 * makes either smaller or cuts it (`scale-50`, `active:scale-95`, `sr-only`, `mask`) is taken off. One
 * that's `hidden` or `invisible` can't be reached by the keyboard while it is. A `style` on what's
 * round it is left as it is.
 */
export declare function CarouselButton(props: {
  readonly goes: "previous" | "next";
  readonly className?: string;
  readonly children?: ReactNode;
}): ReactNode;

/**
 * Panels a visitor chooses from by a row of tabs, one shown at a time:
 *
 * ```tsx
 * <Tabs>
 *   <Tab label="Opening times">…</Tab>
 *   <Tab label="Prices">…</Tab>
 * </Tabs>
 * ```
 *
 * Webforge draws the row, from each {@link Tab}'s label. Without JavaScript, and in the editor, every
 * panel shows under its label. Only `Tab`s go straight in it, and with none it isn't shown. It never
 * goes in a carousel, a link or a button. It can have up to 100 tabs, and with more the component
 * isn't shown, as for a {@link Carousel}.
 */
export declare function Tabs(props: {
  readonly className?: string;
  readonly children?: ReactNode;
}): ReactNode;

/**
 * One panel of {@link Tabs}, and the words on its tab. A {@link Carousel} may go in it. Its classes are
 * on a box round what's in it, under its label where that shows.
 */
export declare function Tab(props: {
  readonly label: string;
  readonly className?: string;
  readonly children?: ReactNode;
}): ReactNode;

// Without this line, a .d.ts exports every name in it, the private ones too.
// biome-ignore lint/complexity/noUselessEmptyExport: a .d.ts needs it, as above.
export {};
