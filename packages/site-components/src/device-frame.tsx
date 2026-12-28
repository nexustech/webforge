import { optionsOf, t } from "@webforge/i18n/components";
import { widen } from "./catalogue/column-layouts.js";
import { Picture, type PictureProps, pictureRatio } from "./picture.js";
import type { FieldDef, ResolvedImage } from "./schema.js";

// A frame round a screenshot (#1636): a browser window or a phone, drawn in our own CSS from the
// theme's colours, never any real browser's or phone's look. The Image, the Hero and the Features
// section's rows draw it.

const FRAMES = ["none", "browser", "phone"] as const;
type Frame = (typeof FRAMES)[number];
/** A frame that is drawn. */
export type DrawnFrame = Exclude<Frame, "none">;

/** The *Frame* setting (#1636): none, unless the person chooses one. */
export const FRAME_FIELD = {
  kind: "select",
  label: t("field.frame"),
  help: t("field.frame.help"),
  group: "style",
  options: optionsOf("field.frame.", FRAMES),
} as const satisfies FieldDef;

/** The frame `value` draws, or none: for None, one never set, or one that isn't a frame. */
export const drawnFrame = (value: unknown): DrawnFrame | undefined =>
  value === "browser" || value === "phone" ? value : undefined;

/** A shape, its width to its height. */
type Shape = readonly [across: number, down: number];
/** A phone's screen, as recent phones' are. */
const PHONE_SHAPE: Shape = [9, 19.5];
const PHONE_RATIO = PHONE_SHAPE[0] / PHONE_SHAPE[1];
/** How wide the phone's screen is at most, in pixels: `max-w-70` less its edge on each side. */
const PHONE_SCREEN_PX = 260;

/** The widest a phone is: whatever holds one is no wider, so its caption sits under it. */
export const PHONE_WIDTH_CLASS = "max-w-70";
/** The corners of each frame, for what goes round it, as a link's focus ring does. */
export const FRAME_CORNERS: Readonly<Record<DrawnFrame, string>> = {
  browser: "rounded-box",
  phone: "rounded-[2.5rem]",
};

/**
 * `image` cut to a shape: at its focal point, or from its top without one, where a screenshot
 * says what it is. The shape is on the picture itself, as a crop's is, so its classes are the same
 * whatever the image, and the canvas has them before one is chosen. A crop, whose file the canvas
 * has uncut, is cut there from the crop alone, as the site's file is.
 */
const cutTo = (image: ResolvedImage, [across, down]: Shape): ResolvedImage => ({
  ...image,
  aspectRatio: `${across} / ${down}`,
  objectPosition: (image.cropped ?? image).objectPosition ?? "50% 0%",
  ...(image.cropped === undefined ? {} : { objectViewBox: image.cropped.objectViewBox }),
});

/**
 * A picture in a frame (#1636), as {@link Picture} takes it, `className` for the frame round it:
 * - a browser window as wide as its place, the image at its own shape, or cut square when it's
 *   taller than it is wide, so a long page's screenshot isn't several windows high;
 * - a phone at most {@link PHONE_WIDTH_CLASS} wide, the image cut to a phone's screen.
 *
 * Its edges are borders and an outline, which print, and it's never split between two printed
 * pages, its bar on one and its image on the next. Its bar is hidden from screen readers, who
 * hear the image's alt text alone.
 */
export function FramedPicture({
  frame,
  image,
  sizes,
  className = "",
  ...picture
}: Omit<PictureProps, "className" | "pictureClassName" | "shaped"> & {
  readonly frame: DrawnFrame;
  readonly className?: string;
}) {
  const ratio = pictureRatio(image);
  const corners = `${FRAME_CORNERS[frame]}${className === "" ? "" : ` ${className}`}`;
  if (frame === "phone") {
    return (
      <div
        className={`w-full ${PHONE_WIDTH_CLASS} break-inside-avoid overflow-hidden border-10 border-neutral bg-neutral outline outline-neutral-content/30 ${corners}`}
      >
        <Picture
          {...picture}
          image={cutTo(image, PHONE_SHAPE)}
          // Cut to a tall screen, an image shows wider than it, to cover its height.
          sizes={`${widen(PHONE_SCREEN_PX, Math.max(1, ratio / PHONE_RATIO))}px`}
          spansWindow={false}
          className="h-auto w-full"
        />
      </div>
    );
  }
  return (
    <div
      className={`w-full break-inside-avoid overflow-hidden border border-base-content/25 bg-base-300 text-base-content ${corners}`}
    >
      <div
        aria-hidden="true"
        className="flex gap-1.5 border-b border-base-content/25 px-4 py-2.5 *:size-2.5 *:rounded-full *:bg-base-content/40"
      >
        <span />
        <span />
        <span />
      </div>
      <Picture
        {...picture}
        image={ratio < 1 ? cutTo(image, [1, 1]) : image}
        sizes={sizes}
        className="h-auto w-full"
      />
    </div>
  );
}
