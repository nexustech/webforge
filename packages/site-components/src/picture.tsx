import { altTextFor, type ImageValue, imageValueSchema } from "@webforge/model";
import type { CSSProperties } from "react";
import type { FieldDef, RenderContext, ResolvedImage } from "./schema.js";

/** A class that paints the picture's own box, in any state or on any device. */
const PAINTS_BOX =
  /(?:^|[\s:![])(?:bg|background|border|shadow|box-shadow|inset-shadow|drop-shadow|ring|inset-ring|outline)\b/;

/**
 * The mask of a cropped picture that is shown whole in a box of another shape (`object-contain`),
 * as a wide logo is: the crop's shape, where the crop is drawn. Without it the browser fills the
 * space beside the crop with what was cropped away, which the site's file doesn't have (#3230).
 *
 * A mask cuts all the picture's box, and an inline one can't change with the device or follow a
 * class that places the picture. So a picture that paints its box (`bg-white`, a border, a shadow),
 * or has any other `object-` class (`md:object-cover`, `object-left`), has none, and there what was
 * cropped away can show on the canvas. A site's own component can have those. Of the built-in ones
 * only the Carousel's slide does, and as a logo its box keeps the crop's shape, with no space beside.
 */
function wholeMask(image: ResolvedImage, className: string): CSSProperties {
  if (image.objectViewBox === undefined || PAINTS_BOX.test(className)) return {};
  if (className.match(/\S*object-\S+/g)?.join(" ") !== "object-contain") return {};
  const { width, height } = image;
  const shape = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%"/></svg>`;
  return {
    mask: `url("data:image/svg+xml,${encodeURIComponent(shape)}") ${image.objectPosition ?? "50% 50%"} / contain no-repeat content-box`,
  };
}

/** The inline style that keeps the focal point in view, and on the canvas shows the crop alone. */
function pictureStyle(image: ResolvedImage, className: string): CSSProperties | undefined {
  const style: CSSProperties = {
    ...(image.objectPosition === undefined ? {} : { objectPosition: image.objectPosition }),
    ...(image.objectViewBox === undefined ? {} : { objectViewBox: image.objectViewBox }),
    ...(image.aspectRatio === undefined
      ? {}
      : { aspectRatio: image.aspectRatio, objectFit: "cover" }),
    ...wholeMask(image, className),
  };
  return Object.keys(style).length === 0 ? undefined : style;
}

/** An image field's value, checked as every image field's is; `undefined` for none. */
export function placedImage(value: unknown): ImageValue | undefined {
  const parsed = imageValueSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The picture a field's placed image shows, from the site's Media (#1975): none while nothing is
 * placed, or once its picture has gone from Media. Each component then says what to draw instead.
 */
export function placedPicture(
  placed: { readonly mediaId: string } | undefined,
  context: Pick<RenderContext, "image">,
): ResolvedImage | null {
  return placed === undefined ? null : context.image(placed.mediaId);
}

/** The shape `image` shows at, its width ÷ its height: its crop's, where it has one. */
export const pictureRatio = (image: ResolvedImage): number =>
  image.height > 0 ? image.width / image.height : 1;

/** How the canvas's hint for an empty picture looks. */
export const EMPTY_PICTURE_CLASSES =
  "flex aspect-video items-center justify-center rounded-box border-2 border-base-300 border-dashed p-4 text-center text-sm";

/** Props of {@link Picture}. */
export type PictureProps = {
  readonly image: ResolvedImage;
  readonly alt: string;
  /** The `sizes` attribute: how wide the image is shown, e.g. `(min-width: 1024px) 50vw, 100vw`. */
  readonly sizes: string;
  /**
   * It shows as wide as the window on Desktop: it offers the image's widest file too, where it has
   * one (`windowWide`, #2812), so it's sharp on a screen wider than 1920 px. The export makes that
   * file only for a picture drawn so, and a preview makes none.
   */
  readonly spansWindow?: boolean;
  /**
   * The page's first picture, above the fold: loaded at once and first (`fetchpriority="high"`,
   * 3.15, SEO-4), instead of lazily.
   */
  readonly eager?: boolean;
  /**
   * Above the fold on every page, but never its main picture (the Header's logo, HF-1): loaded at
   * once, without going before the picture that is.
   */
  readonly inView?: boolean;
  readonly className?: string;
  /**
   * Classes for the `<picture>` itself, the item of a row it's in: to hide it whole, so a flex gap
   * doesn't keep its place, or `shrink-0`, so a long text beside it can't squash it (#3034). On
   * `className`, the picture's own, neither would.
   */
  readonly pictureClassName?: string;
  /** The image's id, for a link it describes (a Buy button's). */
  readonly id?: string;
};

/**
 * A responsive image: WebP sources with a JPEG/PNG fallback, sized to avoid layout shift (X2). Its
 * focal point keeps the important part in view wherever CSS cuts the image to fit.
 */
export function Picture({
  image,
  alt,
  sizes,
  spansWindow = false,
  eager = false,
  inView = false,
  className,
  pictureClassName,
  id,
}: PictureProps) {
  const { sources, fallback } = spansWindow ? (image.windowWide ?? image) : image;
  return (
    <picture className={pictureClassName}>
      {sources.map((source) => (
        <source key={source.type} type={source.type} srcSet={source.srcset} sizes={sizes} />
      ))}
      <img
        id={id}
        src={image.src}
        srcSet={fallback.srcset}
        sizes={sizes}
        width={image.width}
        height={image.height}
        alt={alt}
        loading={eager || inView ? "eager" : "lazy"}
        {...(eager ? { fetchPriority: "high" } : {})}
        decoding="async"
        className={className}
        style={pictureStyle(image, className ?? "")}
      />
    </picture>
  );
}

/** Props of {@link PlacedPicture}: {@link Picture}'s, with the field's placed image for its picture. */
export type PlacedPictureProps = Omit<PictureProps, "image" | "alt"> & {
  /** The media field's value: the picture placed, and the alt text set for it here, if any. */
  readonly placed: ImageValue | undefined;
  readonly context: Pick<RenderContext, "image">;
};

/**
 * What a media field's picture is drawn with (#1642): Media's picture and its alt text, the one set
 * here else Media's own (G15, an empty one kept, as a decorative picture's is). None while no
 * picture is placed, or once it has gone from Media.
 *
 * A component that lays out the rest by whether there is one takes this, then draws
 * `<Picture {...picture} />`.
 */
export function pictureToDraw(
  placed: ImageValue | undefined,
  context: Pick<RenderContext, "image">,
): { readonly image: ResolvedImage; readonly alt: string } | null {
  const image = placedPicture(placed, context);
  return placed === undefined || image === null ? null : { image, alt: altTextFor(placed, image) };
}

/**
 * A media field's picture drawn as it is (#1642), at the `sizes` and classes its layout gives it,
 * with {@link pictureToDraw}'s alt text; nothing without one, on the canvas as in the export. A
 * component that shows something else then, or names the picture from more than its alt text,
 * draws it with {@link placedPicture} and {@link Picture} itself.
 */
export function PlacedPicture({ placed, context, ...props }: PlacedPictureProps) {
  const picture = pictureToDraw(placed, context);
  return picture === null ? null : <Picture {...props} {...picture} />;
}

/**
 * A media field for a picture, under the component's own `label` (#1642): one definition, drawn
 * with {@link PlacedPicture}, or with {@link placedPicture} and {@link Picture} where a component
 * draws more round it.
 */
export const pictureField = (label: string) =>
  ({ kind: "media", label }) as const satisfies FieldDef;
