import type { IpcMain } from "electron";
import { appEvents } from "../shared/ipc/app.js";
import { projectInternalChannels } from "../shared/ipc/project.js";
import { type CapturedWindow, captureArea } from "./canvas-capture.js";
import { registerDomain } from "./ipc.js";
import { sendEvent } from "./send-event.js";

/**
 * How long the renderer may take to draw the home page for its picture before it's given up on:
 * compiling the CSS a large home page needs, then up to 1.5 s for its fonts and pictures to load
 * (`SitePictureStage`), with room to spare on a slow computer.
 */
export const DRAW_TIMEOUT_MS = 4_000;

/** What the renderer draws the home page in for its picture (`SitePictureStage`). */
export const SITE_PICTURE_SELECTOR = "[data-site-picture]";

/**
 * A capture in one colour is taken again every 50 ms for up to half a second, then refused
 * (#1300, #1323). The renderer says it has drawn the home page once its frame has been committed,
 * but on a slow computer the window can still show the frame before it for a moment: the stage's
 * white box without the page. Refused, it's no picture, and the Recent list keeps the one it had.
 */
export const REFUSE_ONE_COLOUR = { retries: 10, everyMs: 50 } as const;

/** A window whose site's picture is taken; a fake in tests. */
export type PicturedWindow = CapturedWindow & {
  readonly webContents: CapturedWindow["webContents"] & {
    send(channel: string, ...args: unknown[]): void;
  };
};

/**
 * Pictures of sites for the start screen's Recent list (1.8, #1175): the home page as the export
 * draws it, never the editor. The renderer is asked to draw the home page (`app:site-picture`,
 * `draw`) and answers once it's drawn, or that it can't (`project:site-picture-drawn`); that is
 * captured, and the renderer takes the drawing away (`done`). A renderer that doesn't answer within
 * {@link DRAW_TIMEOUT_MS} gives no picture, nor does a capture still in one colour after
 * {@link REFUSE_ONE_COLOUR}'s retakes, of nothing drawn: the Recent list keeps the one it had.
 */
export function createSitePicture(options: { readonly drawTimeoutMs?: number } = {}) {
  const timeoutMs = options.drawTimeoutMs ?? DRAW_TIMEOUT_MS;
  const waiting = new Map<number, (drawn: boolean) => void>();
  let nextId = 1;

  /** Asks the renderer to draw the home page; whether it did, in time. */
  const draw = (window: PicturedWindow, id: number): Promise<boolean> =>
    new Promise((resolve) => {
      const answer = (drawn: boolean) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(drawn);
      };
      const timer = setTimeout(() => answer(false), timeoutMs);
      waiting.set(id, answer);
      sendEvent(window, appEvents.sitePicture, id, "draw");
    });

  return {
    /**
     * Listens for the renderer's answer, once Electron is ready (#2003): a feature, built before
     * then, so what takes pictures holds it from the start. No window opens before.
     */
    register(ipc: Pick<IpcMain, "handle">, isTrustedSender: (senderUrl: string) => boolean): void {
      registerDomain(
        ipc,
        isTrustedSender,
        { sitePictureDrawn: projectInternalChannels.sitePictureDrawn },
        {
          sitePictureDrawn: (id, drawn) => {
            waiting.get(id)?.(drawn);
          },
        },
      );
    },
    /** The open site's home page as a 480-pixel-wide JPEG, if the renderer draws it in time. */
    async capture(window: PicturedWindow | undefined): Promise<Uint8Array | undefined> {
      if (window === undefined || window.isDestroyed() || window.webContents.isCrashed()) {
        return undefined;
      }
      const id = nextId++;
      try {
        return (await draw(window, id))
          ? await captureArea(window, SITE_PICTURE_SELECTOR, { refuseOneColour: REFUSE_ONE_COLOUR })
          : undefined;
      } finally {
        if (!window.isDestroyed()) {
          sendEvent(window, appEvents.sitePicture, id, "done");
        }
      }
    },
  };
}
