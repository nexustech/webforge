import type { Debugger, WebContents } from "electron";
import { z } from "zod";
import { SITE_PICTURE } from "../../shared/site-picture.js";
import type { AppElectron } from "../app-parts.js";
import { hiddenWindows } from "../hidden-windows.js";
import { inTime } from "../in-time.js";
import { log } from "../log.js";
import { createSecureWebPreferences, hardenSession } from "../security.js";

/** What a page is saved as (5.22): a picture of all of it, or a PDF. */
export type CaptureKind = "png" | "pdf";

/**
 * What a page is drawn as: a file it's saved as, or a version's picture (#1561), the top of the
 * page as a site's picture shows it (`SITE_PICTURE`), as a JPEG.
 */
type DrawKind = CaptureKind | "thumbnail";

/** The window a page is drawn in, as much of Electron's `BrowserWindow` as is used. */
export type CaptureWindow = {
  readonly webContents: Pick<WebContents, "loadURL" | "printToPDF"> & {
    readonly debugger: Pick<Debugger, "attach" | "detach" | "sendCommand">;
  };
  destroy(): void;
  isDestroyed(): boolean;
};

/** A page drawn: its bytes, and whether a picture of it had to stop short of its end. */
type Capture = { readonly data: Uint8Array; readonly cut: boolean };

/**
 * Draws the page at `url`, `width` CSS pixels wide, as `kind`. An aborted `signal` gives it up: its
 * window closes, and it opens no other.
 */
export type PageCapture = (
  url: string,
  width: number,
  kind: DrawKind,
  signal: AbortSignal,
) => Promise<Capture>;

/** How tall the window is while the page loads: what's "in view" to it. */
export const WINDOW_HEIGHT = 900;

/** The tallest picture drawn, in CSS pixels: what Chromium draws in one go. */
export const MAX_IMAGE_HEIGHT = 16_384;

/** The tallest PDF page, in CSS pixels: a PDF page is at most 200 inches; a longer page runs on. */
const MAX_PDF_PAGE_HEIGHT = 200 * 96;

/**
 * How long each step of drawing a page has (#1508): opening its window, loading the page, waiting
 * for its pictures and fonts, and printing or taking the picture. Well under the 3 minutes drawing
 * has once the site is built (`RENDER_MS`), so a step that hangs is tried again once, in a fresh
 * window.
 */
const STEP_MS = 20_000;

/** The steps of drawing a page, by name: the one that ran out of time is in the log. */
type CaptureStep = "open" | "load" | "ready" | "print" | "picture";

/**
 * A step of drawing a page ran out of time. Its `code` names the step, which the log keeps (no page
 * content): `timeout-print`.
 */
export class CaptureTimeout extends Error {
  readonly code: string;
  constructor(readonly step: CaptureStep) {
    super(`The page's ${step} step took too long`);
    this.code = `timeout-${step}`;
  }
}

/**
 * Run in the page once it has loaded (its own scripts never run): the images it draws loaded and
 * decoded (those below the fold are lazy, and wouldn't be), the fonts ready, then the page's
 * height. A picture of the top of the page (`inView`) waits only for the images that start in it
 * (#2129), not a gallery's further down.
 */
const ready = (inView: number | undefined) => `(async () => {
  const images = [...document.images].filter(
    (image) => ${inView === undefined ? "true" : `image.getBoundingClientRect().top < ${inView}`},
  );
  for (const image of images) image.loading = "eager";
  await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  await document.fonts.ready;
  return Math.ceil(document.documentElement.scrollHeight);
})()`;

const evaluated = z.object({ result: z.object({ value: z.number().int().positive() }) });
const screenshot = z.object({ data: z.string().min(1) });

/**
 * Draws a page of Preview's own build (5.22, OL-9) in a window of its own: hidden, sandboxed, with
 * no preload and its own session (`createWindow`), as wide as the device the canvas shows. The
 * site's scripts never run in it, as they never run in any of Webforge's windows (only in the
 * person's browser): without them the site shows as it is, every entrance already in, the first of
 * each slideshow. A picture is of the whole page, as tall as it is (at most
 * {@link MAX_IMAGE_HEIGHT}); a PDF is the page as it prints, with its backgrounds, each page as
 * wide as the device; a version's picture is the top of the page as a JPEG (#1561). Each step has
 * {@link STEP_MS}: one that runs out (a PDF's print once hung on Windows, #1508) is tried again
 * from the start in a fresh window, and if that runs out too, the save fails with a
 * {@link CaptureTimeout} naming the step. The window goes once it's drawn, or fails, or takes too
 * long, or is given up on: that one isn't tried again, as the next drawing may have started, and
 * its window loads from another address (#2577).
 */
export function createPageCapture(
  /** A window `width` by `height`, which loads nothing but from `origin`, the page's own. */
  createWindow: (width: number, height: number, origin: string) => CaptureWindow,
  stepMs = STEP_MS,
): PageCapture {
  /** Draws the page once, in a window of its own, each step within {@link STEP_MS}. */
  const drawOnce: PageCapture = async (url, width, kind, signal) => {
    signal.throwIfAborted();
    // A site's or a version's picture is laid out in a window as tall as the picture, as a browser
    // that size shows the page: a short page's Footer at its foot, not under the picture's edge
    // (#2129). Other kinds load in a taller one.
    const viewHeight = kind === "thumbnail" ? SITE_PICTURE.height : WINDOW_HEIGHT;
    const window = createWindow(width, viewHeight, new URL(url).origin);
    const { webContents } = window;
    const { promise: givenUp, reject: giveUp } = Promise.withResolvers<never>();
    // Given up on between two steps: the next one hears of it.
    givenUp.catch(() => undefined);
    const stop = () => giveUp(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    /**
     * Runs `step`, failing with a {@link CaptureTimeout} once it has taken `stepMs`, or at once when
     * the drawing is given up on.
     */
    const within = <T>(step: CaptureStep, work: () => Promise<T>): Promise<T> =>
      inTime(stepMs, Promise.race([givenUp, work()]), () => new CaptureTimeout(step));
    const send = (method: string, params?: object) =>
      webContents.debugger.sendCommand(method, params);
    try {
      await within("open", async () => {
        // An empty page first: until a page has loaded, the debugger's commands never answer.
        await webContents.loadURL("about:blank");
        webContents.debugger.attach("1.3");
        // Before it loads: no script of the site's runs, nothing moves, and no scroll bar
        // narrows it.
        await send("Emulation.setScriptExecutionDisabled", { value: true });
        await send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-motion", value: "reduce" }],
        });
        await send("Emulation.setDeviceMetricsOverride", {
          width,
          height: viewHeight,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await send("Emulation.setScrollbarsHidden", { hidden: true });
      });
      await within("load", () => webContents.loadURL(url));
      const height = await within(
        "ready",
        async () =>
          evaluated.parse(
            await send("Runtime.evaluate", {
              expression: ready(kind === "thumbnail" ? viewHeight : undefined),
              awaitPromise: true,
              returnByValue: true,
            }),
          ).result.value,
      );
      if (kind === "pdf") {
        const data = await within("print", () =>
          webContents.printToPDF({
            printBackground: true,
            pageSize: { width: width / 96, height: Math.min(height, MAX_PDF_PAGE_HEIGHT) / 96 },
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
          }),
        );
        return { data: new Uint8Array(data), cut: false };
      }
      if (kind === "thumbnail") {
        // The top of the page, scaled to the saved width as it's drawn: no resize after.
        const { data } = await within("picture", async () =>
          screenshot.parse(
            await send("Page.captureScreenshot", {
              format: "jpeg",
              quality: SITE_PICTURE.quality,
              clip: {
                x: 0,
                y: 0,
                width,
                height: Math.min(height, SITE_PICTURE.height),
                scale: SITE_PICTURE.savedWidth / width,
              },
            }),
          ),
        );
        return { data: new Uint8Array(Buffer.from(data, "base64")), cut: false };
      }
      const drawn = Math.min(height, MAX_IMAGE_HEIGHT);
      const { data } = await within("picture", async () =>
        screenshot.parse(
          await send("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
            clip: { x: 0, y: 0, width, height: drawn, scale: 1 },
          }),
        ),
      );
      return { data: new Uint8Array(Buffer.from(data, "base64")), cut: drawn < height };
    } finally {
      signal.removeEventListener("abort", stop);
      if (!window.isDestroyed()) {
        try {
          webContents.debugger.detach();
        } catch {
          // Not attached, or already gone with the page.
        }
        window.destroy();
      }
    }
  };
  return async (url, width, kind, signal) => {
    try {
      return await drawOnce(url, width, kind, signal);
    } catch (error) {
      if (!(error instanceof CaptureTimeout) || signal.aborted) throw error;
      // Once more, from the start, in a fresh window: the step's name in the log, nothing else.
      log.warn("Webforge is drawing a page again: a step took too long", { code: error.code });
      return drawOnce(url, width, kind, signal);
    }
  };
}

/** The session pages are drawn in: in memory only, apart from the editor's. */
const CAPTURE_PARTITION = "webforge-capture";

/**
 * Whether a page drawn may load `url`: from `origin`, the preview server's own on this computer,
 * and what a page makes itself. Nothing from the internet, nor any other server on this computer:
 * a picture a site's own code asks for there isn't fetched for a picture of it.
 */
export function mayCaptureLoad(url: string, origin: string): boolean {
  try {
    const target = new URL(url);
    return target.protocol === "about:" || target.protocol === "data:" || target.origin === origin;
  } catch {
    return false;
  }
}

/**
 * Windows to draw pages in (5.22): drawn off screen, never shown, focused or in the taskbar, sandboxed and isolated
 * with no preload, in a session of their own that grants no permission and loads nothing but the
 * preview's own server ({@link mayCaptureLoad}). Like every window, they can't open another or go
 * anywhere else (`hardenWebContents`, for every web contents).
 */
export function electronCaptureWindows(
  electron: Pick<AppElectron, "BrowserWindow" | "session">,
): (width: number, height: number, origin: string) => CaptureWindow {
  let hardened = false;
  // The page drawn now's origin: one drawing at a time (`Preview.render`).
  let allowed = "";
  return (width, height, origin) => {
    allowed = origin;
    if (!hardened) {
      const capture = electron.session.fromPartition(CAPTURE_PARTITION);
      hardenSession(capture);
      capture.webRequest.onBeforeRequest((details, callback) => {
        callback({ cancel: !mayCaptureLoad(details.url, allowed) });
      });
      hardened = true;
    }
    const window = new electron.BrowserWindow({
      show: false,
      width,
      height,
      useContentSize: true,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        ...createSecureWebPreferences(undefined),
        partition: CAPTURE_PARTITION,
        // Drawn off screen: a hidden window draws no frames to take a picture of.
        offscreen: true,
        backgroundThrottling: false,
      },
    });
    // Never taken for the editor's window (#1561).
    hiddenWindows.add(window);
    return window;
  };
}
