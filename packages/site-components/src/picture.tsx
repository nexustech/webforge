import { altTextFor, type ImageValue, imageValueSchema } from "@webforge/model";
import type { CSSProperties } from "react";
import type { FieldDef, RenderContext, ResolvedImage } from "./schema.js";

/**
 * The inline style that keeps the focal point in view and, on the canvas, shows the crop. Cut to a
 * shape of its own (`shaped`), the image leaves the crop's shape to its classes, as
 * `--picture-ratio`, for the devices it keeps it on.
 */
function pictureStyle(image: ResolvedImage, shaped: boolean): CSSProperties | undefined {
  const crop: Readonly<Record<string, string>> =
    image.aspectRatio === undefined
      ? {}
      : shaped
        ? { "--picture-ratio": image.aspectRatio }
        : { aspectRatio: image.aspectRatio, objectFit: "cover" };
  const style: CSSProperties = {
    ...(image.objectPosition === undefined ? {} : { objectPosition: image.objectPosition }),
    ...(image.objectViewBox === undefined ? {} : { objectViewBox: image.objectViewBox }),
    ...crop,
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

/**
 * The shape `image` shows at, its width ÷ its height: its crop's on the canvas, else its own (the
 * export's files are cut to the crop already).
 */
export function pictureRatio(image: ResolvedImage): number {
  const [across, down] = (image.aspectRatio ?? "").split("/").map((part) => Number(part.trim()));
  if (across !== undefined && down !== undefined && across > 0 && down > 0) return across / down;
  return image.height > 0 ? image.width / image.height : 1;
}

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
  /**
   * Its classes cut it to a shape of their own (3.19), the crop's being `--picture-ratio`, where
   * there is one, for the devices that keep it.
   */
  readonly shaped?: boolean;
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
  shaped = false,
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
        style={pictureStyle(image, shaped)}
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
