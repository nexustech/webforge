import { optionsOf, t } from "@webforge/i18n/components";
import { INVERSE_THEME, PADDED_COLUMN_CLASS, type TextOn } from "@webforge/model";
import { createContext, type ReactNode } from "react";
import {
  APPEARANCE_FIELD_NAMES,
  APPEARANCE_FIELDS,
  APPEARANCE_FIELDS_WITHOUT_TEXT,
  appearanceBoxClasses,
  appearanceSubtitleClasses,
  appearanceTextClasses,
  DIALOG_FIELDS,
  DIALOG_TITLE_FIELDS,
} from "./appearance.js";
import {
  BACKGROUND_FIELD_NAMES,
  BACKGROUND_FIELDS,
  backgroundClasses,
  SectionBackground,
} from "./background.js";
import { boxClasses } from "./box-classes.js";
import { SectionBoxText } from "./box-text.js";
import { FramedOrColumn } from "./column-form.js";
import type { ComponentDef } from "./component-def.js";
import { type ComponentSpec, defineFramedSection } from "./define.js";
import {
  ENTRANCE_FIELD_NAMES,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
  SECTION_ENTRANCE_FIELDS,
  sectionEntrance,
} from "./motion.js";
import { BACKGROUND_DEFAULTS } from "./overlay.js";
import { coversBackground } from "./picture-behind.js";
import { DEVICES } from "./responsive-classes.js";
import type {
  DefaultsOf,
  FieldDef,
  RenderContext,
  RenderPropsOf,
  SpareHeight,
  ValuesOf,
} from "./schema.js";
import { eachDevice, isSurface, type TextsAround, textInSection } from "./text-around.js";
import { textOnBackgroundClasses } from "./text-on-background.js";
import {
  PageHeadingHere,
  SectionSubtitleAppearance,
  SectionTitleAppearance,
  type TextGround,
  TextGroundContext,
} from "./typography.js";

/** A section's own padding (`px-4 py-16`), for the sides left unset (1.32). */
export const SECTION_PADDING = { top: 16, right: 4, bottom: 16, left: 4 } as const;

/**
 * A section's padding classes ({@link PADDING_FIELD}), {@link SECTION_PADDING} for unset sides;
 * with `underHeader`, the Header's height above them too, for the section a Header is joined to
 * (HH-1).
 */
export function sectionPadding(value: unknown, underHeader = false): string {
  return boxClasses(value, "padding", SECTION_PADDING, undefined, underHeader);
}

/**
 * A title written on the canvas (#1997): a section's, a card's or an element's heading, the one
 * field every section with a header has.
 */
export const TITLE_FIELD = {
  kind: "text",
  label: t("field.title"),
  inline: true,
} as const satisfies FieldDef;

/**
 * Text written on the canvas (#1997): a section's intro under its title, or an item's body. A
 * field that differs (bound to a collection item, or with a label of its own) is written out.
 */
export const TEXT_FIELD = {
  kind: "richtext",
  label: t("field.text"),
  inline: true,
} as const satisfies FieldDef;

/**
 * A section's text under its title that can be left out (#2966): the switch, off unless it's set,
 * and the text, as {@link TEXT_FIELD}. For a section that gains a text its saved sites don't have:
 * spread both into its fields, give `text` starter wording and `showText: false` in its defaults,
 * and draw them with `SectionHeader`'s `showText`. While it's off the text is hidden everywhere
 * (`hiddenFieldsOf`): not drawn, exported or checked. Turned on for a section stored without the
 * text, it stores the starter wording in the same step, so there is something to click and change.
 */
export const OPTIONAL_TEXT_FIELDS = {
  showText: {
    kind: "toggle",
    label: t("field.showText"),
    help: t("field.showText.help"),
    partners: (on, { text }) => (on === true ? { text } : {}),
  },
  text: { ...TEXT_FIELD, help: t("field.showText.textHelp") },
} as const satisfies Readonly<Record<string, FieldDef>>;

/**
 * Plain text written on the canvas (#1997): a line with no formatting (a Hero's or a Call to
 * action's lead, a slide's quote, a list item), labelled "Text" as {@link TEXT_FIELD} is.
 */
export const PLAIN_TEXT_FIELD = {
  kind: "text",
  label: t("field.text"),
  inline: true,
} as const satisfies FieldDef;

/**
 * One small line of plain text (#1640), drawn with `SmallLine`: a note under a button, a line above
 * a title. `label` says which. It's typed in the Edit panel, as a button's label is, not on the
 * canvas, where an empty text would still take its line; so while it's empty it draws nothing, and
 * a section that gains one changes no saved site.
 */
export const smallLineField = (label: string, help?: string) =>
  ({
    kind: "text",
    label,
    ...(help === undefined ? {} : { help }),
  }) as const satisfies FieldDef;

/**
 * A section's padding, per side and device (1.32): *Space inside*, its CSS name in its help and
 * for the search (F23, #1180).
 */
export const PADDING_FIELD = {
  kind: "box",
  label: t("field.padding"),
  help: t("field.padding.help"),
  alsoCalled: "padding",
  property: "padding",
  responsive: true,
} as const satisfies FieldDef;

/**
 * A margin above and below, per device (1.32): *Space outside*, its CSS name in its help and for
 * the search (F23, #1180). A section's left and right stay `auto`, centring it, and an element's
 * are its section's padding.
 */
export const MARGIN_FIELD = {
  kind: "box",
  label: t("field.margin"),
  help: t("field.margin.help"),
  alsoCalled: "margin",
  property: "margin",
  responsive: true,
  sides: ["top", "bottom"],
} as const satisfies FieldDef;

/** The margin classes of a {@link MARGIN_FIELD} value, after a space; nothing when unset. */
export function marginClasses(value: unknown): string {
  const classes = boxClasses(value, "margin", {}, ["top", "bottom"]);
  return classes === "" ? "" : ` ${classes}`;
}

/**
 * Every class a `box` field's value can draw with, found with no render (#1944): a padding as
 * {@link sectionPadding} draws it, with a Header joined and without, and a margin as
 * {@link marginClasses} does. They are the only two that draw a `box` field; a class of a component's
 * own that changes with its padding is in its `followsPadding`.
 */
export function boxFieldClasses(property: "padding" | "margin", value: unknown): string[] {
  const drawn =
    property === "padding"
      ? `${sectionPadding(value)} ${sectionPadding(value, true)}`
      : marginClasses(value);
  return drawn.split(" ").filter((name) => name !== "");
}

/**
 * A section's colours (2.4, F-DS-3): the page's, or the theme's reversed ones, a dark band on a
 * light theme and a light one on a dark theme. A reversed section is daisyUI's nested theme
 * (`data-theme`, {@link INVERSE_THEME}), so everything inside it takes the reversed colours.
 */
export const COLORS_FIELD = {
  kind: "select",
  label: t("field.sectionColors"),
  help: t("field.sectionColors.help"),
  options: [
    { label: t("field.sectionColors.page"), value: "page" },
    { label: t("field.sectionColors.inverse"), value: "inverse" },
  ],
} as const satisfies FieldDef;

/** How wide a section's content is at most (3.21, PF-4), narrowest first. */
export const CONTENT_WIDTHS = ["narrow", "medium", "wide", "full"] as const;
export type ContentWidth = (typeof CONTENT_WIDTHS)[number];

/**
 * A section's content width (3.21, PF-4): how wide its content is at most, inside its padding. Its
 * background still spans the page. Each kind's default is the width it used before. The Header and
 * the Footer have it too (HF-10).
 */
export const CONTENT_WIDTH_FIELD = {
  kind: "select",
  label: t("field.contentWidth"),
  help: t("field.contentWidth.help"),
  group: "style",
  options: optionsOf("field.contentWidth.", CONTENT_WIDTHS),
} as const satisfies FieldDef;

/** Each content width's class: 768, 896 and 1152 px, or the page's width less the padding. */
const CONTENT_WIDTH_CLASS: Readonly<Record<ContentWidth, string>> = {
  narrow: "max-w-3xl",
  medium: "max-w-4xl",
  wide: "max-w-6xl",
  full: "max-w-none",
};

/** Each content width in pixels; Full has no cap. */
export const CONTENT_WIDTH_PX: Readonly<Record<ContentWidth, number | undefined>> = {
  narrow: 768,
  medium: 896,
  wide: 1152,
  full: undefined,
};

/** A content width's pixels, from a section's values: always one of its choices when drawn. */
function contentWidthPx(value: unknown): number | undefined {
  const width = CONTENT_WIDTHS.find((choice) => choice === value);
  return width === undefined ? CONTENT_WIDTH_PX.medium : CONTENT_WIDTH_PX[width];
}

/** The class that caps a section's content at `width`; `mx-auto` beside it centres it. */
export function contentWidthClass(width: ContentWidth): string {
  return CONTENT_WIDTH_CLASS[width];
}

/** The narrower of two content widths: a layout's own measure, never wider than the section's. */
export function narrowerWidth(a: ContentWidth, b: ContentWidth): ContentWidth {
  return CONTENT_WIDTHS.indexOf(a) <= CONTENT_WIDTHS.indexOf(b) ? a : b;
}

/**
 * How wide the content of the section an element is in is at most, in pixels (3.21): undefined
 * for Full, and outside a section, where an Image asks for a larger file rather than a blurry one.
 * An Image's `sizes` reads it, so the browser fetches no larger a file than it shows.
 */
export const SectionWidthContext = createContext<number | undefined>(undefined);

/**
 * The fields every section has, which {@link defineSection} adds: its entrance too (F-DS-5), and
 * the Appearance group (2.22).
 */
type FrameFields = {
  readonly contentWidth: typeof CONTENT_WIDTH_FIELD;
  readonly colors: typeof COLORS_FIELD;
  readonly padding: typeof PADDING_FIELD;
  readonly margin: typeof MARGIN_FIELD;
} & typeof SECTION_ENTRANCE_FIELDS &
  typeof APPEARANCE_FIELDS &
  typeof DIALOG_FIELDS &
  Partial<typeof DIALOG_TITLE_FIELDS> &
  Partial<typeof BACKGROUND_FIELDS>;

/** The names of {@link FrameFields}, which a section can't give a field of its own. */
const FRAME_FIELDS = [
  "contentWidth",
  "colors",
  "padding",
  "margin",
  ...ENTRANCE_FIELD_NAMES,
  ...APPEARANCE_FIELD_NAMES,
  ...(Object.keys(DIALOG_FIELDS) as (keyof typeof DIALOG_FIELDS)[]),
  ...(Object.keys(DIALOG_TITLE_FIELDS) as (keyof typeof DIALOG_TITLE_FIELDS)[]),
  ...BACKGROUND_FIELD_NAMES,
] as const;

/** The fields of a section: its own, and its frame's. */
type Fields = Readonly<Record<string, FieldDef>>;

/** What {@link defineSection} takes: a section's own fields, and how to draw its frame and inside. */
export type SectionSpec<F extends Fields, Variant extends string = never> = Omit<
  ComponentSpec<F & FrameFields, Variant>,
  "place" | "fields" | "render"
> & {
  /**
   * Its own fields; its content width, colours, padding, margin, entrance and Appearance group are
   * added (a field of those names is refused).
   */
  readonly fields: F & {
    readonly contentWidth?: never;
    readonly colors?: never;
    readonly padding?: never;
    readonly margin?: never;
    readonly entrance?: never;
    readonly entranceDelay?: never;
  } & { readonly [Name in keyof typeof APPEARANCE_FIELDS]?: never };
  /**
   * `false` for a section with no title of its own (a plain Section): the Appearance group's Text
   * controls, which style a section's title, are left out (2.22b). A test checks every section
   * that draws no title says so.
   */
  readonly titled?: false;
  /** Its name in the `site-<name>` class every exported page and test finds it by: "hero". */
  readonly name: string;
  /**
   * `false` for a section with no background image and no overlay (Contact buttons). `"own"` for
   * one that draws its own picture behind its content (the Hero's behind-the-text layout): no
   * background image field (2.26), but the overlay's fields, for that picture (HH-3), which it
   * draws itself with `overlayLayer`.
   */
  readonly background?: false | "own";
  /**
   * The frame's classes from its values: its background and layout ("hero bg-base-200"), and,
   * from where the section is, its height under a Header with its own band (HH-4). Without one, a
   * section has the page's own background, `bg-base-100` (#1997); `() => ""` for one drawn with no
   * background of its own.
   */
  readonly frame?: (values: ValuesOf<F & FrameFields, Variant>, place?: SectionPlace) => string;
  /** Whether the section fills the window's height with `values` (`ComponentDef.fillsWindow`). */
  readonly fillsWindow?: (values: ValuesOf<F & FrameFields, Variant>) => boolean;
  /**
   * Attributes on the frame from its values, for its behaviour (`data-wf-gallery`), and its name
   * in the site's words (`context.siteText`).
   */
  readonly frameAttributes?: (
    values: ValuesOf<F & FrameFields, Variant>,
    context: RenderContext,
  ) => Readonly<Record<string, string>>;
  /**
   * Whether the section's padding goes on its column instead, which its render draws with
   * {@link sectionPadding} and {@link PADDED_COLUMN_CLASS}: the section is then a band without it.
   */
  readonly paddedColumn?: (values: ValuesOf<F & FrameFields, Variant>) => boolean;
  /** The inside of the frame. */
  readonly render: (props: RenderPropsOf<F & FrameFields, Variant>) => ReactNode;
  /**
   * Its column form (HF-4, 5.39): what it draws in a column of the Footer, without the frame, its
   * title as the column's. Only a section the Footer's columns take has one.
   */
  readonly column?: (props: RenderPropsOf<F & FrameFields, Variant>) => ReactNode;
};

/**
 * The room a section whose column holds its padding makes for a Header joined to it (HH-1): the
 * Header's height, above the column's own padding.
 */
const UNDER_HEADER = "pt-(--wf-header-h)";

/**
 * The text colour role a frame's `classes` set, as a colour ref (#544): `text-neutral-content`
 * gives `neutral-content`. Without one, on a theme colour the frame fills with, that colour's own
 * text colour, which the section sets on its content (the Hero's picture behind the text, on
 * Neutral). `undefined` when they set neither, and the section's text is the page's.
 */
function frameText(classes: string): string | undefined {
  const roles = "primary|secondary|accent|neutral|info|success|warning|error";
  return (
    new RegExp(`(?:^|\\s)text-((?:base|${roles})-content)(?=\\s|$)`).exec(classes)?.[1] ??
    new RegExp(`(?:^|\\s)bg-(${roles})(?=\\s|$)`).exec(classes)?.[1]?.concat("-content")
  );
}

/** The theme colour a frame's `classes` fill it with (`bg-base-200` gives `base-200`), if any. */
function frameGround(classes: string): string | undefined {
  return /(?:^|\s)bg-((?:base-[123]00|primary|secondary|accent|neutral|info|success|warning|error))(?=\s|$)/.exec(
    classes,
  )?.[1];
}

/**
 * What the small lines straight in a section sit on (#1640), and so whether they fade, from its
 * `texts` and the `ground` its frame fills it with.
 */
function textGroundOf(texts: TextsAround, ground = "base-100"): TextGround {
  const each = DEVICES.map((device) => texts[device]);
  if (each.some(({ chosen }) => chosen)) return "chosen";
  // A layout for a picture without one has its overlay on the frame's own ground, still a band.
  const isFrames = ({ on, behind, by }: TextOn) =>
    by === "frame" ||
    (by === "picture" && (typeof behind === "object" ? behind.on : on) === ground);
  // Hovered, the text goes with that colour, and a small line has to as well (#2974).
  if (!each.every(({ rest, hovered }) => isFrames(rest) && isFrames(hovered))) return "other";
  return isSurface({ on: ground }) ? "surface" : "band";
}

/** Where a section is on its page, for its frame (`SectionSpec.frame`). */
type SectionPlace = {
  /**
   * It's the page's first section, filling the window under a Header with its own band
   * (`RenderContext.belowHeader`, HH-4): its height leaves the Header's room.
   */
  readonly belowHeader: boolean;
  /** It's the section a Header is joined to (`RenderContext.joinedHeader`, HH-1). */
  readonly joined: boolean;
};

/** The classes on the section that takes a short page's spare height (`RenderContext.spareHeight`). */
const SPARE_HEIGHT = { above: "mt-auto", grows: "grow content-center" } as const;

/** {@link SPARE_HEIGHT}'s classes for `spare`. */
export const spareHeightClasses = ({ grows }: SpareHeight): string =>
  grows ? SPARE_HEIGHT.grows : SPARE_HEIGHT.above;

/** Each class of {@link SPARE_HEIGHT}, which only an exported page has: Site Check knows them. */
export const SPARE_HEIGHT_CLASSES: readonly string[] = Object.values(SPARE_HEIGHT).flatMap(
  (classes) => classes.split(" "),
);

/** A section's frame when it says nothing: the page's own background (#1997). */
const PAGE_BACKGROUND = () => "bg-base-100";

/**
 * A section (2.19): {@link defineComponent} for a page band, which adds what every section has.
 * It gets its content width ({@link CONTENT_WIDTH_FIELD}), whose default each section gives, its
 * colours ({@link COLORS_FIELD}), a padding (from {@link SECTION_PADDING} for the sides
 * left unset; on its column instead with `paddedColumn`) and a margin, and is drawn in one frame:
 * `<section class="site-<name> <its frame's classes> <padding> <margin>">`, with `data-theme` when
 * its colours are reversed, holding what `render` draws. `defineComponent` refuses a section, so
 * every section has the same frame and the same frame fields.
 */
export function defineSection<const F extends Fields, const Variant extends string = never>(
  spec: SectionSpec<F, Variant> & {
    readonly defaults: NoInfer<DefaultsOf<F & FrameFields>> & {
      readonly contentWidth: ContentWidth;
    };
  },
): ComponentDef {
  const {
    name,
    frame = PAGE_BACKGROUND,
    frameAttributes,
    paddedColumn,
    render,
    column,
    fields,
    behaviours,
    titled,
    background,
    ...rest
  } = spec;
  const appearance = titled === false ? APPEARANCE_FIELDS_WITHOUT_TEXT : APPEARANCE_FIELDS;
  // The Appearance group's background and box before its text and text colour (F23, #1180): a
  // section is mostly its background, and its text has elements of its own. Spread after them,
  // the text fields and the colour keep their own order at the end; the box fields are first.
  const { lookColor: _textColour, ...box } = APPEARANCE_FIELDS_WITHOUT_TEXT;
  const boxFirst = { ...box, ...(appearance as typeof APPEARANCE_FIELDS) };
  const { backgroundImage, ...overlayFields } = BACKGROUND_FIELDS;
  for (const own of FRAME_FIELDS) {
    if (Object.hasOwn(fields, own)) {
      throw new Error(`'${spec.label}' declares its own "${own}": defineSection adds it`);
    }
  }
  // Its background image is drawn behind its content, as any picture its own layouts draw (#670).
  const pictureBehind = [
    ...(rest.pictureBehind ?? []),
    ...(background === undefined ? [{ field: "backgroundImage" }] : []),
  ];
  // Its title, which `SectionTitle` draws: the page's main heading on a page with none of its own,
  // if it is the first section with one (#1173). A Hero's title is one of its own already.
  const declared: Fields = fields;
  const titleField =
    titled !== false && rest.mainHeading === undefined && declared.title?.kind === "text"
      ? "title"
      : undefined;
  // The line under it, in the section's subtitle look (3.13b): its `text`, as `SectionLead` and
  // `SectionIntro` draw it. A test draws each section and checks its subtitle's colour shows (#2945).
  const subtitleField =
    titled !== false && (declared.text?.kind === "text" || declared.text?.kind === "richtext")
      ? "text"
      : undefined;
  // The Style tab shows its groups in the order of their first fields (F23, #1180): the section's
  // own options (its layout among them), then Appearance with its background first, then its
  // text, then Spacing.
  const withFrame = {
    // A background image (2.26) first on the Content tab, as before.
    ...(background === undefined ? { backgroundImage } : {}),
    ...fields,
    contentWidth: CONTENT_WIDTH_FIELD,
    colors: COLORS_FIELD,
    // Its overlay (2.26), in the Appearance group, before the rest of it.
    ...(background === false ? {} : overlayFields),
    ...boxFirst,
    // Style this ‹component›…'s deeper groups (3.13b), which only the dialog shows, the Title
    // group's for a section with a title of its own.
    ...DIALOG_FIELDS,
    ...(titled === false ? {} : DIALOG_TITLE_FIELDS),
    padding: PADDING_FIELD,
    margin: MARGIN_FIELD,
    ...SECTION_ENTRANCE_FIELDS,
  };
  // Its column form draws its own fields alone (#1334): in a Footer column, its frame's fields and
  // its layout are hidden, and its entrance doesn't ship.
  const columnHides =
    column === undefined
      ? undefined
      : [
          ...Object.keys(withFrame).filter((name) => !Object.hasOwn(fields, name)),
          ...(rest.variants === undefined ? [] : ["variant"]),
        ];
  return defineFramedSection<F & FrameFields, Variant>({
    ...rest,
    ...(pictureBehind.length === 0 ? {} : { pictureBehind }),
    ...(titleField === undefined ? {} : { titleField }),
    ...(subtitleField === undefined ? {} : { subtitleField }),
    ...(columnHides === undefined ? {} : { columnHides }),
    place: "section",
    // Its corners, left to the theme, are a box's (product/11, 3.12 note 7).
    themeCorners: "box",
    fields: withFrame,
    // Its own behaviours, and `animate` for its entrance.
    behaviours: (values) => {
      // Every section's values have the frame's fields, which generic types can't see through.
      const stored: Readonly<Record<string, unknown>> = values;
      return [
        ...(typeof behaviours === "function" ? behaviours(values) : (behaviours ?? [])),
        ...entranceBehaviours(stored),
      ];
    },
    // The text colour its frame sets for a layout, if any: the overlay check reads its text so (#544).
    sectionText: (values) => frameText(frame(values as ValuesOf<F & FrameFields, Variant>)),
    // The theme colour its frame fills it with for a layout, if any: a joined Header reads it (HH-1).
    sectionGround: (values) => frameGround(frame(values as ValuesOf<F & FrameFields, Variant>)),
    // A new section has the page's colours, as one with no value has: choosing them is no change.
    // Its overlay is set too, so the Edit panel shows what a background image would get (2.26).
    defaults: {
      colors: "page",
      ...(background === false ? {} : BACKGROUND_DEFAULTS),
      ...rest.defaults,
    },
    render: (props) => {
      const { values } = props;
      // Every section's values have the frame's fields, which generic types can't see through.
      const stored: Readonly<Record<string, unknown>> = values;
      // Its own entrance, or the theme's Animations' where it follows them (5.44, MO-1).
      const moving = sectionEntrance(stored, props.context.animations);
      // The section a Header is joined to (HH-1) makes room for it above its own padding.
      const underHeader = props.id === props.context.joinedHeader?.section;
      const place = { belowHeader: props.context.belowHeader === props.id, joined: underHeader };
      // The page's first section where it fills the window, under the Header's band or joined to
      // it: `joined.js` measures where it starts (`--wf-above-h`), so an Announcement bar above
      // leaves room too (#1489).
      const fills =
        (place.belowHeader || place.joined) && rest.fillsWindow?.(values) === true
          ? { "data-wf-fills": "" }
          : {};
      const ownFrame = frame(values, place);
      const drawing = { pictureBehind, defaults: rest.defaults };
      // Its Background is under a picture's overlay, which its text goes with (#2974).
      const covered = coversBackground(drawing, stored);
      const classes = [
        `site-${name}`,
        ownFrame,
        `${paddedColumn?.(values) === true ? (underHeader ? UNDER_HEADER : "") : sectionPadding(stored.padding, underHeader)}${marginClasses(stored.margin)}${entranceClasses(moving)}`.trim(),
        appearanceBoxClasses(stored),
        covered ? "" : textOnBackgroundClasses(stored),
        backgroundClasses(stored),
        // It takes the height left over on a page shorter than the window (#2809).
        props.context.spareHeight?.section === props.id
          ? spareHeightClasses(props.context.spareHeight)
          : "",
      ].filter((part) => part !== "");
      // The text straight in it, and what that's on (#2965, #2974, #3026).
      const filled = { ground: frameGround(ownFrame), text: frameText(ownFrame) };
      const texts = eachDevice((device) => textInSection(drawing, stored, filled, device));
      const theme = stored.colors === "inverse" ? { "data-theme": INVERSE_THEME } : {};
      const framed = (
        <section
          className={classes.join(" ")}
          {...(frameAttributes?.(values, props.context) ?? {})}
          {...fills}
          {...theme}
          {...entranceAttributes(moving)}
        >
          {/* The background image and its overlay, behind what the section draws (2.26). */}
          <SectionBackground
            values={stored}
            context={props.context}
            // The page's first section: its image is above the fold, so it loads at once.
            eager={props.id === props.context.firstSection}
          />
          <SectionTitleAppearance.Provider value={appearanceTextClasses(stored)}>
            <SectionSubtitleAppearance.Provider value={appearanceSubtitleClasses(stored)}>
              {/* Its title is the page's main heading where it has none of its own (#1173). */}
              <PageHeadingHere value={props.id === props.context.pageHeading}>
                <SectionWidthContext value={contentWidthPx(stored.contentWidth)}>
                  {/* What the boxes in it need: the text colour it has (#2965, #2974). */}
                  <SectionBoxText texts={texts}>
                    <TextGroundContext value={textGroundOf(texts, filled.ground)}>
                      {render(props)}
                    </TextGroundContext>
                  </SectionBoxText>
                </SectionWidthContext>
              </PageHeadingHere>
            </SectionSubtitleAppearance.Provider>
          </SectionTitleAppearance.Provider>
        </section>
      );
      // In a Footer column, its column form instead (5.39).
      return column === undefined ? (
        framed
      ) : (
        <FramedOrColumn framed={framed} column={column(props)} />
      );
    },
  });
}
