import type { ComponentId, NodeDoc, OwnDrawing, TextStyle } from "@webforge/model";
import type { ReactNode } from "react";
import type { Collects } from "./collects.js";
import { kindIn, type ShowsBusiness } from "./component-facts.js";
import { type HidesWhen, hiddenFieldsOf, type ShownAtLeast } from "./hidden-fields.js";
import type { MayBeLeftOut } from "./left-out.js";
import type { HeadingKind, MainHeading } from "./main-heading.js";
import type { OwnSurface } from "./own-surface.js";
import type { PictureBehind } from "./picture-behind.js";
import type {
  BehaviourName,
  ComponentPlace,
  FieldDef,
  FieldSite,
  RenderContext,
  SlotComponent,
} from "./schema.js";

/** Props a component's `render` receives. */
export type ComponentRenderProps = {
  readonly id: string;
  /** Field values by field name. Inline-editable text arrives as a ready-to-render node. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Slot fields, rendered as components that show their content (see {@link SlotComponent}). */
  readonly slots: Readonly<Record<string, SlotComponent>>;
  readonly context: RenderContext;
};

/** A section or element users can add to a page. */
export type ComponentDef = {
  /** Display name, already translated (glossary terms: "Heading", "Section"). */
  readonly label: string;
  /**
   * The Lucide icon it is known by in the Add panel and Layers, by its current name ("megaphone").
   * No other kind has the same (#1753): `pnpm icons-check` checks it. A site's own components all
   * have one icon. Always set on one {@link defineComponent} made; optional only for the tests that
   * build a definition by hand, and one that goes through `catalogueOf` needs it.
   */
  readonly icon?: string;
  /** Where it goes; an element when left out. */
  readonly place?: ComponentPlace;
  /** Its group in the Add panel, already translated ("Heroes", "Text"). */
  readonly category?: string;
  /**
   * Offered in the Add panel in Advanced mode only (F-ED-11), as Custom Code is. One already on a
   * page shows, and can be selected and edited, in either mode.
   */
  readonly advancedOnly?: true;
  /**
   * The same component with some values set, each offered in the Add panel as an entry of its own
   * (2.11): the Booking button is a Button reading "Book now" (F-CM-7). Placing one places this
   * component, so it edits and exports as any other.
   */
  readonly presets?: readonly {
    /** Unique among this component's presets: "booking". */
    readonly id: string;
    /** Its name in the Add panel, already translated ("Booking button"). */
    readonly label: string;
    /** Its Lucide icon in the Add panel, no kind's nor another preset's (#1753). */
    readonly icon: string;
    /** What it sets over the component's defaults. */
    readonly values: Readonly<Record<string, unknown>>;
  }[];
  /**
   * Its drawing depends on whether it's the first shown of its list (#1542): a question that starts
   * open. What draws the list then tells it, for `useIsFirstShown`.
   */
  readonly asksIfFirst?: true;
  /**
   * Its rich text field that an item hides while it's closed (#3043): an FAQ question's answer. On
   * the canvas a click doesn't open the item, so the Edit panel has a field for this text too.
   */
  readonly foldedField?: string;
  /** Set on a section {@link defineSection} framed: every section is (2.19). */
  readonly framed?: true;
  readonly fields: Readonly<Record<string, FieldDef>>;
  readonly defaults: Readonly<Record<string, unknown>>;
  /**
   * The fields each layout variant doesn't use (#311), by the variant's value: the Edit panel
   * hides them while it is chosen ({@link fieldsHiddenBy}). Their values stay in the document.
   */
  readonly variantHides?: Readonly<Record<string, readonly string[]>>;
  /**
   * Fields shown only while a number field, its own or its parent's, is at least some number
   * (6.16c): a Table's headings past its Columns, and its rows' cells. Hidden, they keep their
   * values; the Edit panel, the catalogue as data and Site Check read it ({@link fieldsHiddenBy}),
   * and the component draws only those shown.
   */
  readonly shownAtLeast?: Readonly<Record<string, ShownAtLeast>>;
  /**
   * Fields hidden while others, its own or its parent's, have some values, or unless they do
   * (#1635). As `shownAtLeast`, it's data, so Site Check and the export leave the field out as the
   * Edit panel does. Use it for whatever an element's values decide; a field's `shownWhen`, a
   * function that Site Check can't read, is for what the site decides (its logo, its menu), or for
   * what no match on values can say where nothing checks the field.
   */
  readonly hidesWhen?: Readonly<Record<string, HidesWhen>>;
  /**
   * The fields its column form doesn't use (HF-4, 5.39): a section's frame and its layout, which a
   * section drawn in a Footer column leaves out ({@link defineSection} sets them). Hidden there,
   * they keep their values ({@link fieldsHiddenBy}).
   */
  readonly columnHides?: readonly string[];
  /**
   * The text colour a section's frame draws by itself, from its values (#544): a colour ref, such
   * as a Call to action Banner's `neutral-content`, or `undefined` for the page's own. The check of
   * its text over a background image's overlay (2.26) reads it against that.
   */
  readonly sectionText?: (values: Readonly<Record<string, unknown>>) => string | undefined;
  /**
   * The theme colour a section's frame fills it with, from its values: a colour role, such as a
   * Hero's `base-200` beside its picture, or `undefined` for none, where the page's shows. A Header
   * joined to the section reads it (HH-1): on the page's own colours, it keeps its band.
   */
  readonly sectionGround?: (values: Readonly<Record<string, unknown>>) => string | undefined;
  /**
   * Whether a section with `values` fills the window's height (a Hero at _Whole screen_, HH-4): as
   * a page's first section under a Header with its own band, it leaves the Header's room
   * (`RenderContext.belowHeader`).
   */
  readonly fillsWindow?: (values: Readonly<Record<string, unknown>>) => boolean;
  /**
   * The classes it draws that change with its section's **Space inside**, besides the section's own
   * padding, from its values with their defaults: a Hero's gap between its text and the image that
   * fills its other half (#1587). Each is a padding or margin in px, its default too (`pr-[40px]`,
   * never `pr-10`), which the canvas lays over its CSS at once while a handle is dragged (#1944).
   */
  readonly followsPadding?: (values: Readonly<Record<string, unknown>>) => readonly string[];
  readonly render: (props: ComponentRenderProps) => ReactNode;
  /**
   * Scripts the exported site must include when this component is used: always, or as its values
   * (with its defaults) ask (a Header's `sticky` behaviour only when it is sticky).
   */
  readonly behaviours?:
    | readonly BehaviourName[]
    | ((values: Readonly<Record<string, unknown>>) => readonly BehaviourName[]);
  /**
   * Those an element of one of the site's own components with `props`, as it's stored, drew a use of
   * (#2164): a drawing is found by the values stored, so its defaults aren't put in first.
   */
  readonly drawnBehaviours?: (props: Readonly<Record<string, unknown>>) => readonly BehaviourName[];
  /**
   * The theme's text style its text is set in (h1–h6, body, small), from its values with their
   * defaults; none for a component without text of its own. Sets how much contrast a colour on it
   * needs (WCAG AA's large text, 1.37).
   */
  readonly textStyle?: (values: Readonly<Record<string, unknown>>) => TextStyle | undefined;
  /**
   * Set on a component whose colour colours a drawing, not text (an Icon, Social links' logos):
   * WCAG AA asks 3:1 of graphics (1.4.11), not text's 4.5:1, so the colour field and Site Check
   * measure it as one (#670).
   */
  readonly graphic?: true;
  /**
   * The pictures it draws behind its content (#670): a section's background image (2.26), which
   * {@link defineSection} adds, and a Hero's image in its background layout. Text on one isn't
   * measured for contrast, as a picture's colours can't be known (`drawsPictureBehind`, `picture-behind.ts`).
   */
  readonly pictureBehind?: readonly PictureBehind[];
  /**
   * The theme's corner token its own corners come from while its Appearance leaves them to the
   * theme: `field` for a Button (daisyUI's buttons and fields), `box` for a section. None where no
   * one token decides them. The Edit panel names it (3.12, CT-3).
   */
  readonly themeCorners?: "box" | "field";
  /**
   * How it writes the page's main heading, `<h1>` (#982): Site Check counts one per page by it.
   * None for a component that writes none.
   */
  readonly mainHeading?: MainHeading;
  /**
   * What it collects from a visitor (#1643): a message through the form service, or a sign-up to
   * the person's own address, and for which of its values. Site Check finds forms by it, never by
   * a component's name. None for a component that collects nothing.
   */
  readonly collects?: Collects;
  /**
   * The surfaces it draws itself on, besides its Appearance's (#1641), by its fields: a card that
   * takes the theme's colours in turn, one in the other palette's, a layout with a ground of its
   * own (a Call to action's banner, #2935), or a box in one of the page's surfaces (#3026). The
   * colour field and Site Check measure text in it on them (`textDownTo`). None for a component
   * that sits on its parent's.
   */
  readonly ownSurface?: readonly OwnSurface[];
  /** It shows something from another site, a video or a map, which may set cookies (#1995). */
  readonly embedsThirdParty?: true;
  /** The field holding its own HTML, CSS and script (#1995), which Site Check and the export read. */
  readonly ownCode?: { readonly field: string };
  /** The field holding its payment link: it sells something (#1995), which Site Check checks. */
  readonly sells?: { readonly linkField: string };
  /**
   * Its fields holding a rating (#1532, #1599): what someone, or many people, gave the business, as
   * a choice, or the text beside it ("from 120 reviews"). One a generated change writes is marked as
   * an example, as a made-up review is, and Site Check lists it until the person has checked it.
   */
  readonly ratings?: readonly string[];
  /**
   * Its text fields that are a price by what they're for (#3068, #3069): a plan's, a dish's. A
   * number in one is compared as an amount with what the person gave, whatever its currency, and
   * Site Check asks about a section's made-up prices in one line.
   */
  readonly prices?: readonly string[];
  /** Its fields that say what somebody said about the business, and who they are: see {@link SaidBy}. */
  readonly saidBy?: SaidBy;
  /** The date field (`YYYY-MM-DD`) after which it's out of date (#1995), which Site Check tips on. */
  readonly expires?: { readonly lastDayField: string };
  /** Which of Site Settings' business facts it shows (#1995), which structured data reads. */
  readonly showsBusiness?: ShowsBusiness;
  /** It lists dishes: a food business's menu, which its structured data links to (#3044). */
  readonly listsDishes?: true;
  /** It lists prices: a restaurant's menu to its structured data, with no dishes listed (#1995). */
  readonly listsPrices?: true;
  /**
   * It's made to open a page (a Hero): as its page's first section, its settings lead to the
   * Header's **Background** (HH-1, #1995).
   */
  readonly opensPage?: true;
  /**
   * The field its title is in, which `SectionTitle` draws: a titled section's `title`, set by
   * `defineSection`. On a page with no main heading of its own, the first section with a title
   * writes it as the page's `<h1>` (#1173, `pageHeadings`). None for a component without one, or
   * with a main heading of its own (a Hero).
   */
  readonly titleField?: string;
  /**
   * The field its subtitle is in, the line under its title that *Style this ‹component›…*'s
   * subtitle settings style: a titled section's `text`, set by `defineSection`. The colour field
   * and Site Check measure the subtitle's colour only on a component with one (#2945), and those
   * settings are hidden while it's hidden, or there is none (#2947).
   */
  readonly subtitleField?: string;
  /**
   * Nothing in it writes the page's main heading (`pageHeadings`): a Footer column (5.39), whose
   * large Heading is an `<h2>` at the same size. What it holds draws so through
   * `FooterColumnContext`.
   */
  readonly noMainHeading?: true;
  /**
   * Props over its `defaults` that a preview of it draws (the Add panel's, #1175), never placed on
   * a page: what it shows once filled in where its defaults leave it empty, such as a Gallery's
   * images. Each slot's nodes need ids of their own.
   */
  readonly sample?: Readonly<Record<string, unknown>>;
  /**
   * Its place on Theme Studio's sample page (CT-11, #982), from 1: the sections that between them
   * show every colour role, text style, button and card.
   */
  readonly studioSample?: number;
  /**
   * On a site it stays in the screen's corner at its own size (`pinned`, set by the export),
   * whatever its place (#1725): a preview of the library's section draws it at its own size, as an
   * element, not as a page scaled down to the preview's width. A shared copy of it, a section of
   * the person's own, is still drawn as a page. The Contact buttons.
   */
  readonly floats?: true;
  /**
   * The theme's controls Theme Studio shows with it (#982): `buttons`, the buttons' tokens beside
   * its look; `cardStyle`, it's the section drawn for the theme's card style.
   */
  readonly themeControls?: readonly ThemeControl[];
  /**
   * One of the site's own components (C1, ADR 0028), not Webforge's: its id in the site's
   * `components` part and the contract it was written for. Its fields and defaults are its
   * descriptor's. The canvas draws it from `RenderContext.drawing`, a build from the drawings its
   * list was made with (C5, #2163), by `drawingOf`.
   */
  readonly stored?: {
    readonly id: ComponentId;
    readonly contract: number;
    readonly drawingOf?: (props: Readonly<Record<string, unknown>>) => OwnDrawing | undefined;
  };
} & MayBeLeftOut &
  Pick<HeadingKind, "drawnHeadings">;

/**
 * The text fields of a component that say what somebody said, and who (#1228, #1533): a testimonial's,
 * a Quote's. One a generated change writes is always marked as an example, whatever it says, as only
 * the person knows whether anybody said it. Published as real, a made-up one is a fake review.
 */
export type SaidBy = {
  readonly fields: readonly string[];
  /** Its own samples read as real ones, so a new one an AI adds has those marked too. */
  readonly samplesAreExamples?: true | undefined;
};

/** One of {@link ComponentDef}'s `themeControls`. */
export type ThemeControl = "buttons" | "cardStyle";

/**
 * The fields `def`'s chosen layout doesn't use (#311), or its values or `site` don't (a field's
 * `shownWhen`), from its `values` (with its defaults): the Edit panel hides them, and shows them
 * again with their values once they are used. Without `site`, as on a site whose menu links to no
 * section; without its `parent`, a field shown by its parent's values shows.
 */
export function fieldsHiddenBy(
  def: Pick<
    ComponentDef,
    "variantHides" | "shownAtLeast" | "hidesWhen" | "columnHides" | "subtitleField"
  > & {
    readonly fields?: ComponentDef["fields"];
    readonly defaults?: ComponentDef["defaults"];
  },
  values: Readonly<Record<string, unknown>>,
  site: FieldSite = { menuLinksToSections: false },
): ReadonlySet<string> {
  // The rule Site Check and the catalogue as data read too (#670).
  const hidden = hiddenFieldsOf(def, values, site.parent);
  // A field shown only with some values (3.19), an Image's Height, or on some sites (5.10b).
  for (const [name, field] of Object.entries(def.fields ?? {})) {
    if (field.shownWhen?.(values, site) === false) hidden.add(name);
  }
  return hidden;
}

/** The components available on the canvas and in exported sites, by component type. */
export type ComponentLibrary = {
  readonly components: Readonly<Record<string, ComponentDef>>;
  /**
   * Names the list for the export's page cache (#2158): two lists with the same key draw every
   * component alike, so a page drawn with one is kept for the other. Left out, a list is known by
   * itself only, the same object. A site's own list names what a build of it depends on
   * (`withStoredComponents`).
   */
  readonly key?: string | undefined;
};

/**
 * A component's fields in `library`, by its type: for `@webforge/model`'s `slotFieldsOf` and
 * {@link secondOfOne}. None for a type the library doesn't have.
 */
export const libraryFields =
  (library: ComponentLibrary) =>
  (type: string): ComponentDef["fields"] | undefined =>
    Object.hasOwn(library.components, type) ? library.components[type]?.fields : undefined;

/**
 * The fields of `node` the export doesn't draw where it is, in `parent` (#670): its layout's
 * unused ones, those its values or its parent's leave unused, a text whose switch is off (#2966),
 * and a section's frame in a Footer column (#1334). Their pictures, files and behaviours aren't
 * exported, and their text is no visitor's: whatever reads a site's text leaves it out by this
 * (#1598). Without `parent`, a field shown by its parent's values shows.
 */
export function undrawnFields(
  library: ComponentLibrary,
  node: NodeDoc,
  parent?: NodeDoc,
): ReadonlySet<string> {
  const def = kindIn(library.components, node.type);
  if (def === undefined) return new Set();
  const held = parent === undefined ? undefined : kindIn(library.components, parent.type);
  return fieldsHiddenBy(
    def,
    { ...def.defaults, ...node.props },
    {
      menuLinksToSections: false,
      ...(parent === undefined
        ? {}
        : { parent: { type: parent.type, values: { ...held?.defaults, ...parent.props } } }),
    },
  );
}
