import { optionsOf, t } from "@webforge/i18n/components";
import { isRecord } from "@webforge/model";
import { createContext, type ReactNode, useContext } from "react";
import { cardPictureSizes } from "../card-rows.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { contentWidthClass, defineSection, SectionWidthContext, TITLE_FIELD } from "../frame.js";
import { Lightbox } from "../lightbox.js";
import { Picture, pictureField, pictureRatio, placedImage, placedPicture } from "../picture.js";
import {
  opensLarger,
  PICTURE_LINK_FIELD,
  pictureLinkAttributes,
  pictureLinkClasses,
} from "../picture-link.js";
import type { RenderContext } from "../schema.js";
import { starterItems } from "../section-items.js";
import { SectionTitle } from "../typography.js";
import type { GAPS } from "./basic.js";
import { CUT_SHAPES, type CutShape, IMAGE_SHAPE } from "./image-shapes.js";

const GALLERY_LAYOUTS = ["grid", "masonry", "featured"] as const;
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
 * a tablet (product owner, 27 Nov 2026). Grid and Natural shapes; the first image large has its
 * own, {@link FEATURED_COUNTS}.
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

/** Each space's classes: between grid cells, and below each image in columns. */
const GAP_CLASSES: Readonly<Record<GalleryGap, { readonly grid: string; readonly below: string }>> =
  {
    none: { grid: "gap-0", below: "[&>*]:mb-0" },
    small: { grid: "gap-4", below: "[&>*]:mb-4" },
    medium: { grid: "gap-8", below: "[&>*]:mb-8" },
  };

/** Each cut shape's classes for a Gallery's images (`IMAGE_SHAPE`'s, on the images inside). */
const SHAPE_CLASSES: Readonly<Record<CutShape, string>> = {
  square: "[&_img]:aspect-square",
  landscape: "[&_img]:aspect-4/3",
  wide: "[&_img]:aspect-video",
  portrait: "[&_img]:aspect-3/4",
};

/**
 * The classes of the element that holds the images (the slot's, see `SlotComponent`), by layout,
 * images across, shape and space (#1531): cut to one shape in a grid; their own shapes in columns,
 * which read down each column, so the tab and reading order runs down too; or the first image
 * large in a grid. At the defaults (four across, squares, small), exactly the classes a Gallery had
 * before these settings, so one made then draws as it did.
 */
function galleryClasses(
  layout: GalleryLayout,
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
  const parts = [
    "grid",
    phone,
    space.grid,
    wider,
    SHAPE_CLASSES[shape],
    "[&_img]:h-full [&_img]:object-cover",
  ];
  if (layout === "featured") {
    parts.push("[&>*:first-child]:col-span-2 [&>*:first-child]:row-span-2");
  }
  return parts.filter((part) => part !== "").join(" ");
}

/**
 * What a Gallery tells its images (#1531): how many go across, and the shape its classes cut them to
 * (none in Natural shapes), so each asks for the width it shows (#2811) and a crop's own shape on the
 * canvas doesn't win over it (`Picture`'s `shaped`). With the first image large, which image that is
 * (#2025).
 */
type GalleryShows = {
  readonly counts: Counts;
  readonly shape: CutShape | undefined;
  readonly first?: string | undefined;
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
 * The id of the Gallery's image the export writes first, so the one `[&>*:first-child]` makes
 * large (#2025): the first not hidden in Layers whose image is chosen and found, since one without
 * writes nothing. On the canvas every image draws. A preview that draws hidden images too (Site
 * Check's) may draw a hidden one first with one column's file: it isn't published.
 */
function firstShown(values: Readonly<Record<string, unknown>>, context: RenderContext) {
  const images = imagePropsOf(values);
  if (images === undefined || context.emptyImage !== undefined) return undefined;
  for (const props of images) {
    if (props.hidden === true) continue;
    const picture = placedPicture(placedImage(props.image), context);
    if (picture !== null && typeof props.id === "string") return props.id;
  }
  return undefined;
}

/** How a Gallery shows its images, by layout, images across and shape (#1531, #2025). */
function galleryShows(
  layout: GalleryLayout,
  across: Across,
  shape: CutShape,
  first: string | undefined,
): GalleryShows {
  const featured = layout === "featured";
  return {
    counts: (featured ? FEATURED_COUNTS : COUNTS)[across],
    shape: layout === "masonry" ? undefined : shape,
    first: featured ? first : undefined,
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
 * of their own shapes, or with the first one large, two to six across (#1531). Every image without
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
  ],
  fields: {
    title: TITLE_FIELD,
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
  behaviours: (values) => (opensAnyLarger(values) ? ["lightbox"] : []),
  frameAttributes: () => ({ "data-wf-gallery": "" }),
  render: ({ values, slots, context }) => {
    const Images = slots.images;
    // The stored values, with its images as the export has them (generic types can't see slots).
    const stored: Readonly<Record<string, unknown>> = values;
    return (
      <>
        <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-8`}>
          <SectionTitle>{values.title}</SectionTitle>
          <GalleryShowsImages
            shows={galleryShows(
              values.variant,
              values.across,
              values.shape,
              firstShown(stored, context),
            )}
          >
            <Images
              className={galleryClasses(values.variant, values.across, values.shape, values.gap)}
            />
          </GalleryShowsImages>
        </div>
        {opensAnyLarger(stored) ? <Lightbox siteText={context.siteText} /> : null}
      </>
    );
  },
});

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
  const { counts, shape, first } = useContext(GalleryContext) ?? ALONE;
  const sectionPx = useContext(SectionWidthContext);
  const [phone, tablet, wide] = counts;
  const span = first === imageId ? 2 : 1;
  const sizes = cardPictureSizes({
    across: [
      [1024, wide],
      [768, tablet],
      [0, phone],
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
    // Until an image is chosen: a space to see and select on the canvas, and nothing in the export.
    if (image === null && context.emptyImage === undefined) return null;
    const linked = pictureLinkAttributes(values.link, context, "rounded-box");
    const picture =
      image === null ? null : (
        <GalleryPicture imageId={id} image={image} alt={alt} className="w-full rounded-box" />
      );
    return (
      <figure className="site-gallery-image space-y-2">
        {image === null ? (
          <div className="aspect-square w-full rounded-box bg-base-200" />
        ) : linked !== undefined ? (
          // Named by its alt text, as the Image's link, else its caption; with neither it's a link
          // with no name, which Site Check finds.
          <a
            {...linked}
            {...(alt.trim() === "" && caption !== "" ? { "aria-label": caption } : {})}
          >
            {picture}
          </a>
        ) : (
          <a
            href={image.src}
            className={pictureLinkClasses("rounded-box")}
            aria-label={context.siteText("siteText.openLarger", { name })}
            data-wf-lightbox-item=""
          >
            {picture}
          </a>
        )}
        {/* Hidden when empty, without the gap under the image; on the canvas it holds its editor. */}
        <figcaption className="text-sm empty:hidden">{values.caption}</figcaption>
      </figure>
    );
  },
});

/** The Gallery and its images. */
export const galleryComponents: Readonly<Record<string, ComponentDef>> = {
  Gallery: gallery,
  GalleryImage: galleryImage,
};
