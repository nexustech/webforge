import { t } from "@webforge/i18n";
import type { SiteWideAction, SiteWideConfirm } from "../shell/confirm-site-wide.js";
import type { EditorSession } from "./editor-session.js";

/** The id of a skipped question's notice: a second one replaces the first (#2543). */
export const SKIPPED_NOTICE_ID = "skipped-question";

/**
 * What a skipped question's notice says (#2543): what was done, the step's own label, and how far
 * it reached, as the question would have said it, in the past.
 */
export function skippedNotice(label: string, action: SiteWideAction): string {
  if (action.affectedPages < 1) return label;
  const reach =
    action.affectedPages === 1
      ? t("confirm.siteWide.changedOne")
      : t("confirm.siteWide.changedMany", { count: action.affectedPages });
  return t("confirm.siteWide.done", { label, reach });
}

/**
 * Says what each question `confirm` skips would have (#2543): its change, made at once, is
 * announced with Undo, longer than a delete's notice, in place of any notice before it. Returns what
 * stops it.
 */
export function announceSkipped(
  confirm: Pick<SiteWideConfirm, "onSkipped">,
  session: Pick<EditorSession, "announceNext">,
): () => void {
  return confirm.onSkipped((action) => {
    session.announceNext((label) => ({
      message: skippedNotice(label, action),
      id: SKIPPED_NOTICE_ID,
      unasked: true,
    }));
  });
}
