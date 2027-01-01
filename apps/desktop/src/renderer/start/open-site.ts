import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { emitter } from "@webforge/model/emitter";
import { useSyncExternalStore } from "react";
import type { MadeFile } from "../../shared/ipc/project.js";
import type { ProjectResult } from "../../shared/ipc-contract.js";
import { openFailureMessage } from "../../shared/open-failure.js";
import { reportFailure } from "../log.js";
import { noticeAfterRestart, type StartupNotice } from "./startup-notices.js";

/**
 * What a site being opened or made is waiting for: the person, in a `file` dialog of main's or its
 * question about the open site's `unsaved` changes (#3162), or `main` itself.
 */
export type SiteOpeningWait = "file" | "unsaved" | "main";

/**
 * Whether a site is being opened or made, and what had the focus when it started (#1745). One for
 * the window: every way in goes through {@link openSiteWith} (the start screen's cards and Open…,
 * the File menu, Ctrl+O, Search Commands), so while one site opens,
 * nothing else does.
 */
let opening:
  | {
      readonly from: Element | null;
      readonly wait: SiteOpeningWait;
      /**
       * What it waited for before main's question about unsaved changes, while that's up (#3162): its
       * own site's switch, or a file still, as a site handed over meanwhile asks the same.
       */
      readonly before?: "file" | "main";
      /** Whether the form that asked says so itself (#3162), so the window's notice doesn't. */
      readonly saidByForm: boolean;
    }
  | undefined;
const listeners = emitter();

const setOpening = (value: typeof opening) => {
  opening = value;
  listeners.emit();
};

const subscribe = (listener: () => void) => {
  return listeners.add(listener);
};

/** Whether a site is being opened or made, now (#1745). */
export const isSiteOpening = (): boolean => opening !== undefined;

/** Whether a site is being opened or made, for a screen that waits while it is (#1745). */
export const useSiteOpening = (): boolean =>
  useSyncExternalStore(subscribe, isSiteOpening, isSiteOpening);

const waitsFor = () => opening?.wait;

/** What the site being opened or made is waiting for, if one is (#3162). */
export const useSiteOpeningWait = (): SiteOpeningWait | undefined =>
  useSyncExternalStore(subscribe, waitsFor, waitsFor);

/** Whether the window says a site is being opened or made: no dialog of the person's in the way. */
const isShown = () => opening?.wait === "main" && !opening.saidByForm;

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
  if (opening === undefined || opening.wait === "main") return;
  setOpening({ ...opening, wait: opening.wait === "unsaved" ? beforeQuestion() : "main" });
}

/**
 * Main asks the person something again (`project:asking`, #1788): Open Site from ZIP's Save
 * dialog, or a damaged site's backups. The window hides its notice until the next
 * {@link siteChosen}, so it never shows under the question. Nothing is opening: nothing.
 */
export function siteAsking(): void {
  if (opening?.wait === "main") setOpening({ ...opening, wait: "file" });
  if (opening?.wait === "unsaved") setOpening({ ...opening, wait: beforeQuestion() });
}

/** What the site being opened goes back to waiting for once the question is answered (#3162). */
const beforeQuestion = () => opening?.before ?? "main";

/** The same, for main's question about the open site's unsaved changes (#3162). */
export function siteAskingUnsaved(): void {
  if (opening === undefined || opening.wait === "unsaved") return;
  setOpening({ ...opening, wait: "unsaved", before: opening.wait });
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
 * What came of an open (#3162): `busy`, another was already going, and it goes on; `failed`, with
 * the message to show; `saved`, the new site was made, and the person kept working on the open one
 * (#2751), which a notice has said.
 */
export type OpenOutcome =
  | { readonly status: "opened" | "canceled" | "saved" | "busy" }
  | { readonly status: "failed"; readonly message: string };

/**
 * Runs a create or open request (the main process shows the dialog and saves the open site first)
 * and, once another site is open, starts the window over with it: `restart` reloads the renderer,
 * which reads the new site as at start-up. Answers what came of it, never rejecting: with another
 * open already going, this does nothing (#1745). Once a site has opened, the window waits until it
 * starts over.
 */
export async function openSiteWith(
  request: () => Promise<ProjectResult>,
  restart: () => void = () => window.location.reload(),
  {
    choosing = false,
    saidByForm = false,
    notice,
  }: {
    /**
     * Whether main shows a dialog first (New Site, Open, Open Site from ZIP): the window says
     * nothing until {@link siteChosen}, so a cancelled dialog shows nothing at all.
     */
    readonly choosing?: boolean;
    /** Whether the form that asked stays open and says what it's waiting for itself (#3162). */
    readonly saidByForm?: boolean;
    /**
     * The notice the window shows once it has started over with the site (#1740): a site made, or
     * opened from a ZIP. None for a site the person chose to open: they know where it is.
     */
    readonly notice?: StartupNotice | undefined;
  } = {},
): Promise<OpenOutcome> {
  if (opening !== undefined) return { status: "busy" };
  // Where the focus was, to give it back: none where there's no page, as in main's tests.
  setOpening({
    // A form that stays open keeps its own.
    from: typeof document === "undefined" || saidByForm ? null : document.activeElement,
    wait: choosing ? "file" : "main",
    saidByForm,
  });
  let result: ProjectResult;
  try {
    result = await request();
  } catch (error) {
    // said: site.openFailed.unknown, site.notMade
    reportFailure("site.open", error);
    end();
    // The forms that say it themselves are those that make a site.
    const reason = saidByForm ? "not-made" : "unknown";
    return { status: "failed", message: openFailureMessage({ reason }) };
  }
  if (result.status === "opened") {
    if (notice !== undefined) noticeAfterRestart(notice);
    restart();
    return { status: "opened" };
  }
  end();
  if (result.status === "failed") return { status: "failed", message: openFailureMessage(result) };
  if (result.made === undefined) return { status: "canceled" };
  showSavedNotOpened(result.made);
  return { status: "saved" };
}

/** Says where a new site was saved that isn't open, as the person kept working on another (#2751). */
export function showSavedNotOpened({ fileName: file, folder }: MadeFile): void {
  toast.success(
    folder === ""
      ? t("site.notice.savedNotOpened.titleNoFolder", { file })
      : t("site.notice.savedNotOpened.title", { file, folder }),
    // Nothing else says the site is there: it never opened, so it isn't in the Recent list.
    { description: t("site.notice.savedNotOpened.description"), ...UNTIL_CLOSED },
  );
}

/** Ends an open that didn't open a site, keeping where the focus was to give it back. */
function end() {
  failedFrom = opening?.from ?? null;
  setOpening(undefined);
}
