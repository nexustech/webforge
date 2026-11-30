import { t } from "@webforge/i18n/components";
import { type Breakpoint, hasLink, type Responsive, resolveResponsive } from "@webforge/model";
import { createContext, type ReactNode, useContext } from "react";
import { whereOwnColour } from "../appearance.js";
import { FooterColumnContext } from "../column-form.js";
import { defineComponent, LOOK_TARGET } from "../define.js";
import { MARGIN_FIELD, marginClasses, SectionWidthContext } from "../frame.js";
import { FOOTER_COLUMN } from "../hidden-fields.js";
import { isIconName, LucideIcon } from "../icons.js";
import {
  boundImage,
  type ComponentDef,
  colorClass,
  linkAttributes,
  onAnyDevice,
  responsiveClasses,
} from "../library.js";
import { ENLARGE_ATTRIBUTE } from "../lightbox.js";
import { LOGO_HEIGHTS, LOGO_SIZES } from "../logo-sizes.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
  HOVER_FIELDS,
  hoverClasses,
  hoverClassesOn,
  hoverOn,
  PICTURE_HOVER_FIELDS,
} from "../motion.js";
import { Picture, pictureRatio } from "../picture.js";
import { opensLarger, PICTURE_LINK_FIELD, pictureLinkAttributes } from "../picture-link.js";
import { PREVIEW_ATTRIBUTE } from "../previews.js";
import type { FieldDef, ResolvedImage } from "../schema.js";
import { SocialLogo, socialName } from "../social-icons.js";
import { BODY_TEXT_CLASSES, BUTTON_CLASSES } from "../typography.js";
import {
  COLUMN_LAYOUTS,
  COLUMN_LINE_UP_CLASS,
  COLUMN_LINE_UPS,
  type ColumnLayout,
  ColumnsLayoutContext,
  columnGridClasses,
  type ImageFrame,
  imageSizes,
  MAX_COLUMNS,
} from "./column-layouts.js";

const ALIGNMENTS = ["left", "centre", "right"] as const;
/** Where an element sits across its section: Left, Centre or Right. */
export const ALIGNMENT_FIELD = {
  kind: "select",
  label: t("field.alignment"),
  options: ALIGNMENTS.map((value) => ({ label: t(`field.alignment.${value}`), value })),
} as const satisfies FieldDef;

const IMAGE_WIDTHS = ["small", "medium", "large", "full"] as const;
/**
 * An Image's width tokens (2.17's handles snap to them): at most this wide, never wider than its
 * column. Full width says so, so a narrower width on a smaller device doesn't carry on above it.
 */
const IMAGE_WIDTH_CLASS = {
  small: "max-w-xs",
  medium: "max-w-md",
  large: "max-w-2xl",
  full: "max-w-none",
} as const;
/** How wide each width token lets an Image be, in pixels (`max-w-xs` is 20rem); full has no cap. */
const IMAGE_WIDTH_PX = { small: 320, medium: 448, large: 672, full: undefined } as const;
/** An Image across its section, by its alignment. */
const IMAGE_ALIGN_CLASS = { left: "mr-auto", centre: "mx-auto", right: "ml-auto" } as const;

/**
 * An Image's shapes (3.19, PF-2): its picture's own (Original), or one it is cut to fill around its
 * focal point (F-ED-21), its width ÷ its height; or a set height across its width.
 */
const IMAGE_SHAPES = ["original", "square", "landscape", "wide", "portrait", "height"] as const;
type ImageShape = (typeof IMAGE_SHAPES)[number];
/**
 * Each shape cut to a ratio, its width ÷ its height, and its classes, all of them setting the
 * picture's height and shape, so one device's replace another's. Original keeps the crop's shape
 * from Media, which the canvas gives as `--picture-ratio`, else the picture's own.
 */
const IMAGE_SHAPE = {
  original: { classes: "h-auto aspect-[var(--picture-ratio,auto)]", ratio: undefined },
  square: { classes: "h-auto aspect-square", ratio: 1 },
  landscape: { classes: "h-auto aspect-4/3", ratio: 4 / 3 },
  wide: { classes: "h-auto aspect-video", ratio: 16 / 9 },
  portrait: { classes: "h-auto aspect-3/4", ratio: 3 / 4 },
} as const satisfies Record<Exclude<ImageShape, "height">, unknown>;
const IMAGE_HEIGHTS = ["small", "medium", "large"] as const;
type ImageHeight = (typeof IMAGE_HEIGHTS)[number];
/** How high each height token is, in pixels, and its class (`h-60` is 15rem). */
const IMAGE_HEIGHT = {
  small: { px: 240, classes: "h-60" },
  medium: { px: 360, classes: "h-90" },
  large: { px: 480, classes: "h-120" },
} as const;

/** How an Image is cut on `breakpoint`, by its shape and, under Set height, its height there. */
function cutOn(
  shape: Responsive<ImageShape>,
  height: Responsive<ImageHeight>,
  breakpoint: Breakpoint,
): { readonly frame: ImageFrame; readonly classes: string } {
  const on = resolveResponsive(shape, breakpoint);
  if (on === "height") {
    const { px, classes } = IMAGE_HEIGHT[resolveResponsive(height, breakpoint)];
    return { frame: { height: px }, classes: `aspect-auto ${classes}` };
  }
  const { ratio, classes } = IMAGE_SHAPE[on];
  return { frame: ratio === undefined ? null : { ratio }, classes };
}

/**
 * An Image's picture, asking for a file no wider than it shows (X2): its width token on each
 * device, and in Columns the widest its column can be. Cut to a shape, as wide as it shows to
 * cover the frame. A component, so it can read the Columns it is in on the canvas as in the
 * export.
 */
function ImagePicture({
  image,
  alt,
  width,
  shape,
  height,
  rounded,
}: {
  readonly image: ResolvedImage;
  readonly alt: string;
  readonly width: Responsive<(typeof IMAGE_WIDTHS)[number]>;
  readonly shape: Responsive<ImageShape>;
  readonly height: Responsive<ImageHeight>;
  readonly rounded: boolean;
}) {
  const layout = useContext(ColumnsLayoutContext);
  const sectionPx = useContext(SectionWidthContext);
  const maxPx = (breakpoint: Breakpoint) => IMAGE_WIDTH_PX[resolveResponsive(width, breakpoint)];
  const corners = rounded ? " rounded-box" : "";
  // An Image that keeps its picture's shape on every device draws as it did before shapes, byte
  // for byte: the same classes, the Media crop inline and the same `sizes`, so an existing site's
  // Images, all of them Original, export unchanged (3.19).
  if (!onAnyDevice(shape, (one) => one !== "original")) {
    return (
      <Picture
        image={image}
        alt={alt}
        sizes={imageSizes(maxPx, layout, sectionPx)}
        className={`h-auto w-full${corners}`}
      />
    );
  }
  const cut = (breakpoint: Breakpoint) => cutOn(shape, height, breakpoint);
  const classes = responsiveClasses(
    {
      $responsive: {
        desktop: cut("desktop").classes,
        tablet: cut("tablet").classes,
        mobile: cut("mobile").classes,
      },
    },
    (each) => each,
  );
  return (
    <Picture
      image={image}
      alt={alt}
      sizes={imageSizes(
        maxPx,
        layout,
        sectionPx,
        (breakpoint) => cut(breakpoint).frame,
        pictureRatio(image),
      )}
      className={`w-full object-cover ${classes}${corners}`}
      shaped
    />
  );
}

/**
 * An image from Media (F-ED-5), as wide as its width token lets it, with its focal point kept in
 * view (F-ED-21) and an optional caption. Without an image it shows a hint on the canvas and
 * nothing in the export.
 */
const image = defineComponent({
  label: t("element.image"),
  category: t("category.media"),
  fields: {
    // A Blog's design can show each post's picture here (6.10a).
    image: { kind: "media", label: t("field.image"), itemBindable: true },
    width: {
      kind: "slider",
      label: t("field.imageWidth"),
      responsive: true,
      steps: IMAGE_WIDTHS.map((value) => ({ label: t(`field.imageWidth.${value}`), value })),
      // The canvas's width handles snap to these (2.17); full is as wide as the column.
      widths: Object.fromEntries(
        IMAGE_WIDTHS.map((value) => [value, IMAGE_WIDTH_PX[value] ?? null]),
      ),
    },
    // In a Footer column, a logo's sizes, as the Header's (HF-9): there they take the place of
    // Width, Shape and Height, so a logo isn't twice the height of the columns' titles.
    size: {
      kind: "select",
      label: t("field.size"),
      options: LOGO_SIZES.map((value) => ({ label: t(`field.logoSize.${value}`), value })),
      shownWhen: (_values, site) => site.parent?.type === FOOTER_COLUMN,
    },
    shape: {
      kind: "select",
      label: t("field.imageShape"),
      help: t("field.imageShape.help"),
      responsive: true,
      options: IMAGE_SHAPES.map((value) => ({ label: t(`field.imageShape.${value}`), value })),
    },
    height: {
      kind: "slider",
      label: t("field.imageHeight"),
      // Only while its Shape is Set height on some device.
      shownWhen: (values) => onAnyDevice(values.shape, (one) => one === "height"),
      responsive: true,
      steps: IMAGE_HEIGHTS.map((value) => ({ label: t(`field.imageHeight.${value}`), value })),
    },
    alignment: ALIGNMENT_FIELD,
    rounded: { kind: "toggle", label: t("field.rounded"), group: "style" },
    caption: { kind: "text", label: t("field.caption") },
    // Where a click goes (CP-9, #1541). A link wins over Open larger, whose value is kept for when
    // the link is removed. In a Blog's design there's no link: one there anyway (a paste, an AI app)
    // is left out as each post is drawn, so Open larger shows and applies.
    link: PICTURE_LINK_FIELD,
    enlarge: {
      kind: "toggle",
      label: t("field.imageEnlarge"),
      help: t("field.imageEnlarge.help"),
      group: "content",
      shownWhen: (values, site) => site.inDesign === true || !hasLink(values.link),
    },
    ...PICTURE_HOVER_FIELDS,
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  columnHides: ["width", "shape", "height"],
  defaults: {
    width: "full",
    size: "medium",
    shape: "original",
    height: "medium",
    alignment: "centre",
    rounded: false,
    caption: "",
    enlarge: false,
    hover: "none",
  },
  // Opened larger in the page's single-picture lightbox (3.20, #646); a linked one doesn't (#1541),
  // so a page of linked pictures loads no dialog.
  behaviours: (values) =>
    opensLarger(values) ? [...entranceBehaviours(values), "lightbox"] : entranceBehaviours(values),
  render: ({ values, context }) => {
    const placed = boundImage(values, "image", context);
    const resolved = placed === undefined ? null : context.image(placed.mediaId);
    // In a Footer column, as high as the Header's logo at its size, as wide as that makes it (HF-9);
    // elsewhere as wide as its width token, its classes as before.
    const inFooter = useContext(FooterColumnContext);
    const align = IMAGE_ALIGN_CLASS[values.alignment];
    const sized = inFooter
      ? `w-fit max-w-full ${align}`
      : `w-full ${align} ${responsiveClasses(values.width, (value) => IMAGE_WIDTH_CLASS[value])}`;
    const frame = `site-image ${sized}${marginClasses(values.margin)}${entranceClasses(values)}`;
    const entrance = entranceAttributes(values);
    if (resolved === null) {
      const hint = context.emptyImage?.();
      return hint === undefined ? null : (
        <div
          className={`${frame} flex aspect-video items-center justify-center rounded-box border-2 border-base-300 border-dashed p-4 text-center text-sm`}
          {...entrance}
        >
          {hint}
        </div>
      );
    }
    const caption = values.caption.trim();
    const alt = placed?.alt ?? resolved.alt;
    const picture = inFooter ? (
      <Picture
        image={resolved}
        alt={alt}
        // A Large logo is 64 px high: twice that covers a wide one, as the Header's does.
        sizes="320px"
        className={`${LOGO_HEIGHTS[values.size]} w-auto max-w-full object-contain${values.rounded ? " rounded-box" : ""}`}
      />
    ) : (
      <ImagePicture
        image={resolved}
        alt={alt}
        width={values.width}
        shape={values.shape}
        height={values.height}
        rounded={values.rounded}
      />
    );
    // A link (CP-9, #1541): the picture is the link, named by its alt text alone, so one without
    // alt text is a link with no name, which Site Check finds. The caption stays outside it.
    const linked = pictureLinkAttributes(values.link, context, values.rounded);
    // Opened larger (3.20): a link to its largest JPEG or PNG, which any browser shows. With the
    // script, the page's one single-picture lightbox shows it whole whatever its shape, with the
    // figure's caption: the export adds it once to a page with such an Image (#646).
    const enlarge = opensLarger(values);
    const name = alt.trim() !== "" ? alt : caption;
    return (
      <figure
        className={`${frame}${hoverClasses(values)}`}
        {...entrance}
        {...(enlarge ? { [ENLARGE_ATTRIBUTE]: "" } : {})}
      >
        {linked !== undefined ? (
          <a {...linked}>{picture}</a>
        ) : enlarge ? (
          <a
            href={resolved.src}
            className="block"
            aria-label={
              name === ""
                ? context.siteText("siteText.openLargerPicture")
                : context.siteText("siteText.openLargerPictureOf", { name })
            }
            data-wf-lightbox-item=""
          >
            {picture}
          </a>
        ) : (
          picture
        )}
        {caption === "" ? null : (
          <figcaption className="mt-2 text-center text-sm">{caption}</figcaption>
        )}
      </figure>
    );
  },
});

/**
 * A Button's styles: the theme's button style (new Buttons' default, PH2-14), or its own, Filled
 * (stored as "primary", what every Button had before), Second colour or Outline.
 */
const BUTTON_STYLES = ["theme", "primary", "secondary", "outline"] as const;
const BUTTON_SIZES = ["small", "medium", "large"] as const;
/** A Button's classes by its style and size, all from the catalogue's button classes (2.19). */
const BUTTON_KIND = {
  theme: { small: "primarySmall", medium: "primary", large: "primaryLarge" },
  primary: { small: "filledSmall", medium: "filled", large: "filledLarge" },
  secondary: { small: "secondarySmall", medium: "secondary", large: "secondaryLarge" },
  outline: { small: "outlineSmall", medium: "outline", large: "outlineLarge" },
} as const satisfies Record<string, Record<string, keyof typeof BUTTON_CLASSES>>;
/** A Button across its section, by its alignment (the Buy button's too). */
export const BUTTON_ALIGN_CLASS = {
  left: "justify-start",
  centre: "justify-center",
  right: "justify-end",
} as const;

/** A Button's alignment, with its hint under it on the canvas (#1256). */
const HINT_ALIGN_CLASS = { left: "items-start", centre: "items-center", right: "items-end" };

/** An Outline button's look at rest, held when hovered: no fill, its border and text its colour. */
const OUTLINE_HELD =
  " hover:[--btn-bg:#0000]! hover:[--btn-fg:var(--btn-color)]! hover:[--btn-border:var(--btn-color)]!";

/** A link drawn as a button: its text, where it goes, its style and size. */
const button = defineComponent({
  label: t("element.button"),
  themeControls: ["buttons"],
  category: t("category.basic"),
  fields: {
    label: { kind: "text", label: t("field.buttonLabel") },
    link: { kind: "link", label: t("field.buttonLink"), button: "label" },
    // Before its text (F-ED-22), in the text's size and colour.
    icon: { kind: "icon", label: t("field.icon") },
    style: {
      kind: "select",
      label: t("field.buttonStyle"),
      options: BUTTON_STYLES.map((value) => ({ label: t(`field.buttonStyle.${value}`), value })),
    },
    size: {
      kind: "select",
      label: t("field.size"),
      options: BUTTON_SIZES.map((value) => ({ label: t(`field.size.${value}`), value })),
    },
    alignment: ALIGNMENT_FIELD,
    ...HOVER_FIELDS,
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  behaviours: entranceBehaviours,
  defaults: {
    label: t("starter.buttonLabel"),
    style: "theme",
    size: "medium",
    alignment: "left",
  },
  // A Booking button (F-CM-7): a Button to the owner's booking page, whatever service it is on.
  // No provider presets and no script of theirs (GA3, Q4).
  presets: [
    {
      id: "booking",
      label: t("element.bookingButton"),
      values: { label: t("starter.bookingLabel") },
    },
  ],
  lookTarget: true,
  // Its corners are daisyUI's buttons' and fields' (3.12, CT-3).
  themeCorners: "field",
  render: ({ values, context }) => {
    const label = values.label.trim();
    // A colour or background of its own outranks the button's hover colours (2.22b): on the devices
    // it is set for, it darkens when hovered instead, unless its hover row says otherwise. An
    // Outline button also keeps its look there, as daisyUI would fill it with its own colour and
    // hide the label (`--btn-*` are daisyUI's).
    const own = whereOwnColour(
      values,
      (device) =>
        `${hoverOn(values, device) === "none" ? ` ${hoverClassesOn(values, device, "darken")}` : ""}${values.style === "outline" ? OUTLINE_HELD : ""}`,
    );
    const classes = `${BUTTON_CLASSES[BUTTON_KIND[values.style][values.size]]}${hoverClasses(values)}${own}`;
    const content = (
      <>
        {values.icon === undefined ? null : <LucideIcon name={values.icon} />}
        {label}
      </>
    );
    // Without a link it is left out of the export, never a link to `#` (#1256); on the canvas it is
    // drawn disabled, with a hint under it saying to add one.
    const linked = hasLink(values.link);
    const hint = label === "" || linked ? undefined : context.elementHint?.("buttonLink");
    const hinted = hint !== undefined && hint !== null;
    return (
      <div
        className={`site-button flex ${hinted ? `flex-col gap-2 ${HINT_ALIGN_CLASS[values.alignment]}` : BUTTON_ALIGN_CLASS[values.alignment]}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        {label === "" || (!linked && !hinted) ? null : linked ? (
          <a
            className={classes}
            {...linkAttributes(values.link, context)}
            // Its Appearance styles the button, not the row that aligns it (2.22b).
            {...{ [LOOK_TARGET]: "" }}
          >
            {content}
          </a>
        ) : (
          // Disabled, and said to be (2.15b), as a Buy button without its payment link.
          <span
            className={`${classes} btn-disabled`}
            aria-disabled="true"
            {...{ [LOOK_TARGET]: "" }}
          >
            {content}
          </span>
        )}
        {hinted ? <p>{hint}</p> : null}
      </div>
    );
  },
});

const SPACER_HEIGHTS = ["small", "medium", "large", "xlarge"] as const;
const SPACER_HEIGHT_CLASS = { small: "h-4", medium: "h-8", large: "h-16", xlarge: "h-24" } as const;

/** Empty space between elements, taller or shorter per device. */
const spacer = defineComponent({
  label: t("element.spacer"),
  category: t("category.basic"),
  fields: {
    height: {
      kind: "slider",
      label: t("field.spacerHeight"),
      responsive: true,
      steps: SPACER_HEIGHTS.map((value) => ({ label: t(`field.spacerHeight.${value}`), value })),
    },
  },
  defaults: { height: "medium" },
  render: ({ values }) => (
    <div
      className={`site-spacer ${responsiveClasses(values.height, (value) => SPACER_HEIGHT_CLASS[value])}`}
      aria-hidden="true"
    />
  ),
});

/** A line between elements, with an optional word on it ("or"). */
const divider = defineComponent({
  label: t("element.divider"),
  category: t("category.basic"),
  fields: {
    text: { kind: "text", label: t("field.dividerText") },
    margin: MARGIN_FIELD,
  },
  defaults: { text: "" },
  render: ({ values }) => {
    const text = values.text.trim();
    const margin = marginClasses(values.margin);
    // A plain line is a thematic break; one with a word is daisyUI's divider, its word read out.
    return text === "" ? (
      <hr className={`site-divider my-4 border-base-content/10${margin}`} />
    ) : (
      <div className={`site-divider divider${margin}`}>{text}</div>
    );
  },
});

const COLUMN_GAPS = ["small", "medium", "large"] as const;
const COLUMN_GAP_CLASS = { small: "gap-4", medium: "gap-8", large: "gap-12" } as const;

/**
 * Columns side by side (T3): one to four Column elements, each holding elements, laid out per
 * device: equal widths, one wide column, or stacked one under another, as they are on Mobile at
 * first. 2.17's toolbar adds, removes and lays them out.
 */
const columns = defineComponent({
  label: t("element.columns"),
  category: t("category.layout"),
  fields: {
    columns: { kind: "slot", label: t("field.columns"), allow: ["Column"], max: MAX_COLUMNS },
    layout: {
      kind: "select",
      label: t("field.columnLayout"),
      responsive: true,
      options: COLUMN_LAYOUTS.map((value) => ({ label: t(`field.columnLayout.${value}`), value })),
    },
    gap: {
      kind: "slider",
      label: t("field.columnGap"),
      responsive: true,
      steps: COLUMN_GAPS.map((value) => ({ label: t(`field.columnGap.${value}`), value })),
    },
    // Where the columns sit when one is taller than another (CP-14, #1544).
    lineUp: {
      kind: "select",
      label: t("field.columnLineUp"),
      help: t("field.columnLineUp.help"),
      options: COLUMN_LINE_UPS.map((value) => ({ label: t(`field.columnLineUp.${value}`), value })),
    },
    // The columns drawn last first, on the devices chosen: two or three of them (CP-14, #1544).
    lastFirst: {
      kind: "toggle",
      label: t("field.columnLastFirst"),
      help: t("field.columnLastFirst.help"),
      responsive: true,
      shownWhen: (values) =>
        Array.isArray(values.columns) &&
        (values.columns.length === 2 || values.columns.length === 3),
    },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  behaviours: entranceBehaviours,
  defaults: {
    columns: [0, 1].map((index) => ({
      type: "Column",
      props: {
        // Placing a Columns gives every element in it an id of its own.
        id: `column-${index}`,
        content: [
          {
            type: "Text",
            props: { id: `column-${index}-text`, text: `<p>${t("starter.columnText")}</p>` },
          },
        ],
      },
    })),
    layout: { $responsive: { desktop: "equal", mobile: "stacked" } },
    gap: "medium",
  },
  render: ({ values, slots }) => {
    const Columns = slots.columns;
    const layout: Responsive<ColumnLayout> = values.layout;
    // A Columns saved before #1544 has neither field: drawn as before.
    const placing = columnGridClasses(layout, values.lastFirst);
    const lineUp = COLUMN_LINE_UP_CLASS[values.lineUp] ?? "";
    const gap = responsiveClasses(values.gap, (value) => COLUMN_GAP_CLASS[value]);
    return (
      <div
        className={`site-columns${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        <ColumnsLayoutContext value={layout}>
          {/* The grid is the slot's own element, so the canvas lays them out as the export does. */}
          <Columns className={`grid ${placing} ${gap}${lineUp === "" ? "" : ` ${lineUp}`}`} />
        </ColumnsLayoutContext>
      </div>
    );
  },
});

/** One column of a Columns element: elements one under another. */
const column = defineComponent({
  label: t("element.column"),
  place: "child",
  fields: {
    content: { kind: "slot", label: t("field.content"), accepts: "element" },
  },
  defaults: { content: [] },
  // Marked for the canvas's *Show column outlines* preview (2.17), which outlines its edges.
  render: ({ slots, context }) => {
    const Content = slots.content;
    return (
      <div
        className="site-column min-w-0"
        {...(context.previews?.columnOutlines === true
          ? { [PREVIEW_ATTRIBUTE]: "column-outline" }
          : {})}
      >
        <Content className="flex flex-col gap-4" />
      </div>
    );
  },
});

const LIST_STYLES = ["bullets", "numbers", "plain"] as const;
/** A List's markers, and the space between its items. */
const LIST_CLASS = {
  bullets: "list-disc space-y-2 pl-6",
  numbers: "list-decimal space-y-2 pl-6",
  plain: "list-none space-y-2",
} as const;

/** The icon a List shows before each item instead of its markers (F-ED-22); none for markers. */
const ListIconContext = createContext<string | undefined>(undefined);

/** A List item's row: its List's icon, if it has one, then its text. */
function ListItemRow({ text }: { readonly text: ReactNode }) {
  const icon = useContext(ListIconContext);
  if (icon === undefined) return <li className="site-list-item">{text}</li>;
  return (
    <li className="site-list-item flex items-start gap-2">
      <LucideIcon name={icon} className="mt-[0.3em] size-[1em] shrink-0 text-primary" />
      <span>{text}</span>
    </li>
  );
}

/** A list of short texts: bullets, numbers, an icon or none, each item edited on the canvas. */
const list = defineComponent({
  label: t("element.list"),
  category: t("category.text"),
  fields: {
    items: { kind: "slot", label: t("field.listItems"), allow: ["ListItem"] },
    style: {
      kind: "select",
      label: t("field.listStyle"),
      options: LIST_STYLES.map((value) => ({ label: t(`field.listStyle.${value}`), value })),
      // An icon takes the markers' place, so no style would change anything. A name Lucide doesn't
      // have draws no icon, as the List reads it, so the style still counts then.
      unavailable: (values) =>
        isIconName(values.icon) ? t("field.listStyle.unavailable") : undefined,
    },
    // Before each item instead of its markers (F-ED-22).
    icon: { kind: "icon", label: t("field.listIcon"), help: t("field.listIcon.help") },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  behaviours: entranceBehaviours,
  defaults: {
    items: [0, 1, 2].map((index) => ({
      type: "ListItem",
      props: { id: `list-item-${index}`, text: t("starter.listItem") },
    })),
    style: "bullets",
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    // An icon replaces the markers: a plain list with it before each item.
    const style = values.icon === undefined ? values.style : "plain";
    const className = `site-list ${BODY_TEXT_CLASSES} ${LIST_CLASS[style]}${marginClasses(values.margin)}${entranceClasses(values)}`;
    const entrance = entranceAttributes(values);
    // Without a class the slot adds no element, so its items are the list's own <li>s.
    return (
      <ListIconContext value={values.icon}>
        {style === "numbers" ? (
          <ol className={className} {...entrance}>
            <Items />
          </ol>
        ) : (
          // Safari and VoiceOver drop a list's semantics once its markers are gone: say it is one.
          <ul className={className} role={style === "plain" ? "list" : undefined} {...entrance}>
            <Items />
          </ul>
        )}
      </ListIconContext>
    );
  },
});

/** One item of a List. */
const listItem = defineComponent({
  label: t("element.listItem"),
  place: "child",
  fields: {
    text: { kind: "text", label: t("field.text"), inline: true },
  },
  defaults: { text: t("starter.listItem") },
  render: ({ values }) => <ListItemRow text={values.text} />,
});

const ICON_SIZES = ["small", "medium", "large", "xlarge"] as const;
const ICON_SIZE_CLASS = {
  small: "size-6",
  medium: "size-8",
  large: "size-12",
  xlarge: "size-16",
} as const;
const ICON_COLOURS = ["default", "primary", "secondary", "accent"] as const;

/**
 * One of Lucide's icons on its own (F-ED-22), drawn as inline SVG. Decorative unless it has a
 * label, which names it for screen readers ("Phone").
 */
const icon = defineComponent({
  label: t("element.icon"),
  category: t("category.basic"),
  fields: {
    icon: { kind: "icon", label: t("field.icon") },
    label: { kind: "text", label: t("field.iconLabel"), help: t("field.iconLabel.help") },
    size: {
      kind: "slider",
      label: t("field.size"),
      responsive: true,
      steps: ICON_SIZES.map((value) => ({ label: t(`field.iconSize.${value}`), value })),
    },
    color: {
      kind: "color",
      label: t("field.color"),
      options: ICON_COLOURS.map((value) => ({ label: t(`field.color.${value}`), value })),
    },
    alignment: ALIGNMENT_FIELD,
    ...PICTURE_HOVER_FIELDS,
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: {
    icon: "star",
    label: "",
    size: "medium",
    color: "primary",
    alignment: "left",
    hover: "none",
  },
  // Its colour colours the drawing: held to graphics' 3:1, not text's (#670).
  graphic: true,
  behaviours: entranceBehaviours,
  lookTarget: true,
  render: ({ values }) => {
    const size = responsiveClasses(values.size, (value) => ICON_SIZE_CLASS[value]);
    const colour = colorClass("text", values.color);
    return (
      <div
        className={`site-icon flex ${BUTTON_ALIGN_CLASS[values.alignment]}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        {values.icon === undefined ? null : (
          <LucideIcon
            // Its Appearance styles the drawing, not the row that aligns it (2.22b).
            {...{ [LOOK_TARGET]: "" }}
            name={values.icon}
            className={`${colour === "" ? size : `${size} ${colour}`}${hoverClasses(values)}`}
            label={values.label}
          />
        )}
      </div>
    );
  },
});

const SOCIAL_SIZES = ["small", "medium", "large"] as const;
const SOCIAL_SIZE_CLASS = { small: "size-5", medium: "size-6", large: "size-8" } as const;

/**
 * Links to the site's pages on social networks, each by its logo (PH2-4), from Site Settings →
 * Social & sharing: a profile added there shows on every page at once. Nothing in the export
 * without any.
 */
const socialLinks = defineComponent({
  label: t("element.socialLinks"),
  category: t("category.basic"),
  fields: {
    size: {
      kind: "slider",
      label: t("field.size"),
      steps: SOCIAL_SIZES.map((value) => ({ label: t(`field.iconSize.${value}`), value })),
    },
    color: {
      kind: "color",
      label: t("field.color"),
      help: t("field.socialColor.help"),
      options: ICON_COLOURS.map((value) => ({ label: t(`field.color.${value}`), value })),
    },
    alignment: ALIGNMENT_FIELD,
    margin: MARGIN_FIELD,
  },
  defaults: { size: "medium", color: "default", alignment: "left" },
  // Its colour colours the logos: held to graphics' 3:1, not text's (#670).
  graphic: true,
  render: ({ values, context }) => {
    const profiles = context.socialProfiles ?? [];
    const className = `site-social flex flex-wrap gap-3 ${BUTTON_ALIGN_CLASS[values.alignment]}${marginClasses(values.margin)}`;
    if (profiles.length === 0) {
      const hint = context.socialHint?.();
      return hint === undefined ? null : <div className={className}>{hint}</div>;
    }
    const logo = `${SOCIAL_SIZE_CLASS[values.size]} ${colorClass("text", values.color)}`.trim();
    return (
      // biome-ignore lint/a11y/noRedundantRoles: Safari and VoiceOver drop a list's semantics without markers.
      <ul className={`${className} m-0 list-none p-0`} role="list">
        {profiles.map((profile, index) => {
          const name = socialName(profile);
          return (
            // Profiles have no ids, and render in the order Site Settings keep them.
            <li key={index}>
              {/* rel="me": the page is the site's own profile there (Mastodon verifies it). */}
              <a href={profile.url} rel="me" aria-label={name} title={name}>
                <SocialLogo network={profile.network} className={logo} />
              </a>
            </li>
          );
        })}
      </ul>
    );
  },
});

/** The basic elements (2.9): Image, Button, Spacer, Divider, Columns, List, Icon and Social links. */
export const elementsComponents: Readonly<Record<string, ComponentDef>> = {
  Image: image,
  Button: button,
  Spacer: spacer,
  Divider: divider,
  Columns: columns,
  Column: column,
  List: list,
  ListItem: listItem,
  Icon: icon,
  SocialLinks: socialLinks,
};
