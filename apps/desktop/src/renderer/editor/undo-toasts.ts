import type { HistoryEntry } from "@webforge/history";
import { t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import type { Announcement, EditKind } from "./editor-session.js";
import { isApplied, isCurrent, type UndoableHistory, undoEntry } from "./undo-entry.js";

/** How long a toast offers Undo before it goes; Undo stays in the title bar and Ctrl/Cmd+Z. */
export const UNDO_TOAST_DURATION_MS = 6_000;

/**
 * How long the notice of a change made without its question stays (#2543): longer, as it says what
 * the question would have, and reaches past the page shown.
 */
export const UNASKED_TOAST_DURATION_MS = 10_000;

/** The kinds of change that announce themselves with an Undo toast (D4: deleting, unconfirmed). */
const ANNOUNCED: ReadonlySet<EditKind> = new Set(["remove"]);

export type ToastId = string | number;

/** Shows and hides toasts: `toast`, `toast.dismiss` and `onToasts` from `@webforge/editor-ui`, or test fakes. */
export type Toasts = {
  show(
    message: string,
    options: {
      readonly duration: number;
      /**
       * Its button; undefined takes away the one the toast it replaces had. A click closes the toast
       * too, unless it prevents the event's default.
       */
      readonly action:
        | {
            readonly label: string;
            readonly onClick: (event?: Pick<Event, "preventDefault">) => void;
          }
        | undefined;
      /** What it says under `message`, in a smaller voice. */
      readonly description?: string;
      readonly closeButton?: boolean;
      readonly classNames?: { readonly title: string };
      /** The toast this one replaces, showing or not: one for a run of changes (M1). */
      readonly id?: string;
      /** Called when the toast goes, however it goes (timeout, close, dismiss). */
      readonly onDismiss: () => void;
      readonly onAutoClose: () => void;
    },
  ): ToastId;
  dismiss(id: ToastId): void;
  /** Whether the person is on the toasts, with the pointer or the focus: their time stops. */
  readonly inUse: () => boolean;
};

/** What the toasts need of an editor session: its history and its new-entry notifications. */
type ToastSession = {
  readonly history: UndoableHistory;
  onEntryAdded(
    listener: (
      entry: Pick<HistoryEntry<unknown>, "id" | "label">,
      kind: EditKind,
      announced: Announcement,
      before: SiteDoc | undefined,
    ) => void,
  ): () => void;
};

/**
 * Shows the notice of the links a step left behind (#2873), titled `title`, if it left any:
 * {@link installStepNotices}'s. Whether it did: such a step gets no other notice.
 */
export type LinksNotice = (
  entry: Pick<HistoryEntry<unknown>, "id">,
  title: string,
  before: SiteDoc,
) => boolean;

/**
 * Shows "Deleted Heading · Undo" after each delete (D4), and after an edit that asks for it, such as
 * Site Check's *Fix* ("Added page “Privacy” · Undo", #1164), in its own words if it gives them
 * ("Brand colour changed on 6 pages · Undo", LF-15), or in place of the toast it names
 * ("Changed every Button on your site (12) · Undo", M1). `flush` ends a text edit in progress
 * first, so Undo acts on what the person sees. A toast closes as soon as its step is undone some
 * other way (Ctrl/Cmd+Z, Undo History), so it never offers an Undo that would do nothing. The
 * notice of a change made without its question (#2543) stays longer, and closes as soon as another
 * step comes after its own, so its Undo never undoes that later change too; so does any other held
 * past its time behind a notice that stays. A step that leaves links
 * behind is `linksNotice`'s (#2873), whether it would have had a toast or not.
 * Returns a function that stops the toasts.
 */
export function installUndoToasts(
  session: ToastSession,
  toasts: Toasts,
  flush: () => void = () => undefined,
  linksNotice: LinksNotice = () => false,
): () => void {
  const watchers = new Set<() => void>();
  /**
   * The toast showing under each name, and what watches its step: replaced, it stops. A name whose
   * toast has gone gets a new id, as one closing keeps its id until it's gone, and Sonner would close
   * the new one with it.
   */
  const named = new Map<string, { readonly id: string; readonly forget: () => void }>();
  /** How many fresh ids have been given, so each is new. */
  let fresh = 0;
  const stopAdded = session.onEntryAdded((entry, kind, announced, before) => {
    const message =
      typeof announced === "string"
        ? announced
        : typeof announced === "object"
          ? announced.message
          : entry.label;
    if (before !== undefined && linksNotice(entry, message, before)) return;
    if (announced === false && !ANNOUNCED.has(kind)) {
      return;
    }
    const replaces = typeof announced === "object" ? announced.id : undefined;
    const unasked = typeof announced === "object" && announced.unasked === true;
    const showing = replaces === undefined ? undefined : named.get(replaces);
    showing?.forget();
    let stopWatching: () => void = () => undefined;
    const forget = () => {
      clearTimeout(timer);
      stopWatching();
      watchers.delete(forget);
      if (replaces !== undefined && named.get(replaces)?.forget === forget) named.delete(replaces);
    };
    const duration = unasked ? UNASKED_TOAST_DURATION_MS : UNDO_TOAST_DURATION_MS;
    let isOverdue = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reuse = replaces === undefined ? undefined : (showing?.id ?? `${replaces}:${++fresh}`);
    const id = toasts.show(message, {
      ...(reuse === undefined ? {} : { id: reuse }),
      duration,
      action: {
        label: t("editor.undo"),
        onClick: () => {
          flush();
          // Text held on the canvas, ended by the click, is a step after the notice's own: its Undo
          // would take that too, so it does nothing. The notice has closed by then.
          if ((unasked || isOverdue) && !isCurrent(session.history, entry.id)) return;
          undoEntry(session.history, entry.id);
        },
      },
      onDismiss: forget,
      onAutoClose: forget,
    });
    const closeUnlessOffered = () => {
      const offered =
        unasked || isOverdue
          ? isCurrent(session.history, entry.id)
          : isApplied(session.history, entry.id);
      if (offered) return;
      forget();
      toasts.dismiss(id);
    };
    stopWatching = session.history.state.subscribe(closeUnlessOffered);
    // Its own time stops behind a notice that stays (#2873), for an hour if that one does, and its
    // Undo would then take back the hour's work. So once its time is over on the clock, it stays only
    // while its step is the newest; never closed while the person is on it, as its time stops then too.
    const onTimeOver = () => {
      isOverdue = !toasts.inUse();
      if (isOverdue) closeUnlessOffered();
      else timer = setTimeout(onTimeOver, duration);
    };
    timer = setTimeout(onTimeOver, duration);
    watchers.add(forget);
    if (replaces !== undefined && reuse !== undefined) named.set(replaces, { id: reuse, forget });
  });
  return () => {
    stopAdded();
    for (const forget of [...watchers]) forget();
  };
}
