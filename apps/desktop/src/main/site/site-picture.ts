import type { BrowserWindow, IpcMain, WebContents } from "electron";
import type { PreviewPage, SitePictureContent } from "../../shared/ipc/preview.js";
import { previewEvents, previewInternalChannels } from "../../shared/ipc/preview.js";
import type { SiteContent } from "../../shared/ipc/site.js";
import { registerDomain } from "../ipc.js";
import { sendEvent } from "../send-event.js";

/**
 * How long the renderer may take to give its home page for its picture before it's given up on:
 * the site's content, which it already holds, with room to spare on a slow computer (#2129).
 */
export const ANSWER_TIMEOUT_MS = 2_000;

/** A window whose site's picture is taken; a fake in tests. */
export type PicturedWindow = Pick<BrowserWindow, "isDestroyed"> & {
  readonly webContents: Pick<WebContents, "isCrashed"> & {
    send(channel: string, ...args: unknown[]): void;
  };
};

/** What {@link createSitePicture} draws with, and how it knows the site is still the one open. */
export type SitePictureDeps = {
  /** Draws `page` of `site` off screen (`site-output.ts`'s `pictureOf`); none if it can't. */
  readonly pictureOf: (
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    signal?: AbortSignal,
  ) => Promise<Uint8Array | undefined>;
  /** Whether `sessionId` is the opening of the site open now. */
  readonly isCurrent: (sessionId: string) => boolean;
  readonly answerTimeoutMs?: number;
};

/**
 * Pictures of sites for the start screen's Recent list (1.8, #1175): the home page as the export
 * draws it, never the editor. The renderer is asked for its home page (`preview:site-picture`) and
 * answers with it, or with none (`preview:site-picture-content`); main draws it off screen, as a
 * version's picture is drawn (#2129). No picture when the renderer doesn't answer within
 * {@link ANSWER_TIMEOUT_MS}, answers for another opening than the one open, or the drawing fails:
 * the Recent list keeps the one it had.
 */
export function createSitePicture(deps: SitePictureDeps) {
  const timeoutMs = deps.answerTimeoutMs ?? ANSWER_TIMEOUT_MS;
  const waiting = new Map<number, (answer: SitePictureContent | null) => void>();
  let nextId = 1;

  /** Asks the renderer for its home page; none if it gives none in time, or `signal` aborts. */
  const ask = (
    window: PicturedWindow,
    id: number,
    signal: AbortSignal | undefined,
  ): Promise<SitePictureContent | null> =>
    new Promise((resolve) => {
      const giveUp = () => answer(null);
      const answer = (given: SitePictureContent | null) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", giveUp);
        waiting.delete(id);
        resolve(given);
      };
      const timer = setTimeout(giveUp, timeoutMs);
      signal?.addEventListener("abort", giveUp, { once: true });
      waiting.set(id, answer);
      sendEvent(window, previewEvents.sitePicture, id);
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
        { sitePictureContent: previewInternalChannels.sitePictureContent },
        {
          // An answer after the time limit finds nothing waiting, and is dropped.
          sitePictureContent: (id, given) => {
            waiting.get(id)?.(given);
          },
        },
      );
    },
    /**
     * The open site's home page as a 480-pixel-wide JPEG, if the renderer gives it in time and it
     * can be drawn; `signal` gives it up once whoever asked has stopped waiting.
     */
    async capture(
      window: PicturedWindow | undefined,
      signal?: AbortSignal,
    ): Promise<Uint8Array | undefined> {
      if (window === undefined || window.isDestroyed() || window.webContents.isCrashed()) {
        return undefined;
      }
      if (signal?.aborted) return undefined;
      const given = await ask(window, nextId++, signal);
      if (given === null || signal?.aborted || !deps.isCurrent(given.sessionId)) return undefined;
      return deps.pictureOf(given.sessionId, given.content, given.page, signal);
    },
  };
}
