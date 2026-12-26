import {
  PICTURE_PATHS,
  type PictureFailure,
  type PictureJob,
} from "../shared/picture-view-protocol.js";

// The hidden window's page that makes added pictures usable (#2861): it asks main for a picture,
// has Chromium decode, resize and save it, and posts the bytes back, one after another. Chromium
// does it in the page's sandbox: jSquash, which the export uses, ran out of memory at 108
// megapixels and took over a minute at 50.

/**
 * How a JPEG is saved: the least that keeps a reduced photo as good as the export needs it. Over
 * this it's three times the size, and Media's own limit is 50 MB.
 */
const JPEG_QUALITY = 0.95;

/** `setTransform`'s values that show a picture stored at each EXIF orientation, on `w` × `h`. */
const TURNS: Readonly<
  Record<number, (w: number, h: number) => [number, number, number, number, number, number]>
> = {
  2: (w) => [-1, 0, 0, 1, w, 0],
  3: (w, h) => [-1, 0, 0, -1, w, h],
  4: (_w, h) => [1, 0, 0, -1, 0, h],
  5: () => [0, 1, 1, 0, 0, 0],
  6: (w) => [0, 1, -1, 0, w, 0],
  7: (w, h) => [0, -1, -1, 0, w, h],
  8: (_w, h) => [0, -1, 1, 0, 0, h],
};

/** The bytes `job` asks for, made from `picture`, or why there are none. */
export async function madeFrom(
  picture: Blob,
  { mimeType, width, height, orientation, maxBytes }: PictureJob,
): Promise<ArrayBuffer | PictureFailure> {
  // From 5 on it's stored on its side.
  const onItsSide = orientation >= 5;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(picture, {
      resizeWidth: onItsSide ? height : width,
      resizeHeight: onItsSide ? width : height,
      resizeQuality: "high",
    });
  } catch {
    return "unreadable";
  }
  try {
    const canvas = new OffscreenCanvas(width, height);
    // Drawn without the graphics card, whose own limit on a canvas's size can be lower.
    const context = canvas.getContext("2d", {
      alpha: mimeType === "image/png",
      willReadFrequently: true,
    });
    if (context === null) return "not-converted";
    const turn = TURNS[orientation]?.(width, height);
    if (turn !== undefined) context.setTransform(...turn);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const made = await canvas.convertToBlob({ type: mimeType, quality: JPEG_QUALITY });
    if (made.type !== mimeType) return "not-converted";
    // The picture itself was within the limit, so it isn't told it was too large.
    return made.size > maxBytes ? "not-converted" : await made.arrayBuffer();
  } catch {
    return "not-converted";
  }
}

/** Makes each picture main has, one at a time, until main ends the window. */
export function startPictures(ask: typeof fetch = fetch): void {
  const work = async () => {
    for (;;) {
      const job = (await (await ask(PICTURE_PATHS.next)).json()) as PictureJob;
      const picture = await (await ask(`${PICTURE_PATHS.picture}${job.id}`)).blob();
      const made = await madeFrom(picture, job);
      const path = typeof made === "string" ? PICTURE_PATHS.failed : PICTURE_PATHS.made;
      // Bytes or text with no type of their own, so the page may post them without asking first.
      await ask(`${path}${job.id}`, { method: "POST", body: made });
    }
  };
  // It ends as main ends the window: main hears nothing more from it.
  void work().catch(() => undefined);
}
