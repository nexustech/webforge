import { type ConfirmDialogProps, toast } from "@webforge/editor-ui";
import { plural, t } from "@webforge/i18n";
import { useSyncExternalStore } from "react";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import type { Announcement, EditorSession } from "./editor-session.js";
import { UNASKED_TOAST_DURATION_MS, UNDO_TOAST_DURATION_MS } from "./undo-toasts.js";

/**
 * How long *{appName} won't ask…* stays: it's shown before the notice of the change its question
 * asked about, which stacks in front of it, so it outlasts the longest such notice by a delete's
 * notice, and is read in front once that one has gone (#2543).
 */
export const ASK_FIRST_OFF_DURATION_MS = UNASKED_TOAST_DURATION_MS + UNDO_TOAST_DURATION_MS;

/** The id of a skipped question's notice: a second one replaces the first (#2543). */
const SKIPPED_NOTICE_ID = "skipped-question";

/**
 * A skipped question with nothing to say beyond its step's label, chosen on purpose: Restore, whose
 * label says it all (#2543). Every other one has a reach line.
 */
export const LABEL_ONLY: unique symbol = Symbol("label-only");

/**
 * How far a change made without its question reached (#2543): its question's own line, in the past
 * and from the same numbers ("6 pages of your site changed"), or {@link LABEL_ONLY}.
 */
export type Reach = string | typeof LABEL_ONLY;

/** A site-wide question's reach, from the pages it said would change. */
function pagesChanged(pages: number): string {
  return plural("confirm.siteWide.changed", pages);
}

/**
 * What the notice of a change made without its question says (#2543): its step's own label, then
 * how far it reached; Undo is the notice's button.
 */
function skippedNotice(label: string, reach: Reach): string {
  return reach === LABEL_ONLY ? label : t("confirm.siteWide.done", { label, reach });
}

/**
 * How a change made without its question announces its step (#2543): {@link skippedNotice}'s
 * words, with Undo, longer than a delete's notice, in place of the one before it.
 */
export function skippedAnnouncement(label: string, reach: Reach): Announcement {
  return { message: skippedNotice(label, reach), id: SKIPPED_NOTICE_ID, unasked: true };
}

/**
 * The person's *Ask before changes that reach beyond this page* (D7, #2543), as the questions it
 * covers read it: the site-wide question, Media's Delete for an image in use, Delete Blog and
 * Restore Version. One for the window.
 */
export type AskFirst = {
  /** Whether to ask: on unless the person turned it off, read as each question comes. */
  asks(): boolean;
  /** Calls `listener` when the person changes it, in Settings or with a question's tick. */
  subscribe(listener: () => void): () => void;
  /**
   * The question was skipped: the next step made in this task, its change, is announced with
   * Undo, saying how far it reached (`reach`).
   */
  skip(reach: Reach): void;
  /** A covered question's *Don't ask me again*: ticked and confirmed, it turns the preference off. */
  readonly dontAskAgain: NonNullable<ConfirmDialogProps["dontAskAgain"]>;
};

/** The window's {@link AskFirst}, from the person's `preferences`, announcing on `session`. */
export function askFirstFor(
  preferences: Pick<PreferencesStore, "getState" | "change" | "subscribe">,
  session: Pick<EditorSession, "announceNext">,
  notify: (message: string, duration: number) => void = (message, duration) => {
    toast(message, { duration });
  },
): AskFirst {
  return {
    asks: () => preferences.getState().preferences.askFirst,
    subscribe: (listener) => preferences.subscribe(listener),
    skip(reach) {
      session.announceNext((label) => skippedAnnouncement(label, reach));
    },
    dontAskAgain: {
      label: t("confirm.dontAskAgain"),
      onConfirmed() {
        preferences.change({ askFirst: false });
        // Where it's turned back on: the change this question asked about has its own notice.
        notify(t("confirm.askFirstOff"), ASK_FIRST_OFF_DURATION_MS);
      },
    },
  };
}

/**
 * Whether a covered control asks first, kept current as the person changes it: its label ends in
 * "…" only while it does (T8).
 */
export function useAsksFirst(askFirst: Pick<AskFirst, "asks" | "subscribe">): boolean {
  return useSyncExternalStore(askFirst.subscribe, askFirst.asks, askFirst.asks);
}

/**
 * Says what each question `confirm` skips would have (#2543), through `askFirst`. Returns what
 * stops it.
 */
export function announceSkipped(
  confirm: Pick<SiteWideConfirm, "onSkipped">,
  askFirst: Pick<AskFirst, "skip">,
): () => void {
  return confirm.onSkipped((action) => {
    askFirst.skip(pagesChanged(action.affectedPages));
  });
}
