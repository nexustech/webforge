import { t } from "@webforge/i18n/main";
import type { BrowserWindow, Dialog } from "electron";
import type { ProjectFailureReason, ProjectResult } from "../shared/ipc-contract.js";
import { openFailureMessage } from "../shared/open-failure.js";
import type { AppLifecycle } from "./app-lifecycle.js";
import { messageBox } from "./message-box.js";
import type { OpenQueue } from "./open-queue.js";
import type { PreferencesStore } from "./preferences.js";
import { samePath } from "./site/site-paths.js";
import type { LeaveAnswer } from "./site/site-switch.js";

/** Why a site didn't open, and the new site's file, if one was saved (#3162). */
type OpenFailure = Extract<ProjectResult, { status: "failed" }>;

/** Options of {@link createHandOff}. */
export type HandOffOptions = {
  /** The open site's file, if any. */
  readonly currentPath: () => string | undefined;
  /** Saves the open site, asking if it can't be, and pictures it (see `createSiteSwitch`). */
  readonly leaveSite: () => Promise<LeaveAnswer>;
  /**
   * Opens the site, offering its backups if it won't; `left` is what `leaveSite` answered, for the
   * open site to be saved again before one is restored (#3164).
   */
  readonly open: (path: string, left: LeaveAnswer) => Promise<ProjectResult>;
  /** Brings the window to the front, if there is one, while the site is saved and opened. */
  readonly focus: () => void;
  /**
   * Brings the window to the front, or opens one if there is none; `reload` starts an open
   * window over with the newly opened site, as the renderer does after its own Open.
   */
  readonly show: (reload: boolean) => void;
  /**
   * Tells the user why the site didn't open; the site that was open stays open. True when they
   * asked to choose another file (#1733).
   */
  readonly failed: (failure: OpenFailure) => Promise<boolean>;
  /** The system's dialog to choose a site to open (#1733): its path, or undefined if canceled. */
  readonly chooseSite: () => Promise<string | undefined>;
  /** Main's one switch of site at a time, shared with the renderer's opens (#1778). */
  readonly queue: OpenQueue;
};

/**
 * Sites handed to the running app (1.8, P1): a `.wforge` double-clicked while Webforge is open
 * starts a second instance, which passes its command line here and exits; macOS sends
 * `open-file` instead. The open site is saved first, then the new one replaces it in the same
 * window. A hand-off takes its turn in main's queue of switches (#1778), with the renderer's own
 * opens, so it never opens a site over one being opened; of several waiting, the last wins.
 */
export function createHandOff(options: HandOffOptions) {
  /** The switch itself, in the queue: a failed open's reason, said after it, outside the queue. */
  const run = async (path: string | undefined): Promise<OpenFailure | undefined> => {
    const current = options.currentPath();
    if (path === undefined || (current !== undefined && samePath(current, path))) {
      options.show(false);
      return undefined;
    }
    // Only focus here: a window opened now would load the old site and need a reload at once.
    options.focus();
    // Kept open, as its latest changes aren't saved (#3018): the other isn't opened.
    const left = await options.leaveSite();
    if (left === "stay") return undefined;
    const result = await options.open(path, left);
    if (result.status === "opened") options.show(true);
    return result.status === "failed" ? result : undefined;
  };
  /** Opens `path` in the running window, or just shows the window when there is none. */
  const open = async (path: string | undefined): Promise<void> => {
    try {
      // Superseded by a later hand-off or open while it waited: nothing to do.
      const failure = await options.queue.run(
        () => run(path),
        () => undefined,
      );
      // Its message and the choice of another file wait for the person, so never in the queue.
      if (failure !== undefined) await failed(failure);
    } catch {
      // A failed hand-off never blocks the next one; `failed` has told the user what it could.
    }
  };
  // Says why, and hands over another file if one is chosen, after this one (#1733).
  const failed = async (failure: OpenFailure) => {
    if (!(await options.failed(failure))) return;
    const chosen = await options.chooseSite();
    if (chosen !== undefined) void open(chosen);
  };

  return {
    open,
    /**
     * What came of a site asked for by a page a hand-off has replaced since (#3162): the window
     * starts over with it, or the person is told why it didn't open, as nobody else would.
     * Not yet said: a new site saved but not opened, as they kept working on the open one (`made`
     * of a `canceled` answer, #2751). It takes a hand-off while the Save dialog was up, then a save
     * that failed. An AI app waiting on its brief hears that no site was made.
     */
    answered(result: ProjectResult): void {
      if (result.status === "opened") options.show(true);
      if (result.status === "failed") void failed(result).catch(() => undefined);
    },
    /**
     * A site the system handed over at launch that didn't open (#1733): said as a hand-off says
     * it, once `window` shows, as the start screen it falls back to doesn't know of it.
     */
    failedAtLaunch(
      window: Pick<BrowserWindow, "isVisible" | "once"> | undefined,
      reason: ProjectFailureReason,
    ): void {
      const tell = () => void failed({ status: "failed", reason }).catch(() => undefined);
      if (window === undefined || window.isVisible()) tell();
      else window.once("show", tell);
    },
  };
}

/** What a hand-off shows in (#985): the editor's window, opened again if it was closed. */
export type HandOffWindowDeps = {
  readonly lifecycle: Pick<
    AppLifecycle<BrowserWindow>,
    "quitting" | "preferences" | "mainWindow" | "focusMainWindow"
  >;
  /** Opens the editor's window, which loads the site that is open now. */
  readonly openWindow: (preferences: PreferencesStore) => void;
  readonly dialog: Pick<Dialog, "showMessageBox">;
};

/** The window's part of a hand-off: {@link HandOffOptions}' `focus`, `show` and `failed`. */
export function handOffWindow(
  deps: HandOffWindowDeps,
): Pick<HandOffOptions, "focus" | "show" | "failed"> {
  const { lifecycle } = deps;
  return {
    focus: () => {
      lifecycle.focusMainWindow();
    },
    show: (reload) => {
      // A hand-off that finishes while the app quits must not bring a window back.
      if (lifecycle.quitting) return;
      const window = lifecycle.focusMainWindow();
      if (window === undefined) {
        // A new window loads the site that is open now.
        if (lifecycle.preferences !== undefined) deps.openWindow(lifecycle.preferences);
      } else if (reload) {
        window.webContents.reload();
      }
    },
    failed: async (failure) => {
      // Buttons named for what they do, never OK (#1733, UI rules §8.5): another file helps
      // unless the site is newer than this copy of Webforge, which the message says to update.
      // Nor for a site that couldn't be made (#3162).
      const another = failure.reason !== "newer-format" && failure.reason !== "not-made";
      const buttons = another ? [t("site.start.openAnother"), t("ui.close")] : [t("ui.close")];
      const close = buttons.length - 1;
      const options = {
        type: "warning" as const,
        message: openFailureMessage(failure),
        buttons,
        defaultId: close,
        cancelId: close,
        noLink: true,
      };
      const response = await messageBox(deps.dialog, lifecycle.mainWindow(), options);
      return another && response === 0;
    },
  };
}
