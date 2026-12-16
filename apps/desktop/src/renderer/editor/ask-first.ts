import { type ConfirmDialogProps, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useSyncExternalStore } from "react";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import type { Announcement, EditorSession } from "./editor-session.js";

/** The id of a skipped question's notice: a second one replaces the first (#2543). */
export const SKIPPED_NOTICE_ID = "skipped-question";

/**
 * What the notice of a change made without its question says (#2543): what was done, its step's
 * own label, then how far it reached, as the question would have said it, in the past. A change
 * that reached no other page says its label alone.
 */
export function skippedNotice(label: string, pages: number): string {
  if (pages < 1) return label;
  const reach =
    pages === 1
      ? t("confirm.siteWide.changedOne")
      : t("confirm.siteWide.changedMany", { count: pages });
  return t("confirm.siteWide.done", { label, reach });
}

/**
 * How a change made without its question announces its step (#2543): {@link skippedNotice}'s
 * words, with Undo, longer than a delete's notice, in place of the one before it.
 */
export function skippedAnnouncement(label: string, pages: number): Announcement {
  return { message: skippedNotice(label, pages), id: SKIPPED_NOTICE_ID, unasked: true };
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
   * Undo, saying it reached `pages` other pages.
   */
  skip(pages: number): void;
  /** A covered question's *Don't ask me again*: ticked and confirmed, it turns the preference off. */
  readonly dontAskAgain: NonNullable<ConfirmDialogProps["dontAskAgain"]>;
};

/** The window's {@link AskFirst}, from the person's `preferences`, announcing on `session`. */
export function askFirstFor(
  preferences: Pick<PreferencesStore, "getState" | "change" | "subscribe">,
  session: Pick<EditorSession, "announceNext">,
  notify: (message: string) => void = (message) => {
    toast(message);
  },
): AskFirst {
  return {
    asks: () => preferences.getState().preferences.askFirst,
    subscribe: (listener) => preferences.subscribe(listener),
    skip(pages) {
      session.announceNext((label) => skippedAnnouncement(label, pages));
    },
    dontAskAgain: {
      label: t("confirm.dontAskAgain"),
      onConfirmed() {
        preferences.change({ askFirst: false });
        // Where it's turned back on: the change this question asked about has its own notice.
        notify(t("confirm.askFirstOff"));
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
    askFirst.skip(action.affectedPages);
  });
}
