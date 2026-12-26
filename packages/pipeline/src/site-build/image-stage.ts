// The site build's images stage (#2637).
import type { MediaItem, SiteSnapshot } from "@webforge/model";
import type { ResolvedImage } from "@webforge/site-components";
import { sha256 } from "@webforge/storage/hash";
import type { SiteIcon } from "../html.js";
import {
  type ImageOriginal,
  ImageTooTallError,
  PrintColoursError,
  processImage,
  UndecodableImageError,
  windowWideFiles,
  windowWideUrl,
} from "../images.js";
import type { PipelineResources } from "../resources.js";
import { iconFiles, shareImageFile } from "../site-images.js";
import { bytesOf, stopIfCancelled } from "./shared.js";
import { BuildError, type BuildEvent, type BuildState, type DrawnPage } from "./types.js";

/**
 * What `make` makes from Media image `item`, naming the image when it stops the build, for the
 * person to put right: an original that can't be decoded (S12) as `unreadable-image`, one too tall to
 * export (#2851) as `image-too-tall`, and one in print colours (#2880) as `print-colours`.
 */
async function decodingOf<T>(item: MediaItem, make: () => Promise<T>): Promise<T> {
  try {
    return await make();
  } catch (error) {
    if (error instanceof UndecodableImageError) {
      throw new BuildError("unreadable-image", error.message, { image: item.id, cause: error });
    }
    if (error instanceof ImageTooTallError) {
      throw new BuildError("image-too-tall", error.message, { image: item.id, cause: error });
    }
    if (error instanceof PrintColoursError) {
      throw new BuildError("print-colours", error.message, { image: item.id, cause: error });
    }
    throw error;
  }
}

/** `item`'s original as the encoder takes it. Its hash keys the cache: found there, it isn't read. */
const originalOf = (item: MediaItem, resources: PipelineResources): ImageOriginal => ({
  hash: item.hash ?? sha256(item.data ?? new Uint8Array()),
  read: () => bytesOf(item, resources),
});

/** Makes an image's files and how pages place it; none if its original can't be read. */
type MakeImage = (
  item: MediaItem,
  original: ImageOriginal,
) => Promise<Awaited<ReturnType<typeof processImage>>>;

/** The images a site's pages show, as the image stage made them. */
type ImagesMade = {
  readonly images: Map<string, ResolvedImage>;
  /** The images gone from Media that a page still shows. */
  readonly missing: Set<string>;
  readonly icons: readonly SiteIcon[];
  /** Each page's share picture's path, by the page's path. */
  readonly shareImages: Map<string, string>;
};

/**
 * The images stage (1.16, 3.4): each image a page shows, then the favicon set from Site Settings'
 * icon and each page's share picture, a progress event before each. Images first, as pages need
 * their sizes and file names. An image deleted from Media while a page still places it is left out
 * there, with a warning, rather than failing the export.
 */
export async function* imageStage(
  state: BuildState,
  site: SiteSnapshot,
  mediaIds: ReadonlySet<string>,
  resources: PipelineResources,
  /** Makes each image's files: an export's sizes and WebP, or a picture's one file (#2129). */
  makeImage: MakeImage = (item, original) =>
    processImage(item, original, resources.codecs, { cache: resources.imageCache }),
): AsyncGenerator<BuildEvent, ImagesMade> {
  const { files, warnings, signal } = state;
  const images = new Map<string, ResolvedImage>();
  const missing = new Set<string>();
  const imageIds = [...mediaIds].sort();
  // The stage counts the favicon set and each share picture too (3.4), made after the images.
  const shareIds = [
    ...new Set(
      site.pages.flatMap((page) => (page.shareImage === undefined ? [] : [page.shareImage])),
    ),
  ];
  const imagesTotal = imageIds.length + (site.icon === undefined ? 0 : 1) + shareIds.length;
  let imagesDone = 0;
  /**
   * One step of the stage: stops if cancelled, tells its progress, then makes `item`'s files with
   * `make` as it decodes; nothing for an item gone from Media.
   */
  async function* step<T>(
    item: MediaItem | undefined,
    make: (item: MediaItem) => Promise<T>,
  ): AsyncGenerator<BuildEvent, T | undefined> {
    stopIfCancelled(signal);
    yield { stage: "images", done: imagesDone++, total: imagesTotal };
    return item === undefined ? undefined : await decodingOf(item, () => make(item));
  }
  const mediaById = new Map(site.media.map((item) => [item.id, item]));
  for (const id of imageIds) {
    const processed = yield* step(
      site.media.find((media) => media.id === id),
      (item) => makeImage(item, originalOf(item, resources)),
    );
    if (processed === undefined) {
      missing.add(id);
      continue;
    }
    for (const file of processed.files) {
      files.set(`assets/img/${file.path}`, file.data);
    }
    images.set(id, processed.image);
  }
  // A logo gone from Media: one warning for the site, as the icon's, not one for every page's Header
  // (`pageRender` leaves it out of each page's).
  if (site.logo !== undefined && missing.has(site.logo)) {
    warnings.push({ code: "missing-logo", page: "", detail: site.logo });
  }
  // The logo for dark backgrounds gone (HH-2): one for the site too, the Header showing the logo.
  if (site.logoOnDark !== undefined && missing.has(site.logoOnDark)) {
    warnings.push({ code: "missing-logo-on-dark", page: "", detail: site.logoOnDark });
  }

  // The favicon set from Site Settings' icon, and each page's share picture (3.4).
  let icons: readonly SiteIcon[] = [];
  if (site.icon !== undefined) {
    const made = yield* step(mediaById.get(site.icon), (icon) =>
      iconFiles(icon, originalOf(icon, resources), resources.codecs, resources.imageCache),
    );
    for (const file of made?.files ?? []) files.set(file.path, file.data);
    icons = made?.icons ?? [];
    // Deleted from Media since, or too small for the smallest icon: the site has no favicon.
    if (made === undefined) {
      warnings.push({ code: "missing-icon", page: "", detail: site.icon });
    } else if (made.files.length === 0) {
      warnings.push({ code: "small-icon", page: "", detail: site.icon });
    }
  }
  const shareFiles = new Map<string, string | undefined>();
  for (const id of shareIds) {
    const made = yield* step(mediaById.get(id), (item) =>
      shareImageFile(item, originalOf(item, resources), resources.codecs, resources.imageCache),
    );
    if (made !== undefined) files.set(made.path, made.data);
    shareFiles.set(id, made?.path);
  }
  const shareImages = new Map<string, string>();
  for (const page of site.pages) {
    if (page.shareImage === undefined) continue;
    const path = shareFiles.get(page.shareImage);
    if (path === undefined) {
      // Deleted from Media since: the page is shared without a picture.
      warnings.push({ code: "missing-image", page: page.path, detail: page.shareImage });
    } else {
      shareImages.set(page.path, path);
    }
  }
  return { images, missing, icons, shareImages };
}

/** Each file of `assets/img/` a page names, in a `src`, a `srcset` or a link. */
const IMAGE_URL = /assets\/img\/[^\s"',]+/g;

/**
 * The images' last step, once the pages are drawn (#2812): the wider file of each picture a page
 * shows across the window (`Picture`'s `spansWindow`), a progress event before each. The pages' HTML
 * says which, so no page names a file the site lacks and no file is made that none names.
 *
 * Before the site's other files (`extrasStage`), which leave the place of every file made already.
 * An image whose original has gone since its other widths were kept fails the build: a page names
 * its file by now.
 */
export async function* windowWideStage(
  state: BuildState,
  site: SiteSnapshot,
  rendered: readonly DrawnPage[],
  images: ReadonlyMap<string, ResolvedImage>,
  resources: PipelineResources,
): AsyncGenerator<BuildEvent, void> {
  const { files, signal } = state;
  const wide = site.media.flatMap((item) => {
    const image = images.get(item.id);
    const url = image === undefined ? undefined : windowWideUrl(image);
    return url === undefined ? [] : [{ item, url }];
  });
  if (wide.length === 0) return;
  const named = new Set(
    rendered.flatMap(({ header, main, footer }) =>
      [header, main, footer].flatMap((html) => html.match(IMAGE_URL) ?? []),
    ),
  );
  const shown = wide.filter(({ url }) => named.has(url));
  for (const [done, { item }] of shown.entries()) {
    stopIfCancelled(signal);
    yield { stage: "images", done, total: shown.length };
    const made = await decodingOf(item, () =>
      windowWideFiles(item, originalOf(item, resources), resources.codecs, resources.imageCache),
    );
    if (made === undefined) {
      // Cancelled meanwhile, that's the answer, not a picture the person should mend.
      stopIfCancelled(signal);
      throw new BuildError("unreadable-image", "The image's original can't be read", {
        image: item.id,
      });
    }
    for (const file of made) files.set(`assets/img/${file.path}`, file.data);
  }
}
