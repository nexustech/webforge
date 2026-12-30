import { optionsOf, t } from "@webforge/i18n/components";
import { isRecord, PICTURE_STRIP_CLASS } from "@webforge/model";
import {
  type ComponentProps,
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
} from "react";
import { cardPictureSizes } from "../card-rows.js";
import { carouselFrame } from "../carousel-frame.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  contentWidthClass,
  defineSection,
  OPTIONAL_TEXT_FIELDS,
  SectionWidthContext,
  TITLE_FIELD,
} from "../frame.js";
import { Lightbox } from "../lightbox.js";
import { Picture, pictureField, pictureRatio, placedImage, placedPicture } from "../picture.js";
import {
  opensLarger,
  PICTURE_LINK_FIELD,
  pictureLinkAttributes,
  pictureLinkClasses,
} from "../picture-link.js";
import { plainText } from "../plain-text.js";
import type { RenderContext } from "../schema.js";
import { starterItems } from "../section-items.js";
import { SectionHeader } from "../typography.js";
import type { GAPS } from "./basic.js";
import { CUT_SHAPES, type CutShape, IMAGE_SHAPE } from "./image-shapes.js";

const GALLERY_LAYOUTS = ["grid", "masonry", "featured", "row"] as const;
type GalleryLayout = (typeof GALLERY_LAYOUTS)[number];

/** How many images go across on a wide page (#1531, CP-1). */
const ACROSS = ["2", "3", "4", "5", "6"] as const;
type Across = (typeof ACROSS)[number];

/** The space between a Gallery's images: the section's spacing's first three steps (#1531). */
const GALLERY_GAPS = [
  "none",
  "small",
  "medium",
] as const satisfies readonly (typeof GAPS)[number][];
type GalleryGap = (typeof GALLERY_GAPS)[number];

/** How many images go across on a phone, a tablet and a wide page. */
type Counts = readonly [phone: number, tablet: number, wide: number];

/**
 * How many images go across, on a phone, a tablet and a wide page, for each count on a wide page
 * (#1531): at most two on a phone, so none is narrower than a thumb can tap, and at most three on
 * a tablet (product owner, 27 Nov 2026). Grid, Natural shapes and Row, which shows a part of the next
 * besides; the first image large has its own, {@link FEATURED_COUNTS}.
 */
const COUNTS: Readonly<Record<Across, Counts>> = {
  "2": [2, 2, 2],
  "3": [2, 3, 3],
  "4": [2, 3, 4],
  "5": [2, 3, 5],
  "6": [2, 3, 6],
};

/**
 * Each count's grid columns, split where the gap goes so the defaults give today's classes in
 * today's order: its phone's, then its tablet's and wide page's. Every class whole, for Tailwind.
 */
const GRID_COLUMNS: Readonly<Record<Across, readonly [string, string]>> = {
  "2": ["grid-cols-2", ""],
  "3": ["grid-cols-2", "md:grid-cols-3"],
  "4": ["grid-cols-2", "md:grid-cols-3 lg:grid-cols-4"],
  "5": ["grid-cols-2", "md:grid-cols-3 lg:grid-cols-5"],
  "6": ["grid-cols-2", "md:grid-cols-3 lg:grid-cols-6"],
};

/** Natural shapes' columns, as {@link GRID_COLUMNS}. */
const MASONRY_COLUMNS: Readonly<Record<Across, readonly [string, string]>> = {
  "2": ["columns-2", ""],
  "3": ["columns-2", "md:columns-3"],
  "4": ["columns-2", "md:columns-3 lg:columns-4"],
  "5": ["columns-2", "md:columns-3 lg:columns-5"],
  "6": ["columns-2", "md:columns-3 lg:columns-6"],
};

/**
 * The first image large's columns, its first image two across and two down. It has always shown
 * four on a tablet, which it keeps at four; at five or six a tablet shows three (#1531).
 */
const FEATURED_COLUMNS: Readonly<Record<Across, readonly [string, string]>> = {
  "2": ["grid-cols-2", ""],
  "3": ["grid-cols-2", "md:grid-cols-3"],
  "4": ["grid-cols-2", "md:grid-cols-4"],
  "5": ["grid-cols-2", "md:grid-cols-3 lg:grid-cols-5"],
  "6": ["grid-cols-2", "md:grid-cols-3 lg:grid-cols-6"],
};

/** The first image large's counts, as its {@link FEATURED_COLUMNS} show them (#2025). */
const FEATURED_COUNTS: Readonly<Record<Across, Counts>> = {
  "2": [2, 2, 2],
  "3": [2, 3, 3],
  "4": [2, 4, 4],
  "5": [2, 3, 5],
  "6": [2, 3, 6],
};

/** What tells a row's strip how many images go across ({@link PICTURE_STRIP_CLASS}), as {@link COUNTS}. */
const ROW_ACROSS: Readonly<Record<Across, string>> = {
  "2": "[--wf-across:2]",
  "3": "[--wf-across:2] md:[--wf-across:3]",
  "4": "[--wf-across:2] md:[--wf-across:3] lg:[--wf-across:4]",
  "5": "[--wf-across:2] md:[--wf-across:3] lg:[--wf-across:5]",
  "6": "[--wf-across:2] md:[--wf-across:3] lg:[--wf-across:6]",
};

/** How much of the next image shows at a row's edge, for its images' `sizes`: the strip's, a quarter. */
const PEEK = 0.25;

/**
 * Each space's classes: between grid cells, below each image in columns, and what a row's strip works
 * its images' widths out from.
 */
const GAP_CLASSES: Readonly<
  Record<GalleryGap, { readonly grid: string; readonly below: string; readonly row: string }>
> = {
  none: { grid: "gap-0", below: "[&>*]:mb-0", row: "[--wf-gap:0]" },
  small: { grid: "gap-4", below: "[&>*]:mb-4", row: "[--wf-gap:4]" },
  medium: { grid: "gap-8", below: "[&>*]:mb-8", row: "[--wf-gap:8]" },
};

/** Each cut shape's classes for a Gallery's images (`IMAGE_SHAPE`'s, on the images inside). */
const SHAPE_CLASSES: Readonly<Record<CutShape, string>> = {
  square: "[&_img]:aspect-square",
  landscape: "[&_img]:aspect-4/3",
  wide: "[&_img]:aspect-video",
  portrait: "[&_img]:aspect-3/4",
};

/** What fills each image's shape with it. */
const CUT_CLASSES = "[&_img]:h-full [&_img]:object-cover";

/** The classes a row's strip has besides the carousel's (#1667): its images' widths, space and shape. */
const rowClasses = (across: Across, shape: CutShape, gap: GalleryGap): string =>
  [
    PICTURE_STRIP_CLASS,
    ROW_ACROSS[across],
    GAP_CLASSES[gap].row,
    GAP_CLASSES[gap].grid,
    SHAPE_CLASSES[shape],
    CUT_CLASSES,
  ].join(" ");

/**
 * The classes of the element that holds the images (the slot's, see `SlotComponent`), by layout,
 * images across, shape and space (#1531): cut to one shape in a grid; their own shapes in columns,
 * which read down each column, so the tab and reading order runs down too; or the first image
 * large in a grid. At the defaults (four across, squares, small), exactly the classes a Gallery had
 * before these settings, so one made then draws as it did.
 */
function galleryClasses(
  layout: Exclude<GalleryLayout, "row">,
  across: Across,
  shape: CutShape,
  gap: GalleryGap,
): string {
  const space = GAP_CLASSES[gap];
  if (layout === "masonry") {
    const [phone, wider] = MASONRY_COLUMNS[across];
    return [phone, space.grid, wider, space.below, "[&>*]:break-inside-avoid"]
      .filter((part) => part !== "")
      .join(" ");
  }
  const [phone, wider] = (layout === "featured" ? FEATURED_COLUMNS : GRID_COLUMNS)[across];
  const parts = ["grid", phone, space.grid, wider, SHAPE_CLASSES[shape], CUT_CLASSES];
  if (layout === "featured") {
    parts.push("[&>*:first-child]:col-span-2 [&>*:first-child]:row-span-2");
  }
  return parts.filter((part) => part !== "").join(" ");
}

/**
 * What a Gallery tells its images (#1531): how many go across, and the shape its classes cut them to
 * (none in Natural shapes), so each asks for the width it shows (#2811) and a crop's own shape on the
 * canvas doesn't win over it (`Picture`'s `shaped`). With the first image large, which image that is
 * (#2025). In a row (#1667), that it's one, and how many images there are, where that's known.
 */
type GalleryShows = {
  readonly counts: Counts;
  readonly shape: CutShape | undefined;
  readonly first?: string | undefined;
  readonly row?: { readonly images: number | undefined } | undefined;
};

/**
 * Each of a Gallery's images' stored props, as the export has them; none on the canvas, where its
 * images aren't a list it can read.
 */
function imagePropsOf(
  values: Readonly<Record<string, unknown>>,
): readonly Readonly<Record<string, unknown>>[] | undefined {
  const images: unknown = values.images;
  if (!Array.isArray(images)) return undefined;
  const pictures: readonly unknown[] = images;
  return pictures.map((picture) =>
    isRecord(picture) && isRecord(picture.props) ? picture.props : {},
  );
}

/**
 * The ids of the Gallery's images the export writes, in order: those not hidden in Layers whose image
 * is chosen and found, since one without writes nothing. The first is the one `[&>*:first-child]`
 * makes large (#2025); how many there are says whether a row shows them all (#1667). Unknown on the
 * canvas, where every image draws. A preview that draws hidden images too (Site Check's) may draw a
 * hidden one first with one column's file: it isn't published.
 */
function shownImages(
  values: Readonly<Record<string, unknown>>,
  context: RenderContext,
): readonly unknown[] | undefined {
  const images = imagePropsOf(values);
  if (images === undefined || context.emptyImage !== undefined) return undefined;
  return images
    .filter(
      (props) => props.hidden !== true && placedPicture(placedImage(props.image), context) !== null,
    )
    .map((props) => props.id);
}

/** How a Gallery shows its images, by layout, images across and shape (#1531, #2025, #1667). */
function galleryShows(
  layout: GalleryLayout,
  across: Across,
  shape: CutShape,
  shown: readonly unknown[] | undefined,
): GalleryShows {
  const featured = layout === "featured";
  const first = shown?.find((id): id is string => typeof id === "string");
  return {
    counts: (featured ? FEATURED_COUNTS : COUNTS)[across],
    shape: layout === "masonry" ? undefined : shape,
    first: featured ? first : undefined,
    row: layout === "row" ? { images: shown?.length } : undefined,
  };
}

const GalleryContext = createContext<GalleryShows | undefined>(undefined);

/** Passes how the images show to the images inside. */
function GalleryShowsImages({
  shows,
  children,
}: {
  readonly shows: GalleryShows;
  readonly children: ReactNode;
}) {
  return <GalleryContext value={shows}>{children}</GalleryContext>;
}

/**
 * Whether any of a Gallery's images opens larger, so it needs its lightbox: one with an image and
 * no link of its own (#1531). On the canvas its images aren't a list it can read: then it does.
 */
function opensAnyLarger(values: Readonly<Record<string, unknown>>): boolean {
  const images = imagePropsOf(values);
  if (images === undefined) return true;
  return images.some(
    (props) => props.image !== undefined && opensLarger({ enlarge: true, link: props.link }),
  );
}

/**
 * A gallery of images (2.7a, G10): a title and its images, in a grid cut to one shape, in columns
 * of their own shapes, with the first one large, or in a row that scrolls sideways (#1667), two to
 * six across (#1531). A row is the Carousel's strip, moving one image at a time, with a quarter of the
 * next in view; on the canvas, which runs no script, it scrolls by itself. Every image without
 * a link of its own opens larger: `webforge.js`'s "lightbox" behaviour shows it in the page, to go
 * through with the buttons, the arrow keys or a swipe; without JavaScript, its link opens its
 * largest file.
 */
const gallery = defineSection({
  label: t("section.gallery"),
  icon: "images",
  name: "gallery",
  category: t("category.galleries"),
  variants: [
    { label: t("field.galleryLayout.grid"), value: "grid" },
    // Natural shapes keeps each image's own shape (#1531).
    { label: t("field.galleryLayout.masonry"), value: "masonry", hides: ["shape"] },
    { label: t("field.galleryLayout.featured"), value: "featured" },
    { label: t("field.galleryLayout.row"), value: "row" },
  ],
  fields: {
    title: TITLE_FIELD,
    // Off on a site saved before it had one, and on a new section (#1667).
    ...OPTIONAL_TEXT_FIELDS,
    across: {
      kind: "select",
      label: t("field.galleryAcross"),
      help: t("field.galleryAcross.help"),
      options: ACROSS.map((value) => ({ label: value, value })),
    },
    shape: {
      kind: "select",
      label: t("field.imageShape"),
      options: optionsOf("field.imageShape.", CUT_SHAPES),
    },
    gap: {
      kind: "slider",
      label: t("field.galleryGap"),
      steps: optionsOf("field.gap.", GALLERY_GAPS),
    },
    images: { kind: "slot", label: t("field.images"), allow: ["GalleryImage"] },
  },
  defaults: {
    title: t("starter.galleryTitle"),
    showText: false,
    text: `<p>${t("starter.galleryText")}</p>`,
    contentWidth: "wide",
    across: "4",
    shape: "square",
    gap: "small",
    images: [],
  },
  // Its preview shows the grid it makes: six images, each the space an image takes until chosen.
  sample: {
    images: starterItems(
      "GalleryImage",
      "sample-image",
      Array.from({ length: 6 }, () => ({ caption: "" })),
      1,
    ),
  },
  // A Gallery whose every image has a link loads no lightbox, as the Image (#1541).
  behaviours: (values) => [
    ...(opensAnyLarger(values) ? (["lightbox"] as const) : []),
    ...(values.variant === "row" ? (["carousel"] as const) : []),
  ],
  frameAttributes: () => ({ "data-wf-gallery": "" }),
  render: ({ values, slots, context }) => {
    const Images = slots.images;
    // The stored values, with its images as the export has them (generic types can't see slots).
    const stored: Readonly<Record<string, unknown>> = values;
    const { variant: layout, across, shape, gap, showText } = values;
    return (
      <>
        <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-8`}>
          <SectionHeader
            title={values.title}
            text={values.text}
            showText={showText}
            bare={!showText}
          />
          <GalleryShowsImages
            shows={galleryShows(layout, across, shape, shownImages(stored, context))}
          >
            {layout === "row" ? (
              galleryRow({
                // The canvas has an editor for a title, not its text.
                label: plainText(values.title) ?? context.siteText("siteText.gallery"),
                classes: rowClasses(across, shape, gap),
                Images,
                context,
              })
            ) : (
              <Images className={galleryClasses(layout, across, shape, gap)} />
            )}
          </GalleryShowsImages>
        </div>
        {opensAnyLarger(stored) ? <Lightbox siteText={context.siteText} /> : null}
      </>
    );
  },
});

/**
 * A Gallery's images in a row (#1667). On the site they're the strip's own children, as a carousel's
 * slides are. On the canvas they're in the slot's drop zone, so that is the strip there: it scrolls,
 * but settles on no image, which would pull it back while one is dragged.
 */
function galleryRow({
  label,
  classes,
  Images,
  context,
}: {
  readonly label: string;
  readonly classes: string;
  readonly Images: ComponentType<{ readonly className?: string }>;
  readonly context: RenderContext;
}) {
  const onCanvas = context.emptyImage !== undefined;
  return carouselFrame({
    label,
    siteText: context.siteText,
    step: "item",
    strip: onCanvas ? "" : classes,
    children: onCanvas ? (
      <Images className={`flex w-full min-w-0 overflow-x-auto ${classes}`} />
    ) : (
      <Images />
    ),
  });
}

/** How a Gallery's image shows without its Gallery: four across in a grid, as a new one's. */
const ALONE: GalleryShows = { counts: COUNTS["4"], shape: "square" };

/**
 * A Gallery's image's picture, cut to its Gallery's shape and asking for the width it shows there
 * (X2): its share of the section's content width, or of the window at Full (#2811). The first image
 * of the first image large is two columns wide (#2025); two across at Full, that's the window (#2812).
 */
function GalleryPicture({
  imageId,
  ...props
}: Omit<Parameters<typeof Picture>[0], "sizes" | "spansWindow" | "shaped" | "id"> & {
  /** The Gallery's image's node id, not the `<img>`'s. */
  readonly imageId: string;
}) {
  const { counts, shape, first, row } = useContext(GalleryContext) ?? ALONE;
  const sectionPx = useContext(SectionWidthContext);
  const [phone, tablet, wide] = counts;
  // A row with more images than go across shows part of the next one too.
  const inView = (count: number) =>
    row?.images !== undefined && row.images > count ? count + PEEK : count;
  const span = first === imageId ? 2 : 1;
  const sizes = cardPictureSizes({
    across: [
      [1024, inView(wide)],
      [768, inView(tablet)],
      [0, inView(phone)],
    ],
    span,
    sectionPx,
    shape: shape === undefined ? undefined : IMAGE_SHAPE[shape].ratio,
    ratio: pictureRatio(props.image),
  });
  return (
    <Picture
      {...props}
      sizes={sizes}
      spansWindow={sectionPx === undefined && span >= wide}
      shaped={shape !== undefined}
    />
  );
}

/** The link round a Gallery's image: in a row, whose strip would cut a ring round it, with it inside. */
function GalleryImageLink(attributes: ComponentProps<"a">) {
  const { row } = useContext(GalleryContext) ?? ALONE;
  return (
    <a
      {...attributes}
      {...(row === undefined ? {} : { className: pictureLinkClasses("rounded-box", true) })}
    />
  );
}

/**
 * One image of a Gallery, with an optional caption. Without a link of its own it links to the
 * image's largest file, which the export writes for the image's sources anyway: the lightbox opens
 * it large, and without JavaScript the browser shows the file; that link is named for what it
 * opens, the image's alt text, else its caption. With a link (CP-2, #1531, as the Image's, #1541)
 * it goes there, named by its alt text, else its caption, and isn't one of the lightbox's images.
 */
const galleryImage = defineComponent({
  label: t("element.galleryImage"),
  icon: "file-image",
  place: "child",
  fields: {
    image: pictureField(t("field.image")),
    caption: { kind: "text", label: t("field.caption"), inline: true },
    // The Image's link, said for a picture that would otherwise open larger.
    link: { ...PICTURE_LINK_FIELD, help: t("field.galleryImageLink.help") },
  },
  defaults: { caption: "" },
  render: ({ id, values, context }) => {
    const placed = values.image;
    const image = placedPicture(placed, context);
    const alt = placed?.alt ?? image?.alt ?? "";
    // On the canvas an inline caption is the editor, not text: then the alt text or the fallback.
    const caption = typeof values.caption === "string" ? values.caption.trim() : "";
    const name =
      alt.trim() !== ""
        ? alt
        : caption !== ""
          ? caption
          : context.siteText("siteText.galleryImage");
    // In a row it's in a slide, which the script names "2 of 5" (#1667): on the figure, that would
    // be read in place of its caption, as the Carousel's would (#1156).
    const { row } = useContext(GalleryContext) ?? ALONE;
    // Until an image is chosen: a space to see and select on the canvas, and nothing in the export.
    if (image === null && context.emptyImage === undefined) return null;
    const linked = pictureLinkAttributes(values.link, context, "rounded-box");
    const picture =
      image === null ? null : (
        <GalleryPicture imageId={id} image={image} alt={alt} className="w-full rounded-box" />
      );
    const figure = (
      <figure className="site-gallery-image space-y-2">
        {image === null ? (
          <div className="aspect-square w-full rounded-box bg-base-200" />
        ) : linked !== undefined ? (
          // Named by its alt text, as the Image's link, else its caption; with neither it's a link
          // with no name, which Site Check finds.
          <GalleryImageLink
            {...linked}
            {...(alt.trim() === "" && caption !== "" ? { "aria-label": caption } : {})}
          >
            {picture}
          </GalleryImageLink>
        ) : (
          <GalleryImageLink
            href={image.src}
            className={pictureLinkClasses("rounded-box")}
            aria-label={context.siteText("siteText.openLarger", { name })}
            data-wf-lightbox-item=""
          >
            {picture}
          </GalleryImageLink>
        )}
        {/* Hidden when empty, without the gap under the image; on the canvas it holds its editor. */}
        <figcaption className="text-sm empty:hidden">{values.caption}</figcaption>
      </figure>
    );
    return row === undefined ? figure : <div className="site-gallery-slide">{figure}</div>;
  },
});

/** The Gallery and its images. */
export const galleryComponents: Readonly<Record<string, ComponentDef>> = {
  Gallery: gallery,
  GalleryImage: galleryImage,
};
