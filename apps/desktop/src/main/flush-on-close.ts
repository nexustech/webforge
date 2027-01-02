import type { IpcMain } from "electron";
import { appEvents } from "../shared/ipc/app.js";
import {
  projectInternalChannels,
  type SaveAnswer,
  type UnsavedReason,
} from "../shared/ipc/project.js";
import { registerDomain } from "./ipc.js";
import { sendEvent } from "./send-event.js";
import type { LeavingQuestion } from "./unsaved-question.js";
import type { PageEvents } from "./window-pages.js";

/** How long a closing window waits for the renderer's last save before it closes anyway. */
const FLUSH_TIMEOUT_MS = 5_000;

/**
 * How long what can't go on without the last changes waits for them (#3018): a publish, a version,
 * a ZIP, Clean up. Longer than a close waits, as nobody is waiting for a window to go, and a slow
 * save on an old computer shouldn't stop one.
 */
export const SAVE_FIRST_WAIT_MS = 15_000;

/**
 * A wait for the window's answer is counted in this many ticks of main's own, not by the clock: a
 * save the disk refuses slowly blocks main (SQLite waits 5 s for a locked file), and time when main
 * couldn't hear the answer isn't the window's silence. However long it blocks, that's one tick.
 */
const WAIT_TICKS = 20;

/** What asking the window to save came to: its answer, or none in time (or from a crashed one). */
export type FlushAnswer = SaveAnswer | "no-answer";

/** What asking the window to save for the last time came to, as the open site is to go (#3244). */
export type LastSave = {
  readonly save: FlushAnswer;
  /** An open dialog has changes, which closing it would lose: `false` with no answer. */
  readonly dialog: boolean;
};

/** No window, or none that answers: nobody knows what it holds. */
const NO_ANSWER: LastSave = { save: "no-answer", dialog: false };

/** Asks the window to save its last changes, for at most `waitMs`: a close's wait without one. */
export type RequestFlush = (waitMs?: number) => Promise<FlushAnswer>;

/**
 * Saves the last changes for what can't go on without them (#3018), waiting
 * {@link SAVE_FIRST_WAIT_MS}: why it has to stop, or `undefined` once they're in the file.
 */
export async function saveFirst(flush: RequestFlush): Promise<UnsavedReason | undefined> {
  const answer = await flush(SAVE_FIRST_WAIT_MS);
  return answer === "saved" ? undefined : answer;
}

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
 * back, the renderer gets `app:flush` and answers `project:flushed` once its autosave has settled,
 * and then the window closes for real. When it answers that the changes aren't saved (#3018), or
 * that an open dialog has some of its own (#3244), or closing would leave a publish unfinished
 * (#3178, #3233), the person is asked first, and staying leaves the window as it was: the next close
 * saves and asks afresh. A renderer that doesn't answer within 5 s (hung), not counting
 * time when main itself was blocked, doesn't keep the window open; the file
 * then holds the last completed save. A crashed renderer isn't asked at all, so its window closes
 * at once (#121).
 *
 * Ctrl/Cmd+S uses the same request. The main process sees every key press in the window, including
 * those typed into the canvas iframe, which the renderer's own key handlers never get.
 *
 * Windows ending the session (shutting down, restarting, signing out) never sends the window its
 * `close`: Electron emits `session-end` and ends the process at once (#2432). So when Windows asks
 * first (`query-session-end`), the end is held back while the renderer saves, at most `timeoutMs`,
 * and then the window closes, which quits Webforge, and Windows goes on. If the changes can't be
 * saved, or a dialog has some, the window stays and asks, and Windows says Webforge is holding it up, with a way to shut
 * down anyway (#3018). A publish under way is never asked about then (#3178). A `critical` end can't be held back, so the save just starts. Nothing can be
 * saved on `session-end` itself: the process ends as it returns, and a save cut off there leaves
 * the file as its last completed save. If the
 * person cancels the shutdown meanwhile, Webforge has still saved and closed: Electron says nothing
 * of a cancelled end, and the window has to go for Windows to carry on. Once the window has gone,
 * the quit's own last work (the features' closing hooks and `quit` writes, the site's close, an
 * update's installer) may be cut off when Windows stops waiting; the site's save is committed by
 * then.
 */
export function createFlushOnClose(options: {
  readonly timeoutMs?: number;
  /** Before the last save: stops what it would wait behind, such as a version being read (#2751). */
  readonly beforeSave: () => void;
  /**
   * After the last save and before anything is asked, such as to capture the Recent thumbnail: once
   * the person has answered, nothing holds the window up, so no publish changes its stage meanwhile.
   */
  readonly beforeClose: (window: ClosableWindow) => Promise<void>;
  /** Asks whether to close all the same when that would cost something (#3018, #3178). */
  readonly question: LeavingQuestion;
  /** The person chose to stay: the window stays, and so does Webforge if it was quitting. */
  readonly onKept: () => void;
  /** Once the window has closed after its last save. */
  readonly onClosed: () => void;
}) {
  const timeoutMs = options.timeoutMs ?? FLUSH_TIMEOUT_MS;
  const waiting = new Map<number, (answer: LastSave) => void>();
  let nextId = 1;
  /** The editor's page has said that it answers: see `answers`. */
  let answers = false;

  /**
   * Sends `app:flush` and resolves with the renderer's answer, or once `waitMs` of main's own time passes
   * without one ({@link WAIT_TICKS}). `leaving` says that the open site is to go, which keeps what's
   * typed in every field, a word still being composed too (#3261).
   */
  const request = (
    window: ClosableWindow,
    {
      waitMs = timeoutMs,
      leaving,
    }: { readonly waitMs?: number | undefined; readonly leaving: boolean },
  ): Promise<LastSave> =>
    new Promise((resolve) => {
      if (window.webContents.isCrashed()) {
        resolve(NO_ANSWER);
        return;
      }
      const id = nextId++;
      const done = (answer: LastSave) => {
        clearInterval(timer);
        waiting.delete(id);
        resolve(answer);
      };
      let ticks = 0;
      const timer = setInterval(() => {
        ticks += 1;
        if (ticks === WAIT_TICKS) done(NO_ANSWER);
      }, waitMs / WAIT_TICKS);
      waiting.set(id, done);
      try {
        sendEvent(window, appEvents.flushRequest, id, leaving);
      } catch {
        // The renderer has gone: nobody will answer.
        done(NO_ANSWER);
      }
    });

  /** How the save went alone: a dialog's changes stop nothing that leaves the site open (#3244). */
  const requestFlush = async (window: ClosableWindow, waitMs?: number): Promise<FlushAnswer> =>
    (await request(window, { waitMs, leaving: false })).save;
  /** Asks `window` to save for the last time: the open site is to close, or the window. */
  const requestLast = (window: ClosableWindow): Promise<LastSave> =>
    request(window, { leaving: true });

  /** `beforeClose`, whose failure stops neither the question nor the close. */
  const pictured = async (window: ClosableWindow): Promise<void> => {
    try {
      await options.beforeClose(window);
    } catch {
      // The Recent list shows the site without a new picture.
    }
  };

  return {
    /**
     * Listens for the renderer's answer, once Electron is ready (#2003): a feature, built before
     * then, so what asks for a save holds it from the start. No window opens before.
     */
    register(ipc: Pick<IpcMain, "handle">, isTrustedSender: (senderUrl: string) => boolean): void {
      registerDomain(ipc, isTrustedSender, projectInternalChannels, {
        flushed: (id, save, dialog) => {
          waiting.get(id)?.({ save, dialog });
        },
        answersFlush: () => {
          answers = true;
        },
      });
    },
    requestFlush,
    /** Asks the window `current` gives, if there is one: none can't say what is saved. */
    requestFrom:
      (current: () => ClosableWindow | undefined): RequestFlush =>
      async (waitMs) => {
        const window = current();
        return window === undefined ? "no-answer" : requestFlush(window, waitMs);
      },
    /** As `requestFrom`, before another site takes the open one's place ({@link requestLast}). */
    requestLastFrom: (current: () => ClosableWindow | undefined) => async (): Promise<LastSave> => {
      const window = current();
      return window === undefined ? NO_ANSWER : requestLast(window);
    },
    /**
     * Whether the page shown answers yet (#3244): until it does it can have no dialog open, so a
     * site opening over the start screen needn't wait to ask it.
     */
    answers: () => answers,
    /** What it hears of the editor's page: the next one hasn't said that it answers. */
    page: {
      loading: () => {
        answers = false;
      },
      gone: () => {
        answers = false;
      },
    } satisfies PageEvents,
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
      /** The last save is done, or given up by the person: the window may go. */
      let going = false;
      /** A close or a session's end is saving, or asking: any other waits for how it goes. */
      let leaving = false;
      const leave = async (sessionEnding: boolean): Promise<void> => {
        leaving = true;
        try {
          options.beforeSave();
          const { save, dialog } = await requestLast(window);
          const unsaved = save === "not-saved";
          // Nor with a dialog's changes (#3244): the question comes at once. The next close takes it.
          if (!unsaved && !dialog && !sessionEnding) await pictured(window);
          if ((await options.question.ask({ unsaved, dialog })) === "stay") {
            leaving = false;
            options.onKept();
            return;
          }
        } catch {
          // Whatever failed, the window still closes.
        }
        going = true;
        if (!window.isDestroyed()) window.close();
        options.onClosed();
      };
      window.on("close", (event) => {
        if (going) return;
        event.preventDefault();
        if (!leaving) void leave(false);
      });
      window.on("query-session-end", (event) => {
        if (!event.reasons.includes("critical")) event.preventDefault();
        // Before the save: what it finds then is asked without the publish (#3178).
        if (!going) options.question.systemEnding();
        // No Recent picture (`beforeClose`): Windows is waiting.
        if (!going && !leaving) void leave(true);
      });
    },
  };
}
