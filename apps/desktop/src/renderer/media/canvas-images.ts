import type { CanvasEngine } from "@webforge/engine";
import { t } from "@webforge/i18n";
import {
  croppedArea,
  focalPosition,
  type ImageMeta,
  isImageMeta,
  mediaItem,
  type SiteDoc,
} from "@webforge/model";
import type { ResolvedImage } from "@webforge/site-components";
import { mediaImageUrl } from "../../shared/ipc/media.js";

type Unsubscribe = () => void;

/**
 * Where a Media image shows on the canvas: its original through the `webforge-media:` scheme, at
 * its size, with its alt text and focal point. A cropped one is its crop alone (`object-view-box`),
 * with the crop's size and the focal point inside it, as the export's file is, so each component
 * cuts it as on the site (#3230).
 */
export function canvasImage(
  item: ImageMeta,
  url: (item: ImageMeta, size: "original") => string = mediaImageUrl,
): ResolvedImage {
  const src = url(item, "original");
  const base = {
    sources: [],
    src,
    fallback: { type: item.mimeType, srcset: `${src} ${item.width}w` },
    width: item.width,
    height: item.height,
    alt: item.alt,
  };
  const objectPosition = focalPosition(item);
  const focal = objectPosition === undefined ? {} : { objectPosition };
  if (item.crop === undefined) return { ...base, ...focal };
  // As the export cuts it.
  const { x, y, width, height } = croppedArea(item, item.crop);
  const edges = [
    y / item.height,
    1 - (x + width) / item.width,
    1 - (y + height) / item.height,
    x / item.width,
  ].map((edge) => `${edge * 100}%`);
  return {
    ...base,
    ...focal,
    // The crop's width, not the file's: the browser works out the picture's own size from it.
    fallback: { type: item.mimeType, srcset: `${src} ${width}w` },
    width,
    height,
    objectViewBox: `inset(${edges.join(" ")})`,
  };
}

/** A grey box with a crossed-out picture: no text, so it reads the same in every language. */
const REMOVED_IMAGE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">',
  '<rect width="400" height="300" fill="#e5e7eb"/>',
  '<g fill="none" stroke="#9ca3af" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">',
  '<rect x="140" y="105" width="120" height="90" rx="8"/>',
  '<path d="M150 185l35-35 25 25 15-15 25 25"/><path d="M130 95l140 110"/>',
  "</g></svg>",
].join("");
const REMOVED_IMAGE_URL = `data:image/svg+xml,${encodeURIComponent(REMOVED_IMAGE_SVG)}`;

/**
 * What the canvas shows where an image deleted from Media is still placed (1.16): a placeholder,
 * so the place is visible and can be given another image. The export leaves such places out.
 */
function removedImage(): ResolvedImage {
  return {
    sources: [],
    src: REMOVED_IMAGE_URL,
    fallback: { type: "image/png", srcset: "" },
    width: 400,
    height: 300,
    alt: t("site.media.removedImage"),
  };
}

/** What an Image element without its image shows on the canvas (2.9): where to choose one. */
const emptyImageHint = () => t("site.media.emptyImage");

/**
 * The canvas's image resolver for `media`: each picture's original, and the placeholder of one that
 * has gone. The previews of the site's own items draw with it too (#2837).
 */
export function canvasImageResolver(media: SiteDoc["media"]) {
  return (mediaId: string) => {
    const item = mediaItem(media, mediaId);
    if (item === undefined) return removedImage();
    return isImageMeta(item) ? canvasImage(item) : null;
  };
}

/** How long Media must stay unchanged before the canvas is drawn again, e.g. while alt text is typed. */
const REDRAW_DELAY_MS = 150;

/**
 * Shows the site's Media images on the canvas (1.16) and draws the page again once Media has
 * changed and then settled for {@link REDRAW_DELAY_MS}: an image added, replaced, cropped or
 * described anew. Drawing the page again is one setData for the whole page, so typing doesn't
 * redraw it for every key.
 */
export function connectCanvasImages(
  engine: Pick<CanvasEngine, "setImages">,
  session: {
    readonly history: {
      readonly document: {
        getState(): SiteDoc;
        subscribe(listener: (site: SiteDoc) => void): Unsubscribe;
      };
    };
  },
  delayMs = REDRAW_DELAY_MS,
): Unsubscribe {
  let shown = session.history.document.getState().media;
  let timer: ReturnType<typeof setTimeout> | undefined;
  engine.setImages(canvasImageResolver(shown), emptyImageHint);
  const unsubscribe = session.history.document.subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const media = session.history.document.getState().media;
      if (media !== shown) {
        shown = media;
        engine.setImages(canvasImageResolver(shown), emptyImageHint);
      }
    }, delayMs);
  });
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}
