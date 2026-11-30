import { t } from "@webforge/i18n";
import { useSyncExternalStore } from "react";
import type { ProjectResult } from "../../shared/ipc-contract.js";
import { openFailureMessage } from "../../shared/open-failure.js";
import { reportFailure } from "../log.js";

/**
 * Whether a site is being opened or made, and what had the focus when it started (#1745). One for
 * the window: every way in goes through {@link openSiteWith} (the start screen's cards and Open…,
 * the title bar's New and Open, the File menu, Ctrl+O, Search Commands), so while one site opens,
 * nothing else does.
 */
let opening: { readonly from: Element | null } | undefined;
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
): Promise<string | undefined> {
  if (opening !== undefined) return undefined;
  // Where the focus was, to give it back: none where there's no page, as in main's tests.
  setOpening({ from: typeof document === "undefined" ? null : document.activeElement });
  let result: ProjectResult;
  try {
    result = await request();
  } catch (error) {
    reportFailure("site.open", error);
    end();
    return t("site.openFailed.unknown");
  }
  if (result.status === "opened") {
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
