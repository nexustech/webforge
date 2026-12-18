import type { IpcMain } from "electron";
import { appEvents } from "../shared/ipc/app.js";
import { projectInternalChannels } from "../shared/ipc/project.js";
import { registerDomain } from "./ipc.js";
import { sendEvent } from "./send-event.js";

/** How long a closing window waits for the renderer's last save before it closes anyway. */
const FLUSH_TIMEOUT_MS = 5_000;

/** A key press as Electron's `before-input-event` reports it. */
type KeyInput = {
  readonly type: string;
  readonly key: string;
  readonly control: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
};

/** Windows asking to end the session, as Electron's `query-session-end` reports it (#2432). */
type SessionEndQuery = {
  preventDefault(): void;
  /** `critical` when Windows won't wait, whatever the answer. */
  readonly reasons: readonly string[];
};

/** The parts of a `BrowserWindow` the close flow uses; a fake in tests. */
export type ClosableWindow = {
  on(event: "close", listener: (event: { preventDefault(): void }) => void): void;
  on(event: "query-session-end", listener: (event: SessionEndQuery) => void): void;
  close(): void;
  isDestroyed(): boolean;
  readonly webContents: {
    send(channel: string, ...args: unknown[]): void;
    /** A crashed renderer can't answer, and has nothing left to save. */
    isCrashed(): boolean;
    on(
      event: "before-input-event",
      listener: (event: { preventDefault(): void }, input: KeyInput) => void,
    ): void;
  };
};

/** Ctrl+S (Cmd+S on macOS): "Save now" (P2). */
function isSaveShortcut(input: KeyInput): boolean {
  return (
    input.type === "keyDown" &&
    (input.control || input.meta) &&
    !input.alt &&
    !input.shift &&
    input.key.toLowerCase() === "s"
  );
}

/**
 * Asks the renderer to save before its window closes (P2: "on close"): the first close is held
 * back, the renderer gets `app:flush` and answers `project:flushed` once its autosave has written
 * every change, and then the window closes for real. A renderer that doesn't answer within 5 s
 * (hung) doesn't keep the window open; the file then holds the last completed save. A crashed
 * renderer isn't asked at all, so its window closes at once (#121).
 *
 * Ctrl/Cmd+S uses the same request. The main process sees every key press in the window, including
 * those typed into the canvas iframe, which the renderer's own key handlers never get.
 *
 * Windows ending the session (shutting down, restarting, signing out) never sends the window its
 * `close`: Electron emits `session-end` and ends the process at once (#2432). So when Windows asks
 * first (`query-session-end`), the end is held back while the renderer saves, at most `timeoutMs`,
 * and then the window closes, which quits Webforge, and Windows goes on. A `critical` end can't be
 * held back, so the save just starts. Nothing can be saved on `session-end` itself: the process
 * ends as it returns, and a save cut off there leaves the file as its last completed save. If the
 * person cancels the shutdown meanwhile, Webforge has still saved and closed: Electron says nothing
 * of a cancelled end, and the window has to go for Windows to carry on. Once the window has gone,
 * the quit's own last work (the features' closing hooks and `quit` writes, the site's close, an
 * update's installer) may be cut off when Windows stops waiting; the site's save is committed by
 * then.
 */
export function createFlushOnClose(options: {
  readonly timeoutMs?: number;
  /** After the last save and before the window goes, e.g. to capture the Recent thumbnail. */
  readonly beforeClose: (window: ClosableWindow) => Promise<void>;
  /** Once the window has closed after its last save. */
  readonly onClosed: () => void;
}) {
  const timeoutMs = options.timeoutMs ?? FLUSH_TIMEOUT_MS;
  const waiting = new Map<number, () => void>();
  let nextId = 1;

  /** Sends `app:flush` and resolves when the renderer answers or the timeout passes. */
  const requestFlush = (window: ClosableWindow): Promise<void> =>
    new Promise((resolve) => {
      if (window.webContents.isCrashed()) {
        resolve();
        return;
      }
      const id = nextId++;
      const done = () => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      waiting.set(id, done);
      sendEvent(window, appEvents.flushRequest, id);
    });

  return {
    /**
     * Listens for the renderer's answer, once Electron is ready (#2003): a feature, built before
     * then, so what asks for a save holds it from the start. No window opens before.
     */
    register(ipc: Pick<IpcMain, "handle">, isTrustedSender: (senderUrl: string) => boolean): void {
      registerDomain(
        ipc,
        isTrustedSender,
        { flushed: projectInternalChannels.flushed },
        {
          flushed: (id) => {
            waiting.get(id)?.();
          },
        },
      );
    },
    requestFlush,
    /**
     * Holds back the window's first close until its renderer has saved, handles Ctrl/Cmd+S, and
     * saves before Windows ends the session.
     */
    install(window: ClosableWindow): void {
      window.webContents.on("before-input-event", (event, input) => {
        if (isSaveShortcut(input)) {
          event.preventDefault();
          void requestFlush(window);
        }
      });
      let flushed = false;
      /** The save for Windows ending the session, once under way: it closes the window itself. */
      let ending: Promise<void> | undefined;
      window.on("close", (event) => {
        if (flushed) {
          return;
        }
        event.preventDefault();
        if (ending !== undefined) {
          return;
        }
        flushed = true;
        void requestFlush(window)
          .then(() => options.beforeClose(window))
          .catch(() => undefined)
          .then(() => {
            if (!window.isDestroyed()) {
              window.close();
            }
            options.onClosed();
          });
      });
      window.on("query-session-end", (event) => {
        if (!event.reasons.includes("critical")) event.preventDefault();
        if (flushed || ending !== undefined) return;
        // No Recent picture (`beforeClose`): Windows is waiting.
        ending = requestFlush(window)
          .catch(() => undefined)
          .then(() => {
            flushed = true;
            if (!window.isDestroyed()) {
              window.close();
            }
            options.onClosed();
          });
      });
    },
  };
}
