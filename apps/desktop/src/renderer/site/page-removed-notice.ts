import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type PageEntry, type PageId, shortened } from "@webforge/model";
import type { EditorSession } from "../editor/editor-session.js";
import { NAME_SHOWN } from "../editor/lost-links-notice.js";
import { isCurrent } from "../editor/undo-entry.js";
import { newestUndo, UNASKED_TOAST_DURATION_MS } from "../editor/undo-toasts.js";

/** What the notice needs of the editor session. */
type NoticeSession = Pick<EditorSession, "history" | "flush">;

/** Says Page Settings closed as its `page` went, and whether changes went with it (#3126). */
export type TellPageRemoved = (page: Pick<PageEntry, "id" | "title">, changed: boolean) => void;

/** How many have been shown: each has an id of its own, as Sonner would close a new one with the last. */
let shown = 0;

/** The step that took the page `id` away, if one did: none when it went by an Undo of its adding. */
function stepThatRemoved({ state }: NoticeSession["history"], id: PageId) {
  const { entries, cursor } = state.getState();
  return entries.slice(0, cursor).findLast(({ inverse }) =>
    // The last to change the page whole, as it's gone: its Undo puts the page back.
    inverse.some(
      ({ path: [list, of, ...within] }) => list === "pages" && of === id && within.length === 0,
    ),
  );
}

/**
 * The notice that Page Settings closed, as its page went while it was open (#3126). It comes in front
 * of the step's own notice, so it says as that one does which step it was, and offers its Undo while
 * that's the newest. With changes lost it stays until it's closed, as nothing else says so; otherwise
 * for `duration`. It goes once the page is back. Returns what shows it, and what closes it with its
 * site.
 */
export function pageRemovedNotice(
  session: NoticeSession,
  duration = UNASKED_TOAST_DURATION_MS,
): { readonly tell: TellPageRemoved; readonly dispose: () => void } {
  const { history } = session;
  let close: () => void = () => undefined;
  const tell: TellPageRemoved = (page, changed) => {
    close();
    const id = `page-removed:${++shown}`;
    const step = stepThatRemoved(history, page.id);
    let stopWatching: () => void = () => undefined;
    const show = () => {
      toast(
        step?.label ?? t("pageSettings.pageGone", { page: shortened(page.title, NAME_SHOWN) }),
        {
          ...(changed ? UNTIL_CLOSED : { duration }),
          id,
          description:
            step === undefined
              ? changed && t("pageSettings.notSaved")
              : t(changed ? "pageSettings.closedNotSaved" : "pageSettings.closed"),
          // A long name is cut, so Undo and Close always have their room.
          classNames: { title: "line-clamp-2 break-words" },
          action: step && newestUndo(history, step.id, () => session.flush()),
          onDismiss: () => stopWatching(),
          onAutoClose: () => stopWatching(),
        },
      );
    };
    close = () => {
      stopWatching();
      toast.dismiss(id);
    };
    const stopDocument = history.document.subscribe((site) => {
      if (site.pages[page.id] !== undefined) close();
    });
    let offered = step !== undefined && isCurrent(history, step.id);
    const stopState = history.state.subscribe(() => {
      const offers = step !== undefined && isCurrent(history, step.id);
      if (offers === offered) return;
      offered = offers;
      show();
    });
    stopWatching = () => {
      stopDocument();
      stopState();
    };
    show();
  };
  return { tell, dispose: () => close() };
}
