import { t } from "@webforge/i18n";
import { useSyncExternalStore } from "react";
import type { ProjectResult } from "../../shared/ipc-contract.js";
import { openFailureMessage } from "../../shared/open-failure.js";
import { reportFailure } from "../log.js";
import { noticeAfterRestart, type StartupNotice } from "./startup-notices.js";

/**
 * Whether a site is being opened or made, and what had the focus when it started (#1745). One for
 * the window: every way in goes through {@link openSiteWith} (the start screen's cards and Open…,
 * the title bar's New and Open, the File menu, Ctrl+O, Search Commands), so while one site opens,
 * nothing else does.
 */
let opening:
  | {
      readonly from: Element | null;
      /** Whether the person is still choosing a file in main's dialog: nothing shows yet. */
      readonly choosing: boolean;
    }
  | undefined;
const listeners = new Set<() => void>();

const setOpening = (value: typeof opening) => {
  opening = value;
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether a site is being opened or made, now (#1745). */
export const isSiteOpening = (): boolean => opening !== undefined;

/** Whether a site is being opened or made, for a screen that waits while it is (#1745). */
export const useSiteOpening = (): boolean =>
  useSyncExternalStore(subscribe, isSiteOpening, isSiteOpening);

/** Whether a site is being opened or made with no dialog of the person's in the way. */
const isShown = () => opening !== undefined && !opening.choosing;

/**
 * Whether the window may say a site is opening (#1745): not while the person is choosing a file
 * in the system's Open or Save dialog, which is theirs, only once they've chosen one.
 */
export const useSiteOpeningShown = (): boolean => useSyncExternalStore(subscribe, isShown, isShown);

/**
 * Main says the person has chosen a file in its dialog (`project:chosen`): from now on the window
 * says the site is opening, after the one delay. Nothing is opening, or it wasn't choosing: nothing.
 */
export function siteChosen(): void {
  if (opening?.choosing === true) setOpening({ ...opening, choosing: false });
}

/**
 * Main asks the person something again (`project:asking`, #1788): Open Site from ZIP's Save
 * dialog, or a damaged site's backups. The window hides its notice until the next
 * {@link siteChosen}, so it never shows under the question. Nothing is opening: nothing.
 */
export function siteAsking(): void {
  if (opening?.choosing === false) setOpening({ ...opening, choosing: true });
}

/** What had the focus when the open that has just failed started, to give it back. */
let failedFrom: Element | null = null;

/**
 * The element that had the focus when the open that has just ended without a site began, once:
 * the start screen gives it back, as it couldn't be focused while the screen waited (#1745).
 */
export function takeFocusBack(): Element | null {
  const from = failedFrom;
  failedFrom = null;
  return from;
}

/**
 * Ends the wait as if the window had started over, for tests and stories, whose `restart` doesn't
 * start it over.
 */
export function endSiteOpening(): void {
  failedFrom = null;
  setOpening(undefined);
}

/**
 * Runs a create or open request (the main process shows the dialog and saves the open site first)
 * and, once another site is open, starts the window over with it: `restart` reloads the renderer,
 * which reads the new site as at start-up. Returns the message to show for a failure, or
 * `undefined` when the site opened, the user cancelled, or another open was already going: that
 * one goes on, and this does nothing (#1745). Once a site has opened, the window waits until it
 * starts over.
 */
export async function openSiteWith(
  request: () => Promise<ProjectResult>,
  restart: () => void = () => window.location.reload(),
  {
    choosing = false,
    notice,
  }: {
    /**
     * Whether main shows a dialog first (New Site, Open, Open Site from ZIP): the window says
     * nothing until {@link siteChosen}, so a cancelled dialog shows nothing at all.
     */
    readonly choosing?: boolean;
    /**
     * The notice the window shows once it has started over with the site (#1740): a site made, or
     * opened from a ZIP. None for a site the person chose to open: they know where it is.
     */
    readonly notice?: StartupNotice | undefined;
  } = {},
): Promise<string | undefined> {
  if (opening !== undefined) return undefined;
  // Where the focus was, to give it back: none where there's no page, as in main's tests.
  setOpening({
    from: typeof document === "undefined" ? null : document.activeElement,
    choosing,
  });
  let result: ProjectResult;
  try {
    result = await request();
  } catch (error) {
    reportFailure("site.open", error);
    end();
    return t("site.openFailed.unknown");
  }
  if (result.status === "opened") {
    if (notice !== undefined) noticeAfterRestart(notice);
    restart();
    return undefined;
  }
  end();
  return result.status === "failed" ? openFailureMessage(result.reason) : undefined;
}

/** Ends an open that didn't open a site, keeping where the focus was to give it back. */
function end() {
  failedFrom = opening?.from ?? null;
  setOpening(undefined);
}
