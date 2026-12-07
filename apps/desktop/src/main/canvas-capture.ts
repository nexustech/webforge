import type { BrowserWindow, Rectangle, WebContents } from "electron";
import { z } from "zod";
import { SITE_PICTURE } from "../shared/site-picture.js";

const areaSchema = z.object({
  x: z.number().transform(Math.round),
  y: z.number().transform(Math.round),
  width: z.number().positive().transform(Math.round),
  height: z.number().positive().transform(Math.round),
});

/** Where the element `selector` finds is in the window, if it is there and drawn. */
export async function areaOf(
  contents: Pick<WebContents, "executeJavaScript">,
  selector: string,
): Promise<Rectangle | undefined> {
  const area: unknown = await contents
    .executeJavaScript(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null; })()`,
    )
    .catch(() => null);
  const parsed = areaSchema.safeParse(area);
  return parsed.success ? parsed.data : undefined;
}

/** The parts of a window capturing a picture of it uses; a fake in tests. */
export type CapturedWindow = Pick<BrowserWindow, "isDestroyed"> & {
  readonly webContents: Pick<WebContents, "isCrashed" | "executeJavaScript" | "capturePage">;
};

/** Whether every pixel of `bitmap` (four bytes each, as `toBitmap` gives them) is one colour. */
function oneColour(bitmap: Uint8Array): boolean {
  for (let at = 4; at + 3 < bitmap.length; at += 4) {
    if (bitmap[at] !== bitmap[0] || bitmap[at + 1] !== bitmap[1] || bitmap[at + 2] !== bitmap[2]) {
      return false;
    }
  }
  return true;
}

/**
 * A picture in one colour, refused: taken again up to `retries` times, `everyMs` apart, in case the
 * window doesn't show the drawing yet (#1323), then refused as of nothing drawn (#1300).
 */
export type RefuseOneColour = { readonly retries: number; readonly everyMs: number };

const live = (window: CapturedWindow) => !window.isDestroyed() && !window.webContents.isCrashed();

/** Resolves after `ms`. */
const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The element `selector` finds, as the window shows it, as a 480-pixel-wide JPEG: for the site's
 * picture in the Recent list (1.8, #1175). `undefined` without a window, with a crashed renderer,
 * without the element (never the whole window, editor and all), or for an empty image; with
 * `refuseOneColour`, also for an image in one colour, after taking it again as that says.
 */
export async function captureArea(
  window: CapturedWindow | undefined,
  selector: string,
  options: { readonly refuseOneColour?: RefuseOneColour } = {},
): Promise<Uint8Array | undefined> {
  if (window === undefined || !live(window)) return undefined;
  const area = await areaOf(window.webContents, selector);
  if (area === undefined) return undefined;
  const take = async () => {
    const image = await window.webContents.capturePage(area);
    return image.isEmpty() ? undefined : image.resize({ width: SITE_PICTURE.savedWidth });
  };
  let picture = await take();
  const refuse = options.refuseOneColour;
  for (let retry = 0; refuse !== undefined && picture !== undefined; retry++) {
    if (!oneColour(picture.toBitmap())) break;
    if (retry === refuse.retries) return undefined;
    await after(refuse.everyMs);
    if (!live(window)) return undefined;
    picture = await take();
  }
  return picture?.toJPEG(SITE_PICTURE.quality);
}
