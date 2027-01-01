// The site components' schema (R7): what a component's fields are, what they store and what its
// render receives, and what rendering is given. Types only, so it loads without React or Vite, in
// plain Node too (`@webforge/site-components/schema`): a tool can read a component's fields
// without the components themselves.

import type { DisabledReasonText } from "@webforge/i18n";
import type { SiteText } from "@webforge/i18n/site-text";
import type {
  BindableSetting,
  BoxSide,
  BoxValue,
  FormService,
  FormUnset,
  ImageValue,
  ItemValue,
  LinkValue,
  Looks,
  NodeDoc,
  OpeningHours,
  OwnDrawing,
  Responsive,
  SiteCollection,
  SocialProfile,
  ThemeAnimations,
} from "@webforge/model";
import type { ComponentType, ReactNode } from "react";
import type { EditPreviews } from "./previews.js";

/** A choice offered by a field: its translated label and the stored value. */
type FieldOption = {
  readonly label: string;
  readonly value: string;
  /**
   * A value saved before that it still draws but no longer offers (HH-3: a Hero's overlay at 70%,
   * as every Hero had): the Edit panel shows it, in its place, only while it is the value, and AI
   * apps aren't offered it.
   */
  readonly kept?: true;
};

/**
 * `value` of `field` as it's drawn with `values`, the item's own: itself, or for a choice not offered
 * with them (`offered`) the first one that is.
 */
export function asOffered(
  field: FieldDef | undefined,
  value: unknown,
  values: Readonly<Record<string, unknown>>,
): unknown {
  const offered = field?.kind === "select" ? field.offered?.(values) : undefined;
  return offered === undefined || (typeof value === "string" && offered.includes(value))
    ? value
    : offered[0];
}

/**
 * One editable property of a component, described independently of the canvas engine.
 * - `group` picks the Edit panel tab (1.14): Content for what it says, Style for how it looks. When
 *   it is left out, the style kinds (`select`, `toggle`, `slider`, `color`, `spacing`, `box`) are
 *   Style and the rest Content.
 * - `responsive` lets the value differ per device (F-ED-4): the field then holds a
 *   {@link Responsive} value, set in the Edit panel for the device being viewed.
 *
 * A `slot` that allows one component type only (a FAQ's questions) is edited in the Edit panel as
 * a repeating list too (F-ED-6), its items being those elements.
 */
/**
 * What a field's `shownWhen` knows of the site besides the element's values: whether its menu links
 * to a section of a page (`menuLinksToSections`), for the Header's section highlight (5.10b),
 * whether it has a logo (`hasLogo`, HF-1), for the Header's logo fields, and
 * the element holding it, if any (6.16c): its type and values, with its defaults. Only the one
 * holding it, never further out: a Table row's cells follow its Table's Columns.
 */
export type FieldSite = {
  readonly menuLinksToSections: boolean;
  /** Whether Site Settings hold a logo (HF-1, 5.37), for the Header's logo fields. */
  readonly hasLogo?: boolean | undefined;
  readonly parent?: FieldParent | undefined;
  /** Whether the element is in a Blog's design, drawn on every post's page (#1541). */
  readonly inDesign?: boolean | undefined;
};

/** The element holding another, as {@link FieldSite} knows it: its type and values. */
export type FieldParent = {
  readonly type: string;
  readonly values: Readonly<Record<string, unknown>>;
};

export type FieldDef = {
  readonly group?: "content" | "style";
  /**
   * A sentence the Edit panel shows under the field, already translated: what it does that its
   * label can't say ("Visitors who prefer less motion never see it move").
   */
  readonly help?: string;
  /**
   * Another name the Edit panel's search finds it by, not translated: its CSS property, for people
   * who know CSS ("padding" for *Space inside*, F23, #1180).
   */
  readonly alsoCalled?: string;
  /**
   * Why the field can't be used while the element has `values` (with its defaults), from
   * `componentReason()`, or none when it can. The Edit panel then shows it disabled, with that
   * sentence as its help: a List's style while an icon takes the place of its markers.
   */
  readonly unavailable?: (
    values: Readonly<Record<string, unknown>>,
  ) => DisabledReasonText | undefined;
  /**
   * Whether the Edit panel shows the field while the element has `values` (with its defaults), on
   * `site`; always when left out. Hidden, it keeps its value for when it shows again: an Image's
   * Height, only while its Shape is Set height (`fieldsHiddenBy`).
   */
  readonly shownWhen?: (values: Readonly<Record<string, unknown>>, site: FieldSite) => boolean;
  /**
   * Other fields a change to this one sets too, in the same step (CT-10): from the `value` chosen
   * and the item's values on the device it's chosen for (its own, over its kind's look and its
   * defaults), each partner's value there. A gradient's direction gives a colour it has none of.
   * The Edit panel, *Style this ‹component›…* and Theme Studio › Components write them alike.
   */
  readonly partners?: (
    value: unknown,
    values: Readonly<Record<string, unknown>>,
  ) => Readonly<Record<string, unknown>>;
  /**
   * The value an item draws with while it has none of its own, for a field whose options have no
   * *Theme's*: a gradient's end, Brand or Accent (CT-10). The field shows it as chosen.
   */
  readonly unset?: string;
  readonly responsive?: boolean;
  /**
   * The option group the Edit panel shows it in (UX-13), by its kind if not given. Fields of one
   * group are reset and opened together. `id` is what the person's closed groups are remembered by,
   * so it stays the same in every language ("typography"); `label` is translated ("Typography").
   */
  readonly optionGroup?: { readonly id: string; readonly label: string };
  /**
   * Shown only in *Style this ‹component›…*, in its group (3.13b, CT-2): the dialog's deeper
   * styling, which the Style tab, keeping the Appearance basics, leaves out.
   */
  readonly inDialog?: true;
  /**
   * Where visitors' money or details go: a Buy button's payment link, a form's address. An AI
   * app's change to it always asks the person first, saying where it goes now and would go
   * (S18, D7).
   */
  readonly sensitive?: true;
} & (
  | {
      readonly kind: "text";
      readonly label: string;
      /** Editable by clicking the text on the canvas. */
      readonly inline?: boolean;
      /**
       * A date, typed in the browser's date picker and stored as `YYYY-MM-DD`, or empty for none:
       * an Announcement bar's last day (#865).
       */
      readonly inputType?: "date";
      /**
       * Site Settings values the field can show instead of its own text (1.17), typed once in
       * Site Settings and updated on every page. The choice is stored in the element's
       * `props.bindings`; render the field with {@link boundText}. In a collection's design, such
       * a field can show the item's title, or a text or date field of it, too (6.10a).
       */
      readonly bindable?: readonly BindableSetting[];
    }
  | {
      readonly kind: "richtext";
      readonly label: string;
      readonly inline?: boolean;
      /**
       * Can show a text or date field of the item it is drawn for instead (6.10a): offered in a
       * collection's design, as `props.bindings` `item.summary`.
       */
      readonly itemBindable?: true;
    }
  | {
      readonly kind: "select";
      readonly label: string;
      readonly options: readonly FieldOption[];
      /**
       * The options offered with these `values`, by value, where not all are; `undefined` for all
       * (HH-1: a Header joined to its first section turns solid once scrolled, so it offers no
       * *Solid background* or *None*). A stored value not offered is kept, for when it is again,
       * and draws as the first one offered, which the Edit panel shows.
       */
      readonly offered?: (
        values: Readonly<Record<string, unknown>>,
      ) => readonly string[] | undefined;
    }
  /** On or off, stored as a boolean. */
  | { readonly kind: "toggle"; readonly label: string }
  /** A step along a token scale (C4), smallest first, stored as the step's value. */
  | {
      readonly kind: "slider";
      readonly label: string;
      readonly steps: readonly FieldOption[];
      /**
       * The element's width at each step, in CSS pixels (`null`: as wide as its container), when
       * the slider sets how wide the element is. The canvas then gives the selected element width
       * handles on its edges, which snap to these steps (2.17).
       */
      readonly widths?: Readonly<Record<string, number | null>>;
    }
  /** A colour of the site's theme (a daisyUI colour name), never a free colour (C4). */
  | { readonly kind: "color"; readonly label: string; readonly options: readonly FieldOption[] }
  /** A spacing token such as Small · Medium · Large (C4). */
  | { readonly kind: "spacing"; readonly label: string; readonly options: readonly FieldOption[] }
  /**
   * Padding or margin per side (1.32), stored as a `BoxValue`: a spacing token for each side set.
   * Render it with {@link boxClasses}.
   */
  | {
      readonly kind: "box";
      readonly label: string;
      /** What it sets: inside the element's edge, or outside it. */
      readonly property: "padding" | "margin";
      /** The sides that can be set; all four if omitted. */
      readonly sides?: readonly BoxSide[];
    }
  | {
      readonly kind: "slot";
      readonly label: string;
      /** Component types that may be dropped into the slot; all if omitted. */
      readonly allow?: readonly string[];
      /**
       * The place whose components the slot holds (a Section's: `element`); `createLibrary` lists
       * them in `allow`, so a new element goes into sections without each slot naming it.
       */
      readonly accepts?: ComponentPlace;
      /**
       * The most elements it holds (a Columns' four): nothing adds more, by the Add panel, paste,
       * duplicate or a drop (`overfillsSlots`).
       */
      readonly max?: number;
      /**
       * The types it holds one of at most, at any depth (the Footer's one Menu links, 5.39): as
       * with `max`, nothing adds a second (`overfillsSlots`, `secondOfOne`).
       */
      readonly once?: readonly string[];
    }
  /**
   * An image from the site's Media, stored as an `ImageValue`: `{ mediaId, alt? }`, where `alt`
   * overrides the image's own alt text for this placement (G15).
   */
  | {
      readonly kind: "media";
      readonly label: string;
      /**
       * Can show the picture of the item it is drawn for instead (6.10a, ADR 0025): offered in a
       * collection's design, as `props.bindings` `item.picture`; render it with `boundImage`.
       */
      readonly itemBindable?: true;
    }
  /**
   * Where a link goes (F-ED-18), stored as a `LinkValue`: a page of the site (optionally a section
   * on it), an e-mail address, a phone number or a web address, optionally in a new tab.
   */
  | {
      readonly kind: "link";
      readonly label: string;
      /**
       * The text field that labels the button this link opens (#1256): a button with text and no
       * link is left out of the export, and Site Check names it.
       */
      readonly button?: string;
    }
  /**
   * Some of the site's pages, stored as their ids in the order chosen (HF-8): the menu's pages to
   * leave out (`from: "menu"`) or other pages to add (`from: "others"`), for the Footer's Menu
   * links, or any page (`from: "all"`), for the Footer's own links (HF-5). The Edit panel lists
   * them as checkboxes; a page deleted since is skipped.
   */
  | {
      readonly kind: "pages";
      readonly label: string;
      readonly from: "menu" | "others" | "all";
    }
  /**
   * Code the person writes themselves (Custom Code's HTML, F-ED-15), stored as written: edited in a
   * monospace box of its own lines, never on the canvas.
   */
  | { readonly kind: "code"; readonly label: string }
  /**
   * One of Lucide's icons by name ("arrow-right", F-ED-22), chosen in the icon picker and drawn as
   * inline SVG; none when not set.
   */
  | { readonly kind: "icon"; readonly label: string }
  /**
   * A repeating list (F-ED-6), such as testimonials or opening hours, stored as an array of
   * {@link ListItem}s. Items are added, reordered and removed in the Edit panel.
   */
  | {
      readonly kind: "list";
      readonly label: string;
      /** What one item is called, already translated: "Testimonial". */
      readonly itemLabel: string;
      /** Each item's fields, never named `id`, `type` or `props` (`defineComponent` refuses them). */
      readonly fields: Readonly<Record<string, ListItemFieldDef>>;
      /** A new item's values. */
      readonly defaults: Readonly<Record<string, unknown>>;
    }
);

/**
 * The kinds of field a list item can have: plain values, edited in the item's row. An item's value
 * is the same on every device.
 */
export type ListItemFieldDef = Extract<
  FieldDef,
  {
    readonly kind:
      | "text"
      | "select"
      | "toggle"
      | "slider"
      | "color"
      | "spacing"
      // In a site's own component's list only (#2942).
      | "media"
      | "link"
      | "richtext";
  }
> & { readonly responsive?: false };

/**
 * One item of a `list` field: its values and an id that stays with it when the list is reordered.
 * It has no `type` and `props`, so it is never mistaken for an element (`NodeDoc`).
 */
export type ListItem = { readonly id: string } & Readonly<Record<string, unknown>>;

/** A link in the site's navigation. */
export type NavLink = {
  /** The menu item (or page) it comes from: two items can go to the same address. */
  readonly id?: string;
  /** The page it goes to, for a page item or a link to a whole page: what Menu links can leave out (HF-8). */
  readonly pageId?: string;
  readonly label: string;
  /** Relative URL from the page being rendered, e.g. `about.html` or `../index.html`. */
  readonly href: string;
  readonly current: boolean;
  /** Shown as a button, e.g. "Book now" (F-ED-17). */
  readonly button?: boolean;
  /** Opens in a new tab. */
  readonly newTab?: boolean;
  /** A document saved rather than opened (1.28). */
  readonly download?: boolean;
};

/** A dropdown in the site's navigation (F-ED-17): its links, one level deep. */
type NavGroup = {
  /** The menu item it comes from. */
  readonly id?: string;
  readonly label: string;
  readonly children: readonly NavLink[];
  /** Whether one of its links is the page being rendered. */
  readonly current: boolean;
};

/** An item of the site's navigation: a link, or a dropdown of links. */
export type NavItem = NavLink | NavGroup;

/** One image source set of a {@link ResolvedImage}. */
export type ImageSource = {
  readonly type: "image/webp" | "image/jpeg" | "image/png";
  /** `url width` pairs, e.g. `assets/img/hero-640.webp 640w, assets/img/hero-1280.webp 1280w`. */
  readonly srcset: string;
};

/** An image ready to render: WebP sources plus a JPEG/PNG fallback (X2). */
export type ResolvedImage = {
  readonly sources: readonly ImageSource[];
  /** The fallback image: its largest width, for browsers without `srcset`. */
  readonly src: string;
  readonly fallback: ImageSource;
  /**
   * Its sources and fallback with one file more, wider than the rest, for a picture shown across the
   * window (`Picture`'s `spansWindow`, #2812). Only on one with more pixels than the others' widest.
   */
  readonly windowWide?: {
    readonly sources: readonly ImageSource[];
    readonly fallback: ImageSource;
  };
  readonly width: number;
  readonly height: number;
  /** The image's own alt text from Media; a placement may override it. */
  readonly alt: string;
  /** Where to keep the image in view when it is cut to fit (`object-position`, G14). */
  readonly objectPosition?: string;
  /**
   * Show the image at this shape (`aspect-ratio`, e.g. `1 / 1`), cut to fit around
   * `objectPosition`. Set on the canvas, which shows the uncut original; exports cut the files.
   */
  readonly aspectRatio?: string;
  /**
   * On the canvas, whose file is uncut, a crop as the export's file has it (#1636), for what cuts
   * it again: the `object-view-box` that shows the crop alone, and the focal point inside it.
   * `objectPosition` can't say it: that only moves the original, so a smaller cut of the crop
   * would show what's outside it.
   */
  readonly cropped?: {
    readonly objectViewBox: string;
    readonly objectPosition: string | undefined;
  };
  /** Only the part of the file to draw, of a `cropped` image cut again. The canvas's only. */
  readonly objectViewBox?: string;
};

/**
 * What elements show of Site Settings (1.17): the values text fields can be bound to, and the
 * structured ones sections list (2.8). The canvas gets them again whenever Site Settings change
 * (`CanvasEngine.setSettings`); the export from the site's snapshot. A structured setting is a
 * field here, as the logo is.
 */
export type SiteBindings = {
  /** A Site Settings value a field is bound to (1.17), or `undefined` while it is empty. */
  readonly setting: (key: BindableSetting) => string | undefined;
  /** What an empty binding shows instead: a hint on the canvas; nothing in the export. */
  readonly emptySetting?: (key: BindableSetting) => ReactNode;
  /** Site Settings' opening hours (2.8), for the Opening hours and contact section; none if left out. */
  readonly openingHours?: readonly OpeningHours[];
  /**
   * The Media id of Site Settings' logo (HF-1, 5.37), which the Header shows through `image`;
   * none if left out.
   */
  readonly logo?: string | undefined;
  /**
   * The Media id of Site Settings' logo for dark backgrounds (HH-2), which the Header shows in
   * place of `logo` where it sits on a colour of `darkGrounds`; none if left out.
   */
  readonly logoOnDark?: string | undefined;
  /** Site Settings' social profiles, for the Social links element (2.9b); none if left out. */
  readonly socialProfiles?: readonly SocialProfile[];
  /** What Social links show without any profiles: a hint on the canvas; nothing in the export. */
  readonly socialHint?: () => ReactNode;
  /** The site's language (`en-GB`), for times and dates in its own format (2.8). */
  readonly language?: string;
  /**
   * The site's own labels in its language (6.12, CC-1): "Menu", "Accept all", "Monday". Every
   * label an element writes goes through it, so the canvas and the export say the same.
   */
  readonly siteText: SiteText;
  /** Where Site Settings send form submissions (F-CM-1, 2.8), if a service is chosen. */
  readonly formService?: FormService;
  /** What a form that can't send shows, by why: a hint on the canvas; nothing in the export. */
  readonly formHint?: (reason: FormUnset) => ReactNode;
  /**
   * What an element shows while it lacks what it needs (an Embed video without its address, 2.11):
   * a hint on the canvas, so it can be found and filled in; nothing in the export.
   */
  readonly elementHint?: (missing: ElementHint) => ReactNode;
};

/**
 * What an element is missing, for {@link SiteBindings.elementHint}: a video's or a map's address,
 * a Buy button's payment link, a button's link (#1256), Contact buttons' details, or the site's web
 * address, which Share buttons share (6.17b).
 */
export type ElementHint =
  | "videoAddress"
  | "mapAddress"
  | "paymentLink"
  | "buttonLink"
  | "blog"
  | "contactButtons"
  | "contactButtonsOff"
  | "whatsappNumber"
  | "webAddress";

/**
 * Why a form has nowhere to send to (2.8): no form service chosen in Site Settings, Netlify Forms
 * (which its publisher adds, 3.7), an address that isn't `https://`, or a Newsletter without its
 * form address.
 */
export type { FormUnset };

/**
 * A page's Header joined to its first section (HH-1): it has no band of its own there, sits on the
 * section's picture, gradient or colour, and takes its colours until the page scrolls.
 */
export type JoinedHeader = {
  /** The first section's id: it gains the Header's height as padding, so nothing is under the menu. */
  readonly section: string;
  /** The section's colours are the theme's reversed ones (2.4), which the Header takes too. */
  readonly inverse: boolean;
  /**
   * The text colour classes the section has, which the Header takes too: the same classes, which
   * the site's stylesheet has for the section already. Empty where its text is its colours' own.
   */
  readonly text: string;
  /**
   * What that text is and is on, for the Header's buttons (#2979), as `TextAroundIs` takes it: with
   * no hover colour of the section's, as the Header isn't hovered with it.
   */
  readonly around: string;
  /**
   * The colours the Header sits on at the top of the page, as colour refs (HH-2): the overlay's
   * over a picture, else the person's background or gradient on each device, else the section's
   * own. In its reversed colours where `inverse` is set. The Header shows the logo for dark
   * backgrounds where every one is dark.
   */
  readonly grounds: readonly string[];
};

/**
 * The section that takes the height left over on a page shorter than the window (#2809), found by
 * `spareHeightOf`.
 */
export type SpareHeight = {
  /** The section's id. */
  readonly section: string;
  /**
   * It grows into the space, its content in the middle: the last of a page of only coloured
   * sections. Otherwise the space goes above it.
   */
  readonly grows: boolean;
};

/**
 * The theme's colours that are dark (HH-2), in the page's colours and in reversed sections' (2.4),
 * as colour refs without an opacity: the roles, their shades and the person's own colours. The
 * export and the editor work them out from the theme (`darkGroundsOf` in `@webforge/themes`); a
 * field's own hex colour isn't among them, so it counts as light.
 */
export type DarkGrounds = {
  readonly colors: readonly string[];
  readonly inverse: readonly string[];
};

/** What a component may need from outside its own props while rendering. */
export type RenderContext = SiteBindings & {
  /**
   * The fields of the item the page is (6.10a, ADR 0025), a Blog's post, by name (`title`,
   * `date`): what its design's bound elements show. Left out on a page that isn't an item, where
   * a bound element shows its own text.
   */
  readonly item?: (field: string) => ItemValue | undefined;
  /**
   * The site's collection `id`, or its first one, with its items newest first (6.10b): what
   * Latest posts lists. The export's are the published ones; the canvas's, the site's as they are.
   * None while the site has no Blog.
   */
  readonly posts?: (id?: string) => SiteCollection | undefined;
  /** What an element bound to an item's empty field shows: a hint on the canvas; nothing in the export. */
  readonly emptyItem?: (field: string) => ReactNode;
  /**
   * The page's whole address on the web (`https://rosasbakery.co.uk/blog/spring.html`), which
   * Share buttons share (6.17b): set when the site has its web address, by the export for every
   * page and on the canvas for a post. Left out without one.
   */
  readonly pageAddress?: string;
  /** The site's pages, for navigation. Empty on the canvas. */
  readonly navigation: readonly NavItem[];
  /**
   * A link to each of the site's pages, in order, whatever the menu shows (HF-8): those a Footer's
   * Menu links can add. Left out, it adds none.
   */
  readonly pageLinks?: readonly NavLink[];
  /** The relative URL of a page path (`about`) or the link itself if it is external. */
  readonly link: (target: string) => string;
  /**
   * Where a link field's value goes (F-ED-18): a page by its id, as a relative URL (with
   * `#anchor` for a section), `mailto:`, `tel:` or the web address. `#` when it goes nowhere.
   */
  readonly href: (link: LinkValue) => string;
  /** The image for a media id, or `null` if there is none (yet). */
  readonly image: (mediaId: string) => ResolvedImage | null;
  /**
   * The id of the page's first section shown (2.26), set by `renderPage`: its background
   * image is above the fold, so it loads at once rather than lazily.
   */
  readonly firstSection?: string;
  /**
   * The page's Header joined to its first section (HH-1), set by `renderPage`, and by the canvas
   * for the page it shows: the Header draws on the section, and the section makes room for it.
   * Left out where the Header has its own background, is hidden, or the page has no sections.
   */
  readonly joinedHeader?: JoinedHeader;
  /**
   * The id of the page's first section where it fills the window under a Header with its own band
   * (a Hero at _Whole screen_, HH-4), set as {@link joinedHeader} is: its height leaves the Header's
   * room, which the Header gives the page then (`--wf-header-h`, its estimate and `joined.js`), as
   * a joined one does. Left out where the Header is joined, hidden, or the section doesn't fill it.
   */
  readonly belowHeader?: string;
  /**
   * Whether a build shows any of the Footer's columns (#2983), as `footerColumnsOf` finds it. Only
   * the canvas sets it, where the Footer is given its columns as a place to drop into: with `none`
   * its text and links are laid out as on the site, under that place. A build leaves it out, and
   * the Footer looks in its columns itself.
   */
  readonly footerColumns?: "shown" | "none";
  /**
   * The section that takes the height left over where the page is shorter than the window (#2809),
   * set as {@link joinedHeader} is. Left out where the page ends in its own colour, or can't move
   * it.
   */
  readonly spareHeight?: SpareHeight;
  /** The theme stripes the page: every second section has another colour (2.13d). */
  readonly striped?: boolean;
  /**
   * The site's own code (3.9) sets margins, so a short page's sections stay as they fall
   * (`keepsFlow`, #2809).
   */
  readonly ownMargins?: boolean;
  /**
   * The id of the section whose title is the page's main heading, `<h1>`, on a page with none of
   * its own (#1173): its first section with a title, as `pageHeadings` decides. Set by
   * `renderPage`, and by the canvas for the page it shows.
   */
  readonly pageHeading?: string;
  /** The canvas's edit-only previews (UX-26); the export renders without them. */
  readonly previews?: EditPreviews;
  /** What an Image without its image shows instead (2.9): a hint on the canvas; nothing in the export. */
  readonly emptyImage?: () => ReactNode;
  /**
   * What came of drawing the element `nodeId`, of one of the site's own components (C4, ADR 0028):
   * their code never runs where the page is drawn, so what the hidden view drew is handed in.
   * Undefined while there's none. Set by the canvas, and by a build (C5).
   */
  readonly drawing?: (nodeId: string) => OwnDrawing | undefined;
  /**
   * Whether an Embed video or Embed map without its address draws its frame, empty: a preview's,
   * to see its look against (#1450). The canvas shows its hint instead, and the export nothing.
   */
  readonly emptyEmbed?: true;
  /**
   * Custom Code is written as it is (2.11, F-ED-15): set by the export pipeline only. Everywhere
   * else (the canvas, Storybook, the class collection) it is shown sanitised. It is never part of a
   * stored document, so no site file can ask for its code to be written raw into the editor.
   */
  readonly rawCustomCode?: true;
  /**
   * The theme's looks by kind (3.12, CT-1): an element takes its kind's look for each field it
   * doesn't set itself (`withLook`). None for a theme without looks.
   */
  readonly looks?: Looks;
  /**
   * The theme's Animations (5.44, MO-1): a page's own section that doesn't set its own entrance
   * moves in as they say (`sectionEntrance`); what a section holds is rendered without them. Set by
   * the export only: the canvas never plays an entrance, and the editor's Preview is an export
   * build. None is Off.
   */
  readonly animations?: ThemeAnimations;
  /**
   * The theme's dark colours (HH-2), where the Header shows Site Settings' logo for dark
   * backgrounds. None left out: every colour counts as light, and the Header shows the logo.
   */
  readonly darkGrounds?: DarkGrounds;
  /**
   * The address of the site's thank-you page (3.7), set by the export when the form service can
   * send a visitor there after sending and the site has its web address: forms tell the service.
   */
  readonly thanksPage?: string;
  /**
   * The Footer's *Cookie settings* (#539, B7): set by the export for a site with Google Analytics
   * and its consent banner, so a visitor can change their choice at any time.
   */
  readonly cookieSettings?: true;
  /**
   * What stays on screen stays at its corner (the Contact buttons, 6.16d): set by the export.
   * Without it, as on the canvas, they are drawn where they are on the page, so they can be
   * selected.
   */
  readonly pinned?: true;
  /**
   * Each form's name in Netlify Forms by its element's id, set by a build for a Netlify destination
   * (4.2): forms whose service is Netlify Forms are drawn for Netlify to find and take their
   * messages, each under a name of its own. Anywhere else they can't send (`FormUnset`).
   */
  readonly netlifyForms?: ReadonlyMap<string, string>;
};

/**
 * The name of a script in `webforge.js` that components can need on the exported site: a file of
 * `behaviours/` without `.js` ("menu"). Generated with the scripts (`pnpm behaviours`), so a name
 * without a file is a type error; `defineComponent` checks it again for specs typed loosely.
 */
export type { BehaviourName } from "./behaviours/index.js";

/**
 * Where a component goes (F-ED-1, ADR 0005): a `section` is a band of the page, at its top level;
 * an `element` goes inside sections (and columns); `layout` is the shared Header or Footer, never
 * added to a page; a `child` exists only inside its own parent (an FAQ's questions). Only sections
 * and elements are offered in the Add panel.
 */
export type ComponentPlace = "section" | "element" | "layout" | "child";

/** The value of a choice of `options`, a field's choices. */
type ChoiceOf<Options> = Options extends readonly { readonly value: infer Value }[] ? Value : never;

/** What a field of definition `Field` stores, on one device. */
type StoredOne<Field extends FieldDef> = Field extends { readonly kind: "text" | "richtext" }
  ? string
  : Field extends { readonly kind: "select" | "spacing"; readonly options: infer Options }
    ? ChoiceOf<Options>
    : Field extends { readonly kind: "slider"; readonly steps: infer Steps }
      ? ChoiceOf<Steps>
      : Field extends { readonly kind: "color" }
        ? string
        : Field extends { readonly kind: "toggle" }
          ? boolean
          : Field extends { readonly kind: "box" }
            ? BoxValue
            : Field extends { readonly kind: "media" }
              ? ImageValue
              : Field extends { readonly kind: "link" }
                ? LinkValue
                : Field extends { readonly kind: "icon" }
                  ? string
                  : Field extends { readonly kind: "code" }
                    ? string
                    : Field extends { readonly kind: "pages" }
                      ? readonly string[]
                      : Field extends { readonly kind: "list" }
                        ? readonly Readonly<Record<string, unknown>>[]
                        : Field extends { readonly kind: "slot" }
                          ? readonly NodeDoc[]
                          : never;

/** What a field stores: per device too, for a field set per device (F-ED-4). */
type StoredValue<Field extends FieldDef> = Field extends { readonly responsive: true }
  ? Responsive<StoredOne<Field>>
  : StoredOne<Field>;

/**
 * A component's defaults: a stored value for some of its `fields`. A default for a field it
 * doesn't have, or a choice it doesn't offer, is a type error.
 */
export type DefaultsOf<Fields extends Readonly<Record<string, FieldDef>>> = {
  readonly [Name in keyof Fields]?: StoredValue<Fields[Name]>;
};

/**
 * What `render` gets for a field of definition `Field`, on one device. Text edited on the canvas
 * arrives as a node ready to render; a choice is always one of its choices; an image or link is
 * there only when it's valid.
 */
type ValueOne<Field extends FieldDef> = Field extends {
  readonly kind: "text";
  readonly inline: true;
}
  ? ReactNode
  : Field extends { readonly kind: "text" }
    ? string
    : Field extends { readonly kind: "richtext" }
      ? ReactNode
      : Field extends { readonly kind: "media" }
        ? ImageValue | undefined
        : Field extends { readonly kind: "link" }
          ? // A page path or web address typed as text before link fields (older sites).
            LinkValue | string | undefined
          : Field extends { readonly kind: "icon" }
            ? string | undefined
            : Field extends { readonly kind: "list" }
              ? readonly ListItem[]
              : StoredOne<Field>;

/** What `render` gets for a field: per device too, for a field set per device (F-ED-4). */
type FieldValue<Field extends FieldDef> = Field extends { readonly responsive: true }
  ? Responsive<ValueOne<Field>>
  : ValueOne<Field>;

/** The names of `Fields` that are slots, which `render` gets as components. */
type SlotNames<Fields extends Readonly<Record<string, FieldDef>>> = {
  [Name in keyof Fields]: Fields[Name] extends { readonly kind: "slot" } ? Name : never;
}[keyof Fields];

/**
 * The values `render` gets: one for each field but the slots, and `variant`, the layout chosen,
 * for a component with layout variants. `bindings` says which fields show a Site Settings value
 * (see `boundText`).
 */
export type ValuesOf<
  Fields extends Readonly<Record<string, FieldDef>>,
  Variant extends string = never,
> = {
  readonly [Name in Exclude<keyof Fields, SlotNames<Fields>>]: FieldValue<Fields[Name]>;
} & ([Variant] extends [never] ? unknown : { readonly variant: Variant }) & {
    readonly bindings?: unknown;
  };

/**
 * A slot field as `render` gets it: a component that shows the slot's elements. Its `className`
 * goes on the element that holds them, Puck's drop zone on the canvas and a `<div>` in the export,
 * so a layout set there (a grid) lays out the slot's elements alike in both. Without one, the
 * export adds no element: the elements are the component's own children.
 *
 * `as` makes that element a list, `<ol>` or `<ul>`, for a slot whose elements are each an `<li>`
 * (a Steps section's steps, #1134). Puck's drop zone takes the same `as`. On the canvas each
 * element still sits in Puck's wrapper inside the list, so the list's layout is a grid or flex,
 * never a rule for its own `li`s. `tbody` makes it a table's body, for a slot whose elements are
 * each a `<tr>` (a Table's rows, 6.16c): the canvas styles draw each row's wrapper as the row.
 *
 * `role` says a `<ul>` without markers is a list (a List's tags, #1574), which Safari and VoiceOver
 * forget once its markers are gone.
 */
export type SlotComponent = ComponentType<{
  readonly className?: string;
  readonly as?: "ol" | "ul" | "tbody";
  readonly role?: "list" | undefined;
}>;

/** What a component's `render` gets, from `defineComponent`'s fields. */
export type RenderPropsOf<
  Fields extends Readonly<Record<string, FieldDef>>,
  Variant extends string = never,
> = {
  readonly id: string;
  readonly values: ValuesOf<Fields, Variant>;
  /** Each slot field, as a component that shows its content. */
  readonly slots: { readonly [Name in SlotNames<Fields>]: SlotComponent };
  readonly context: RenderContext;
};
