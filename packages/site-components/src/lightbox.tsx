import type { SiteText } from "@webforge/i18n/site-text";
import type { CSSProperties, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useBox } from "./box-text.js";
import { StrokeIcon } from "./stroke-icon.js";
import { BUTTON_CLASSES } from "./typography.js";

/**
 * The lightbox (2.7a, G10): a native `<dialog>`, which `webforge.js`'s "lightbox" behaviour opens
 * with the image clicked, large, with its caption. Opened as a modal, it keeps the focus in it and the page
 * behind it out of reach and still; Esc, its button or a click beside it closes it. The image is a
 * `<picture>` the script gives the image's own sources, as wide as the screen (`sizes="100vw"`), so
 * a phone doesn't load the largest file; it's empty until then (#1924). A swipe moves through the
 * images, while scrolling up and down and zooming with two fingers stay the browser's
 * (`touch-pan-y`).
 *
 * `single`, the one a page shares for its Images that open larger (3.20, #646): one picture,
 * without the previous and next buttons or the count. A Gallery has a lightbox of its own.
 */
export function Lightbox({
  single = false,
  siteText,
}: {
  readonly single?: boolean;
  /** The site's labels, in its language. */
  readonly siteText: SiteText;
}) {
  // A Gallery's is in its section, whose text colour daisyUI's `modal` takes.
  const box = useBox();
  return (
    <dialog
      className="modal"
      aria-label={siteText("siteText.lightbox")}
      data-wf-lightbox=""
      {...(single
        ? { "data-wf-lightbox-single": "" }
        : // Its placeholders left in, for the script to fill.
          { "data-image-of": siteText("siteText.imageOf", { n: "{n}", total: "{total}" }) })}
    >
      <div className={box("modal-box flex max-w-5xl flex-col items-center gap-3 p-4")}>
        <form method="dialog" className="self-end">
          <button
            type="submit"
            className={BUTTON_CLASSES.icon}
            aria-label={siteText("siteText.close")}
          >
            <StrokeIcon path="M18 6 6 18M6 6l12 12" />
          </button>
        </form>
        <figure className="flex w-full flex-col items-center gap-2">
          {/* Empty until a picture is opened: the script adds its image then (#1924), as an
              `<img>` needs a `src`. Its look is set here, where the export finds its classes. */}
          <picture
            className="[&_img]:max-h-[70vh] [&_img]:w-auto [&_img]:max-w-full [&_img]:touch-pan-y [&_img]:rounded-box [&_img]:object-contain"
            data-wf-lightbox-picture=""
          />
          <figcaption className="text-center empty:hidden" data-wf-lightbox-caption="" />
        </figure>
        {single ? null : (
          <div className="flex items-center gap-3">
            <button
              type="button"
              className={BUTTON_CLASSES.icon}
              aria-label={siteText("siteText.previousImage")}
              data-wf-lightbox-previous=""
            >
              <StrokeIcon path="m15 18-6-6 6-6" turns />
            </button>
            <p className="text-sm" aria-live="polite" data-wf-lightbox-status="" />
            <button
              type="button"
              className={BUTTON_CLASSES.icon}
              aria-label={siteText("siteText.nextImage")}
              data-wf-lightbox-next=""
            >
              <StrokeIcon path="m9 18 6-6-6-6" turns />
            </button>
          </div>
        )}
      </div>
      {/* A click beside the image closes it, as daisyUI's modals do; not a tab stop of its own. */}
      <form method="dialog" className="modal-backdrop">
        <button type="submit" tabIndex={-1}>
          {siteText("siteText.close")}
        </button>
      </form>
    </dialog>
  );
}

/**
 * The attribute an Image that opens larger has on its figure (3.20), and the link of a component's
 * own picture that does (#2164): a page with one gets the {@link singleLightboxHtml} they share.
 */
export const ENLARGE_ATTRIBUTE = "data-wf-enlarge";

/**
 * The link round a picture that opens larger: to its file, so it works without the script, and
 * named for what it does, as the picture's `name` (its alt text, or its caption) says only what it shows.
 */
export function EnlargeLink({
  href,
  name,
  siteText,
  className,
  ratio,
  alone = false,
  children,
}: {
  readonly href: string;
  readonly name: string;
  readonly siteText: SiteText;
  readonly className?: string;
  /** The picture's shape, for a ring inside its edge to keep (`RING_INSIDE_CLASS`). */
  readonly ratio?: { readonly width: number; readonly height: number };
  /** Whether nothing round it says that it opens alone, in the page's one lightbox. */
  readonly alone?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <a
      href={href}
      className={className}
      {...(ratio === undefined
        ? {}
        : { style: { "--wf-ratio": `${ratio.width}/${ratio.height}` } as CSSProperties })}
      aria-label={
        name === ""
          ? siteText("siteText.openLargerPicture")
          : siteText("siteText.openLargerPictureOf", { name })
      }
      data-wf-lightbox-item=""
      {...(alone ? { [ENLARGE_ATTRIBUTE]: "" } : {})}
    >
      {children}
    </a>
  );
}

/**
 * The single-picture lightbox the export adds once to a page whose Images open larger (#646),
 * rather than one in each Image: the `lightbox` behaviour shows each Image's picture in it.
 */
export const singleLightboxHtml = (siteText: SiteText): string =>
  renderToStaticMarkup(<Lightbox single siteText={siteText} />);
