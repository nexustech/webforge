import { componentReason, optionsOf, t } from "@webforge/i18n/components";
import { type Breakpoint, hasLink, type Responsive, resolveResponsive } from "@webforge/model";
import { useContext } from "react";
import { byDevices, hasShadowOn } from "../appearance.js";
import { boundImage } from "../bindings.js";
import { FooterColumnContext } from "../column-form.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  type DrawnFrame,
  drawnFrame,
  FRAME_CORNERS,
  FRAME_FIELD,
  FramedPicture,
  PHONE_WIDTH_CLASS,
} from "../device-frame.js";
import { MARGIN_FIELD, marginClasses, SectionWidthContext } from "../frame.js";
import { FOOTER_COLUMN, onAnyDevice } from "../hidden-fields.js";
import { ENLARGE_ATTRIBUTE, EnlargeLink } from "../lightbox.js";
import { LOGO_HEIGHTS, LOGO_SIZES } from "../logo-sizes.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
  hoverAddsShadow,
  hoverClasses,
  PICTURE_HOVER_FIELDS,
  tiltClasses,
  withTilt,
} from "../motion.js";
import { EMPTY_PICTURE_CLASSES, Picture, pictureRatio, placedPicture } from "../picture.js";
import {
  opensLarger,
  PICTURE_LINK_FIELD,
  pictureLinkAttributes,
  pictureLinkClasses,
} from "../picture-link.js";
import { responsiveClasses } from "../responsive-value-classes.js";
import type { ResolvedImage } from "../schema.js";
import { ALIGNMENT_FIELD } from "./button.js";
import {
  ColumnsLayoutContext,
  type ImageFrame,
  imageSizes,
  spansWindow,
} from "./column-layouts.js";
import { IMAGE_SHAPE, IMAGE_SHAPES, type ImageShape } from "./image-shapes.js";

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
 * cover it; in a frame (#1636), the shape is the frame's. A component, so it can read the Columns it is in on the canvas as in the
 * export.
 */
function ImagePicture({
  image,
  alt,
  frame,
  width,
  shape,
  height,
  rounded,
}: {
  readonly image: ResolvedImage;
  readonly alt: string;
  readonly frame: DrawnFrame | undefined;
  readonly width: Responsive<(typeof IMAGE_WIDTHS)[number]>;
  readonly shape: Responsive<ImageShape>;
  readonly height: Responsive<ImageHeight>;
  readonly rounded: boolean;
}) {
  const layout = useContext(ColumnsLayoutContext);
  const sectionPx = useContext(SectionWidthContext);
  const maxPx = (breakpoint: Breakpoint) => IMAGE_WIDTH_PX[resolveResponsive(width, breakpoint)];
  const across = spansWindow(maxPx("desktop"), layout, sectionPx);
  if (frame !== undefined) {
    return (
      <FramedPicture
        frame={frame}
        image={image}
        alt={alt}
        sizes={imageSizes(maxPx, layout, sectionPx)}
        spansWindow={across}
      />
    );
  }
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
        spansWindow={across}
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
      spansWindow={across}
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
  icon: "image",
  category: t("category.media"),
  fields: {
    // A Blog's design can show each post's picture here (6.10a).
    image: { kind: "media", label: t("field.image"), itemBindable: true },
    width: {
      kind: "slider",
      label: t("field.imageWidth"),
      responsive: true,
      steps: optionsOf("field.imageWidth.", IMAGE_WIDTHS),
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
      options: optionsOf("field.logoSize.", LOGO_SIZES),
      shownWhen: (_values, site) => site.parent?.type === FOOTER_COLUMN,
    },
    // A browser window or a phone round a screenshot (#1636). It says how the image is cut, so it
    // wins over Shape, whose value is kept: were each off for the other, an AI app that set both
    // would leave neither to change.
    frame: FRAME_FIELD,
    shape: {
      kind: "select",
      label: t("field.imageShape"),
      help: t("field.imageShape.help"),
      responsive: true,
      options: optionsOf("field.imageShape.", IMAGE_SHAPES),
      unavailable: (values) =>
        drawnFrame(values.frame) === undefined
          ? undefined
          : componentReason("field.imageShape.unavailable"),
    },
    height: {
      kind: "slider",
      label: t("field.imageHeight"),
      // Only while its Shape is Set height on some device.
      shownWhen: (values) => onAnyDevice(values.shape, (one) => one === "height"),
      responsive: true,
      steps: optionsOf("field.imageHeight.", IMAGE_HEIGHTS),
    },
    alignment: ALIGNMENT_FIELD,
    rounded: {
      kind: "toggle",
      label: t("field.rounded"),
      group: "style",
      // Not with a frame, but a logo in a Footer column has none, whatever its Frame says.
      shownWhen: (values, site) =>
        site.parent?.type === FOOTER_COLUMN || drawnFrame(values.frame) === undefined,
    },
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
    ...withTilt(PICTURE_HOVER_FIELDS),
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  columnHides: ["width", "frame", "shape", "height"],
  // A frame has its own shape and corners (`rounded`), and a phone its own width (#1636).
  hidesWhen: {
    width: { when: { frame: "phone" } },
    height: { unless: { frame: "none" } },
  },
  defaults: {
    width: "full",
    size: "medium",
    frame: "none",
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
    const resolved = placedPicture(placed, context);
    // In a Footer column, as high as the Header's logo at its size, as wide as that makes it (HF-9);
    // elsewhere as wide as its width token, its classes as before.
    const inFooter = useContext(FooterColumnContext);
    const align = IMAGE_ALIGN_CLASS[values.alignment];
    // In a Footer column it's a logo, which no frame is for; without its image it has none.
    const drawn = inFooter || resolved === null ? undefined : drawnFrame(values.frame);
    const sized = inFooter
      ? `w-fit max-w-full ${align}`
      : `w-full ${align} ${drawn === "phone" ? PHONE_WIDTH_CLASS : responsiveClasses(values.width, (value) => IMAGE_WIDTH_CLASS[value])}`;
    const frame = `site-image ${sized}${marginClasses(values.margin)}${entranceClasses(values)}`;
    const entrance = entranceAttributes(values);
    if (resolved === null) {
      const hint = context.emptyImage?.();
      return hint === undefined ? null : (
        <div className={`${frame} ${EMPTY_PICTURE_CLASSES}`} {...entrance}>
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
        frame={drawn}
        width={values.width}
        shape={values.shape}
        height={values.height}
        rounded={values.rounded}
      />
    );
    // A link (CP-9, #1541): the picture is the link, named by its alt text alone, so one without
    // alt text is a link with no name, which Site Check finds. The caption stays outside it.
    const corners =
      drawn !== undefined ? FRAME_CORNERS[drawn] : values.rounded ? "rounded-box" : "";
    const linked = pictureLinkAttributes(values.link, context, corners);
    // A shadow, or a hover's, is the figure's, so it has the picture's corners, or its frame's.
    // Corners chosen in Appearance are marked to win over these, on the devices they're chosen for.
    const shadowed =
      corners === ""
        ? ""
        : byDevices((device) =>
            hasShadowOn(values, device) || hoverAddsShadow(values, device) ? corners : "",
          );
    // Opened larger (3.20): a link to its largest JPEG or PNG, which any browser shows. With the
    // script, the page's one single-picture lightbox shows it whole whatever its shape, with the
    // figure's caption: the export adds it once to a page with such an Image (#646).
    const enlarge = opensLarger(values);
    const name = alt.trim() !== "" ? alt : caption;
    return (
      <figure
        className={`${frame}${shadowed === "" ? "" : ` ${shadowed}`}${tiltClasses(values)}${hoverClasses(values, "picture")}`}
        {...entrance}
        {...(enlarge ? { [ENLARGE_ATTRIBUTE]: "" } : {})}
      >
        {linked !== undefined ? (
          <a {...linked}>{picture}</a>
        ) : enlarge ? (
          <EnlargeLink
            href={resolved.src}
            name={name}
            siteText={context.siteText}
            className={pictureLinkClasses(corners)}
          >
            {picture}
          </EnlargeLink>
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

/** An Image (2.9). */
export const imageComponents: Readonly<Record<string, ComponentDef>> = {
  Image: image,
};
