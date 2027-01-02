import { type ProjectEvent, projectEvents } from "../../shared/ipc/project.js";
import type { ProjectResult } from "../../shared/ipc-contract.js";
import type { LastSave } from "../flush-on-close.js";
import { createOpenQueue, type OpenQueue } from "../open-queue.js";
import type { RecentSites } from "../recent-sites.js";
import type { LeavingQuestion, LeavingReason } from "../unsaved-question.js";
import type { PageEvents } from "../window-pages.js";
import type { SiteReaders } from "./site-readers.js";

/**
 * Whether the open site may go (#3018): `go`, its changes saved, or nobody knows as the window
 * didn't answer; `left-unsaved`, the person chose to close it without them, so nothing asks again;
 * `agreed`, they're saved, and the person chose to close it at these costs (a publish, #3178; an open
 * dialog's changes, #3244), so only what else it would cost later is asked about; or `stay`, they
 * stayed with it, and whatever was to replace it doesn't.
 */
export type LeaveAnswer =
  | "go"
  | "left-unsaved"
  | { readonly agreed: ReadonlySet<LeavingReason> }
  | "stay";

/** Agreed to nothing yet. */
const NOTHING: ReadonlySet<LeavingReason> = new Set();

/**
 * How long the site's picture may take: the renderer's answer (`ANSWER_TIMEOUT_MS`, 2 s), then the
 * home page's build and drawing off screen (#2129). A hung renderer never answers, and the switch
 * goes on; a picture still drawing then is given up. Its build stops, so it holds no later
 * drawing behind it, but one already being drawn in its window finishes first, within page
 * capture's own time limits.
 */
const CAPTURE_TIMEOUT_MS = 5_000;

/** Options of {@link createSiteSwitch}. */
export type SiteSwitchOptions = {
  /** The open site's file, if any. */
  readonly currentPath: () => string | undefined;
  /**
   * What reads a site's ZIP or a version to open as a new site (#2751). As another site takes the
   * open one's place, any version being read is stopped before each save that would wait behind it.
   */
  readonly readers: Pick<SiteReaders, "withReader" | "stopReadingVersions">;
  /** Asks the renderer to save its last changes (`app:flush`), and of its dialogs (#3244). */
  readonly requestFlush: () => Promise<LastSave>;
  /** Whether the page shown answers that yet: with no site open, it's asked only then (#3244). */
  readonly answers: () => boolean;
  /** Asks whether to close the site all the same when that would cost something (#3018, #3178). */
  readonly question: Pick<LeavingQuestion, "ask">;
  /** Whether closing now would leave a publish unfinished, or unheard of: no picture is taken then. */
  readonly publishing: () => boolean;
  /**
   * A JPEG of the site's home page (`site-picture.ts`), or `undefined` if there's none; `signal`
   * is aborted once the switch has stopped waiting for it.
   */
  readonly capture: (signal: AbortSignal) => Promise<Uint8Array | undefined>;
  readonly recent: Pick<RecentSites, "saveThumbnail">;
  readonly captureTimeoutMs?: number;
  /**
   * Tells the editor's window of an open's progress (#1745, #1788): only the project's events.
   * Does nothing when there's no window.
   */
  readonly tellWindow?: (event: ProjectEvent) => void;
  /**
   * What came of a site asked for by a page that has gone since (#3162), as a hand-off replaced it
   * while the Save dialog was up: nobody else hears of it.
   */
  readonly pageReplaced: (result: ProjectResult) => void;
};

/** What replacing the open site with one that's made takes: {@link replaceOpenSite}. */
export type SiteReplacing = {
  /** Main's one switch of site at a time (#1778). */
  readonly queue: OpenQueue;
  /** Saves the open site, and asks if it can't be (#3018). */
  readonly beforeSwitch: () => Promise<LeaveAnswer>;
  /** Saves it again once the new site's file is made (#2751), given what `beforeSwitch` answered. */
  readonly saveAgain: (left: LeaveAnswer) => Promise<LeaveAnswer>;
};

/**
 * Takes its turn, saves the open site, and has `make` make the new one, which calls `beforeOpen`
 * once its file is made and before it takes the open one's place (`ProjectSession.create`).
 * `canceled` when the person keeps working, or a later switch takes its turn.
 */
export function replaceOpenSite(
  { queue, beforeSwitch, saveAgain }: SiteReplacing,
  make: (beforeOpen: () => Promise<LeaveAnswer>) => Promise<ProjectResult>,
): Promise<ProjectResult> {
  return queue.run<ProjectResult>(
    async () => {
      const left = await beforeSwitch();
      return left === "stay" ? { status: "canceled" } : make(() => saveAgain(left));
    },
    () => ({ status: "canceled" }),
  );
}

/**
 * What happens to the open site before another replaces it or the window closes (1.8): the
 * renderer saves its last changes, then its home page is pictured for the start screen's Recent
 * list (#1175). A failed or hung capture never stops the switch; changes that can't be saved, an
 * open dialog's, or a publish under way do, if the person says so (#3018, #3244, #3178).
 */
export function createSiteSwitch(options: SiteSwitchOptions) {
  const timeoutMs = options.captureTimeoutMs ?? CAPTURE_TIMEOUT_MS;
  const queue = createOpenQueue();
  const captureInTime = async (): Promise<Uint8Array | undefined> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const givenUp = new AbortController();
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        givenUp.abort();
        resolve(undefined);
      }, timeoutMs);
    });
    try {
      return await Promise.race([options.capture(givenUp.signal), late]);
    } finally {
      clearTimeout(timer);
    }
  };
  /**
   * Pictures the open site for Recent, its last changes saved; nothing without an open site. Nor
   * during a publish at stake (#3178): the question comes at once, and a publish that fails meanwhile
   * can't lose its notice to a window that then closes unasked. The next close takes the picture.
   */
  const takePicture = async (): Promise<void> => {
    const path = options.currentPath();
    if (path === undefined || options.publishing()) return;
    try {
      const jpeg = await captureInTime();
      if (jpeg !== undefined) {
        await options.recent.saveThumbnail(path, jpeg);
      }
    } catch {
      // The thumbnail is a nicety; the Recent list shows the site without one.
    }
  };
  /**
   * Saves the open site's last changes, and asks if they can't be, if an open dialog has some, or if
   * it's still being published, but for what's `agreed` already. With `picture`, it's pictured in between, once its changes are
   * saved: after the answer nothing may hold the site up, as a publish would go on meanwhile (#3178).
   */
  const saveOrAsk = async ({ agreed = NOTHING, picture = false }): Promise<LeaveAnswer> => {
    // The save would wait behind a version being read, and could run out of time (#2751).
    options.readers.stopReadingVersions();
    const { save, dialog } = await options.requestFlush();
    const unsaved = save === "not-saved";
    // No picture of a site left unsaved: it would show changes the file lacks. Nor with a dialog's
    // changes (#3244): the question comes at once.
    if (picture && !unsaved && !dialog) await takePicture();
    let asked = false;
    const choice = await options.question.ask({
      unsaved,
      dialog,
      agreed,
      // The window's notice that a site is opening hides under the question (#1788), and shows
      // again only if one still is.
      onAsk: () => {
        asked = true;
        options.tellWindow?.(projectEvents.askingUnsaved);
      },
    });
    if (choice === "stay") {
      // A site double-clicked again, say, while the question was up.
      queue.dropWaiting();
      // The question has gone, and any dialog it came up over hasn't (#3162).
      options.tellWindow?.(projectEvents.asking);
      return "stay";
    }
    if (asked) options.tellWindow?.(projectEvents.chosen);
    if (choice.has("unsaved")) return "left-unsaved";
    return choice.size === 0 ? "go" : { agreed: choice };
  };
  /**
   * Whether leaving could cost anything: a site is open, or the start screen is up, where New Site
   * or Start a Site may be part-way through (#3244). One still loading has neither.
   */
  const somethingToLose = () => options.currentPath() !== undefined || options.answers();
  /** Saves the open site, pictures it, and asks if it should; only asks without an open site. */
  const leaveSite = async (): Promise<LeaveAnswer> =>
    somethingToLose() ? saveOrAsk({ picture: true }) : "go";
  /**
   * Saves the open site once more, just before a new site that took a while to make takes its
   * place (#2751): `left` is what `leaveSite` answered before, and only a site it saved is saved
   * again, so nobody is asked twice about what they chose to lose.
   */
  const saveAgain = async (left: LeaveAnswer): Promise<LeaveAnswer> => {
    if (left === "left-unsaved" || left === "stay" || !somethingToLose()) return left;
    return saveOrAsk({ agreed: left === "go" ? NOTHING : left.agreed });
  };
  /** How many pages the editor's window has started loading: the one it shows, by number. */
  let page = 0;
  const forPage = async <R extends ProjectResult>(work: () => Promise<R>): Promise<R> => {
    const asking = page;
    const result = await work();
    if (page !== asking) options.pageReplaced(result);
    return result;
  };
  return {
    leaveSite,
    takePicture,
    /** What it hears of the editor's page: see `forPage`. */
    page: {
      loading: () => {
        page += 1;
      },
    } satisfies PageEvents,
    /**
     * What every switch of site in main takes (#1778): the open site saved first, and one queue,
     * so a site handed over, the renderer's opens and a version's open as a new site never open
     * over each other; and what tells the window a file is chosen, or that main asks again (#1788).
     */
    switches: {
      beforeSwitch: leaveSite,
      saveAgain,
      readers: options.readers,
      queue,
      chosen: () => options.tellWindow?.(projectEvents.chosen),
      asking: () => options.tellWindow?.(projectEvents.asking),
      /**
       * Opens or makes a site for the page that asked (#3162), its dialogs included. A page that
       * goes meanwhile, as one does when a site is handed over with the Save dialog still up, never
       * hears the answer: `pageReplaced` does, so the window never goes on showing another site.
       */
      forPage,
    },
  };
}
