import { type CommandHost, madeUpRecord } from "@webforge/commands";
import type {
  CanvasEngine,
  EngineEditKind,
  HistoryCommand,
  Unsubscribe,
  Viewport,
} from "@webforge/engine";
import {
  COALESCE_WINDOW_MS,
  type CommitOptions,
  createHistoryManager,
  type HistoryEntry,
  type HistoryManager,
  type ReadonlyStore,
  type Recipe,
  type RunOptions,
  syncDraft,
} from "@webforge/history";
import { t } from "@webforge/i18n";
import type { PageDoc, PageEntry, PageId, SiteDoc } from "@webforge/model";
import { emitter } from "@webforge/model/emitter";
import { type ComponentLibrary, catalogueOf } from "@webforge/site-components";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import { createStore } from "zustand/vanilla";
import { localDay } from "../../shared/local-day.js";
import { applyPatch, clearEditedIn, markedPlaceOf, placeOf } from "./apply-patch.js";
import { disposers } from "./disposers.js";
import { labelFor } from "./labels.js";
import { markMadeUpWords } from "./made-up-words.js";
import { datePages } from "./page-updated.js";
import {
  createSelectionStore,
  type EditorSelection,
  withSelected,
  withToggled,
} from "./selection.js";
import { canvasLayout, designLabel, syncCanvasLayout } from "./shared-layout.js";
import { createWrittenCode, type WrittenCodeRecord } from "./written-code.js";

export type { EditorSelection } from "./selection.js";

/** What kind of change an entry records; 1.11's Undo toasts pick the ones they announce. */
export type EditKind = EngineEditKind;

/**
 * How a step asks for its Undo toast (`EditOptions.announce`): not at all, with its label (`true`),
 * in its own words, or in its own words in place of the toast with the same `id`, still showing or
 * not: one notice for a run of changes to one thing (Theme Studio's look for Button, M1).
 *
 * `unasked`: a change made without the question D7 would have asked, as the person chose (#2543).
 * Its notice stays longer, and closes as soon as another step comes after it, so its Undo never
 * undoes a later change too.
 */
export type Announcement =
  | boolean
  | string
  | { readonly message: string; readonly id: string; readonly unasked?: true };

/** Called for each new history entry (not for edits that merge into the current one). */
type EntryListener = (
  entry: HistoryEntry<EditorSelection>,
  kind: EditKind,
  /**
   * Whether the edit asked for its Undo toast, whatever its kind (`EditOptions.announce`): `true`,
   * or the toast's own words, with the toast it replaces.
   */
  announced: Announcement,
  /**
   * What the site was before a step that takes something away (a delete, or `EditOptions.takesAway`),
   * to find the links it leaves behind (#2873); undefined for every other step.
   */
  before: SiteDoc | undefined,
) => void;

/** Called with a piece of the site's code as it was, and as the owner wrote it (#649). */
type CodeListener = (before: string, after: string) => void;

/**
 * A gesture in progress, such as a slider drag: its updates show live and become one undo step on
 * `commit`; `cancel` (or Esc) puts the document back as it was (U2).
 */
export type Gesture = {
  readonly active: boolean;
  update(recipe: Recipe<SiteDoc>): void;
  commit(options?: CommitOptions<EditorSelection>): void;
  cancel(): void;
};

/**
 * Options of {@link EditorSession.edit}: the history's, and `apply` to show `selectionAfter` now
 * (the element the change made or moved), as undo and redo will show it again.
 */
type EditOptions = RunOptions<EditorSelection> & {
  readonly apply?: boolean;
  /**
   * Shows the step's Undo toast, as a delete does (1.11): a change made for the person by a button
   * that doesn't say beforehand what it will do, such as Site Check's *Fix* (#1164), or one that
   * changes every page without asking first, as a theme's colour does (LF-15). `true` says the
   * step's label; a string says that instead ("Brand colour changed on 6 pages"), and with an
   * `id`, in place of that toast ("Changed every Button on your site (12)", M1).
   */
  readonly announce?: Announcement;
  /**
   * The step takes something a link can go to off the website, though it deletes nothing: Don't
   * publish, a page made a draft (#2873). The links it leaves behind are said as a delete's are.
   */
  readonly takesAway?: true;
};

/**
 * Everything one open site needs: its history (which owns the document) and the UI store. The UI
 * store is read-only to the rest of the editor: the selection, the page and the device view change
 * through {@link EditorSession.select}, {@link EditorSession.showPage},
 * {@link EditorSession.setViewport} and `edit`'s `apply`, which never show a page the site doesn't
 * have (R9).
 */
export type EditorSession = {
  readonly history: HistoryManager<SiteDoc, EditorSelection>;
  readonly ui: ReadonlyStore<EditorSelection>;
  /**
   * The site's components, which change with the site (#2158): Webforge's own, and a site's own
   * once its file can hold them (ADR 0028). Set only when the list is another, so each change is
   * one to follow.
   */
  readonly components: ReadonlyStore<ComponentLibrary>;
  /**
   * {@link components}' list as it is now. Read it when called, or follow `components`; never
   * keep it, as it can change while the site is open (#2158).
   */
  readonly library: ComponentLibrary;
  /** {@link library}'s components as data (`catalogueOf`), for what reads the catalogue (#2158). */
  catalogue(): Catalogue;
  /**
   * The starting words an AI said it made up in the site's own components it wrote (#2169), while
   * the site is open: whoever places one, those words are examples to check.
   */
  readonly madeUp: CommandHost["madeUp"];
  /** Which of the site's own components an AI wrote while it's open, and what each was before. */
  readonly writtenCode: WrittenCodeRecord;
  /** Changes the document as one labelled undo step and tells {@link onEntryAdded} listeners. */
  edit(kind: EditKind, label: string, recipe: Recipe<SiteDoc>, options?: EditOptions): void;
  /** Starts a gesture. A gesture still open from before is committed first. */
  begin(kind: EditKind, label: string): Gesture;
  /** Cancels the gesture in progress; false if there is none. */
  cancelGesture(): boolean;
  onEntryAdded(listener: EntryListener): Unsubscribe;
  /**
   * Announces the next step made in this task as `announce` says, given its label, in place of its
   * own: for a change whose question was skipped (#2543), which its caller makes as the question
   * would have let it. Dropped at the end of the task if no step came, so it never names a later,
   * unrelated change.
   */
  announceNext(announce: (label: string) => Announcement): void;
  /**
   * Says the owner wrote `after` in place of `before` in a piece of the site's code (#649): a
   * Custom Code element's code, a part of Settings' Custom Code or its allowed addresses, each
   * written in its own field. Only those fields call it, never a command that copies, pastes,
   * shows or restores code, so only what the owner writes here can become trusted.
   */
  codeWritten(before: string, after: string): void;
  /** Calls `listener` whenever {@link codeWritten} is. */
  onCodeWritten(listener: CodeListener): Unsubscribe;
  /** Shows another page, with nothing selected; not an undo step (U6). */
  showPage(pageId: PageId): void;
  /** Selects `nodeId` (or nothing) alone, on the page shown; not an undo step (U6). */
  select(nodeId: string | null): void;
  /** Selects the elements `ids`, the first the one shown, as *Select similar* does (1.31, 1.35). */
  selectElements(ids: readonly string[]): void;
  /** Adds element `id` to the selection, or takes it out (Ctrl/Cmd- or Shift-click, 1.31). */
  toggleSelected(id: string): void;
  /**
   * Shows a whole selection again (the page, the elements, the view), if its page is still there,
   * as what an action leaves selected; not an undo step (U6).
   */
  restoreSelection(selection: EditorSelection): void;
  /** Shows the canvas as `viewport` would (F-ED-4); not an undo step (U6). */
  setViewport(viewport: Viewport): void;
  /**
   * Ends the canvas's edit in progress (typing, while its grace period runs), so what comes next
   * acts on what the person sees. Does nothing without a canvas.
   */
  flush(): void;
  /**
   * Holds changes from outside the person's own (AI apps', F-AI-1) while a dialog changes the site
   * live, so its steps are all its own (*Style this ‹kind›…*, 3.13a). Returns the release.
   */
  hold(): () => void;
  /** Whether something holds outside changes ({@link hold}). */
  held(): boolean;
  /** How the canvas ends its edit in progress on {@link flush} ({@link connectEngine}). */
  onFlush(flush: () => void): Unsubscribe;
  /**
   * Gives Undo first to `take`, which holds changes that aren't a step yet (Theme Studio's, in the
   * field in use). It undoes them and returns true, or returns false with none to undo.
   */
  onUndo(take: () => boolean): Unsubscribe;
  /** Whether something took the Undo ({@link onUndo}), so the history has none to run. */
  takeUndo(): boolean;
  /**
   * Settles once the rich text being typed on the canvas has all reached the document, so a save
   * that follows keeps the last keystrokes the editor held back (#2430). At once without a canvas.
   */
  sendHeldText(): Promise<void>;
  /** How the canvas sends its held rich text on {@link sendHeldText} ({@link connectEngine}). */
  onSendHeldText(send: () => Promise<void>): Unsubscribe;
};

/**
 * The key that a text-editing session on the canvas (typing in one field of one element) records
 * its steps under, so they merge into one step when it ends (D1).
 */
export function textSessionKey(pageId: PageId, nodeId: string, field: string): string {
  return `text:${pageId}:${nodeId}:${field}`;
}

/**
 * Whether a text-editing session on the canvas is open (D1): its step still takes what is typed,
 * until the person selects something else.
 */
export function textSessionOpen(history: Pick<HistoryManager<SiteDoc, unknown>, "state">): boolean {
  const { entries, cursor } = history.state.getState();
  return entries[cursor - 1]?.coalesceKey?.startsWith("text:") === true;
}

/** The page the editor shows. */
export function currentPage(session: Pick<EditorSession, "history" | "ui">): PageEntry | undefined {
  return session.history.document.getState().pages[session.ui.getState().pageId];
}

/**
 * The site's list of components, from the site (#2158): the same list for a site whose components
 * haven't changed, so a list that changes is another list.
 */
export type ComponentListFor = (site: SiteDoc) => ComponentLibrary;

/**
 * Creates the history and UI store for `site`, showing `pageId` (the home page by default). Undo
 * restores the page, selection and device view in the UI store (U3). `listFor` gives the site's
 * components, asked again with each change to the document (#2158).
 */
export function createEditorSession(
  listFor: ComponentListFor,
  site: SiteDoc,
  pageId: PageId = site.homePageId,
  /** Today, as a page's last-changed date is written (3.15); injectable for tests. */
  today: () => string = () => localDay(),
): EditorSession {
  const ui = createSelectionStore({ pageId, nodeId: null, viewport: "desktop" });
  const history = createHistoryManager<SiteDoc, EditorSelection>({
    initial: site,
    selection: { get: () => ui.getState(), restore: (selection) => ui.setState(selection, true) },
    // Each change to a page dates it, in its own step (the sitemap's lastmod, 3.15).
    finish: datePages(today),
  });
  const components = createStore<ComponentLibrary>()(() => listFor(site));
  // Asked again with each change to the site, an undo's too, and set only when it's another list.
  history.document.subscribe((next) => {
    const list = listFor(next);
    if (list !== components.getState()) components.setState(list, true);
  });
  const listeners = new Set<EntryListener>();
  const codeListeners = new Set<CodeListener>();
  const currentEntry = () => {
    const { entries, cursor } = history.state.getState();
    return entries[cursor - 1];
  };
  /** What announces the next step instead of its own words ({@link EditorSession.announceNext}). */
  let next: { readonly announce: (label: string) => Announcement } | undefined;
  /**
   * Runs `change` and reports the entry it added, if any. Only an edit takes what `next` announces:
   * a gesture it ends first is a step of its own (#2543). `siteBefore` goes with the report.
   */
  const reporting = (
    kind: EditKind,
    change: () => void,
    announced: Announcement = false,
    takesNext = false,
    siteBefore?: SiteDoc,
  ) => {
    const before = currentEntry();
    change();
    const entry = currentEntry();
    if (entry !== undefined && entry.id !== before?.id) {
      const taken = takesNext ? next : undefined;
      if (taken !== undefined) next = undefined;
      const announcement = taken === undefined ? announced : taken.announce(entry.label);
      for (const listener of listeners) listener(entry, kind, announcement, siteBefore);
    }
  };
  /**
   * Shows `next`, if its page is one the site has: the one way the UI store changes.
   */
  const setSelection = (next: EditorSelection) => {
    if (history.document.getState().pages[next.pageId] !== undefined) ui.setState(next, true);
  };
  /** `selection` with no other selected elements (1.31), left as it is when it has none. */
  const alone = (selection: EditorSelection): EditorSelection =>
    (selection.others ?? []).length > 0 ? { ...selection, others: [] } : selection;
  let gesture: Gesture | null = null;
  /** How the canvas, once there is one, ends its edit in progress. */
  const flushes = emitter();
  const flushCanvas = () => {
    flushes.emit();
  };
  /** Each connected canvas's way to send its held rich text ({@link EditorSession.sendHeldText}). */
  const textSenders = new Set<() => Promise<void>>();
  /** What Undo asks before the history ({@link EditorSession.onUndo}). */
  const undoTakers = new Set<() => boolean>();
  /** What holds outside changes, each released once ({@link EditorSession.hold}). */
  const holds = new Set<object>();
  /** A canvas edit or another gesture can't wait for a gesture to end: it ends it as it is. */
  const commitGesture = () => {
    if (gesture?.active === true) {
      gesture.commit();
    }
  };
  return {
    history,
    ui,
    components,
    get library() {
      return components.getState();
    },
    catalogue: () => catalogueOf(components.getState()),
    madeUp: madeUpRecord(),
    writtenCode: createWrittenCode(),
    edit(kind, label, recipe, options) {
      commitGesture();
      const { apply, announce, takesAway, ...runOptions } = options ?? {};
      const before =
        kind === "remove" || takesAway === true ? history.document.getState() : undefined;
      reporting(
        kind,
        () => history.run(label, recipe, runOptions),
        announce ?? false,
        true,
        before,
      );
      if (apply === true && runOptions.selectionAfter !== undefined) {
        setSelection(runOptions.selectionAfter);
      }
    },
    begin(kind, label) {
      commitGesture();
      const transaction = history.begin(label);
      const started: Gesture = {
        get active() {
          return transaction.active;
        },
        update: (recipe) => transaction.update(recipe),
        commit: (options) => reporting(kind, () => transaction.commit(options)),
        cancel: () => transaction.cancel(),
      };
      gesture = started;
      return started;
    },
    cancelGesture() {
      if (gesture?.active !== true) {
        return false;
      }
      gesture.cancel();
      return true;
    },
    onEntryAdded(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    announceNext(announce) {
      const armed = { announce };
      next = armed;
      setTimeout(() => {
        if (next === armed) next = undefined;
      }, 0);
    },
    codeWritten(before, after) {
      if (before === after) return;
      for (const listener of codeListeners) listener(before, after);
    },
    onCodeWritten(listener) {
      codeListeners.add(listener);
      return () => {
        codeListeners.delete(listener);
      };
    },
    showPage(next) {
      if (next !== ui.getState().pageId)
        setSelection({ ...alone(ui.getState()), pageId: next, nodeId: null });
    },
    select(nodeId) {
      // Selecting one element alone also ends a multi-selection (1.31).
      const { nodeId: shown, others = [] } = ui.getState();
      if (nodeId !== shown || others.length > 0) setSelection({ ...alone(ui.getState()), nodeId });
    },
    selectElements(ids) {
      setSelection(withSelected(ui.getState(), ids));
    },
    toggleSelected(id) {
      setSelection(withToggled(ui.getState(), id));
    },
    restoreSelection(selection) {
      setSelection(selection);
    },
    setViewport(viewport) {
      if (viewport !== ui.getState().viewport) setSelection({ ...ui.getState(), viewport });
    },
    flush: flushCanvas,
    hold() {
      const hold = {};
      holds.add(hold);
      return () => {
        holds.delete(hold);
      };
    },
    held: () => holds.size > 0,
    onFlush(flush) {
      return flushes.add(flush);
    },
    onUndo(take) {
      undoTakers.add(take);
      return () => {
        undoTakers.delete(take);
      };
    },
    takeUndo: () => [...undoTakers].some((take) => take()),
    async sendHeldText() {
      await Promise.all([...textSenders].map((send) => send()));
    },
    onSendHeldText(send) {
      textSenders.add(send);
      return () => {
        textSenders.delete(send);
      };
    },
  };
}

/**
 * Runs a history command from the keyboard or the toolbar. Returns true if it did something with
 * it (undo and redo always count; Esc only when it cancelled a gesture). Undo in the middle of a
 * gesture undoes the gesture itself.
 */
export function runHistoryCommand(session: EditorSession, command: HistoryCommand): boolean {
  switch (command) {
    case "undo":
      if (!session.takeUndo() && !session.cancelGesture()) {
        session.history.undo();
      }
      return true;
    case "redo":
      session.history.redo();
      return true;
    case "cancel":
      return session.cancelGesture();
  }
}

/**
 * How long a text session stays open after the selection moves away. Puck saves rich text with a
 * debounce of up to 200 ms, so its last keystrokes can arrive after the click that ends the
 * session; they still belong to it (ADR 0004).
 */
export const TEXT_SESSION_GRACE_MS = 300;

/**
 * A pause in typing on the canvas that starts a new undo chunk of the text session, as long as the
 * history's coalescing window. Timed by the keystrokes (the engine's `typingPauseMs`), as Puck's
 * text can arrive much later than it was typed on a busy computer (#307).
 */
export const TYPING_PAUSE_MS = COALESCE_WINDOW_MS;

/** A canvas engine connected to an {@link EditorSession}; see {@link connectEngine}. */
export type EngineConnection = {
  /** Ends a text session whose grace period is still running, before undo, redo or a jump. */
  flush(): void;
  disconnect(): void;
};

/**
 * Connects a mounted canvas engine to the session:
 * - canvas edits become labelled history entries; typing in one text field is one session (D1),
 *   undoable chunk by chunk while it lasts and as one step once the user selects something else;
 * - document changes (undo, redo, jumps) and restored selections go back to the canvas.
 */
export function connectEngine(engine: CanvasEngine, session: EditorSession): EngineConnection {
  const { history, ui } = session;
  let textSession: string | null = null;
  let pendingEnd: ReturnType<typeof setTimeout> | null = null;
  /** True while the engine loads another page: its selection reset is not the user's. */
  let loading = false;

  const endTextSession = () => {
    if (pendingEnd !== null) {
      clearTimeout(pendingEnd);
      pendingEnd = null;
    }
    if (textSession !== null) {
      history.endSession(textSession);
      textSession = null;
    }
  };

  const flush = () => {
    if (pendingEnd !== null) {
      endTextSession();
    }
  };

  const pageDoc = (site: SiteDoc, pageId: PageId): PageDoc | undefined => site.pages[pageId]?.doc;

  /**
   * Saves waiting for the engine's held rich text ({@link EditorSession.sendHeldText}). A canvas
   * that goes meanwhile drops what its engine holds back, so its disconnect lets them go ahead.
   */
  const sending = new Set<() => void>();
  const sendHeldText = () =>
    new Promise<void>((resolve) => {
      const sent = () => {
        sending.delete(sent);
        resolve();
      };
      sending.add(sent);
      engine.whenTextSent(sent);
    });

  const unsubscribers = disposers(
    session.onFlush(() => flush()),
    session.onSendHeldText(sendHeldText),
    () => {
      for (const sent of [...sending]) sent();
    },
    engine.onUserEdit((edit) => {
      const { pageId, viewport } = ui.getState();
      const page = pageDoc(history.document.getState(), pageId);
      if (page === undefined) {
        return;
      }
      const key =
        edit.kind === "text" && edit.nodeId !== null && edit.field !== null
          ? textSessionKey(pageId, edit.nodeId, edit.field)
          : null;
      // Typing chunked by the user's own pauses, whenever the edit arrives. One with no keystrokes
      // of its own (the rest of what was typed, or text put in from a menu) continues an open
      // session's chunk: when edits arrive says nothing about pauses (#307).
      const continues = key !== null && key === textSession;
      const pause = key === null ? undefined : (edit.typingPauseMs ?? (continues ? 0 : undefined));
      if (key !== textSession) {
        endTextSession();
      }
      if (pause !== undefined && pause > TYPING_PAUSE_MS) history.breakCoalescing();
      const { patch, sharedSection, copyOf } = edit;
      // A text marked as an example, edited, is the person's own: its mark goes in the same step
      // (#1228, WN-3), wherever the edit is written from, a list item's as its list is edited. One
      // the assistant rewrote isn't the person's own, so it keeps its mark (#3122).
      const marked =
        edit.nodeId === null || edit.field === null || edit.rewritten === true
          ? undefined
          : markedPlaceOf(history.document.getState(), pageId, edit.nodeId, edit.field);
      // An edit inside a copy, or another copy placed (F-ED-23): named by its shared section.
      const sharedOf = sharedSection?.id ?? copyOf;
      const sharedName =
        sharedOf === undefined
          ? undefined
          : history.document.getState().sharedSections[sharedOf]?.name;
      // An edit inside a Blog's design (6.10a): named by the Blog, as every post shows it.
      const design =
        edit.shared === true
          ? designLabel(history.document.getState(), pageId, edit.nodeId ?? edit.selection)
          : undefined;
      session.edit(
        edit.kind,
        design !== undefined
          ? design
          : sharedName === undefined
            ? labelFor(edit, session.library, page, history.document.getState().sharedSections)
            : copyOf === undefined
              ? t("history.editedSharedSection", { name: sharedName })
              : t("history.addedSharedCopy", { name: sharedName }),
        (draft) => {
          const write = () => {
            if (sharedSection !== undefined) {
              // Inside a linked copy (F-ED-23): its shared section, which every copy shows.
              const entry = draft.sharedSections[sharedSection.id];
              if (entry !== undefined) syncDraft(entry.section, sharedSection.section);
              return;
            }
            if (edit.shared === true && edit.layout !== undefined) {
              // The shared Header or Footer (F-ED-7): the site's layout, which every page shows; on a
              // post, the Blog's design too, which every post shows (6.10a).
              syncCanvasLayout(draft, history.document.getState(), pageId, edit.layout, syncDraft);
              return;
            }
            const target = draft.pages[pageId];
            // A one-field edit is written directly; anything else is compared with the whole page.
            if (
              target !== undefined &&
              (patch === undefined ||
                !applyPatch(target.doc, page, patch, { keepsMarks: edit.rewritten === true }))
            ) {
              syncDraft(target.doc, edit.page);
            }
          };
          write();
          // After it's written: a whole tree copied from the canvas brings the mark back with it.
          if (marked !== undefined && edit.field !== null) {
            clearEditedIn(draft, marked, edit.field);
          }
          // One dropped from the Add panel shows its starting words, as a click there does (#2169).
          if (edit.kind === "insert" && edit.nodeId !== null) {
            const placed = placeOf(draft, pageId, edit.nodeId)?.node;
            if (placed !== undefined) markMadeUpWords(session, placed);
          }
        },
        {
          // A text edit shows its own element, even when it arrives after the user clicked away.
          selectionAfter: { pageId, viewport, nodeId: key === null ? edit.selection : edit.nodeId },
          ...(key === null ? {} : { coalesceKey: key }),
          ...(pause === undefined ? {} : { coalesceWindowMs: Number.POSITIVE_INFINITY }),
        },
      );
      textSession = key;
    }),
    engine.onSelectionChange((nodeId, adding) => {
      if (loading) {
        return;
      }
      if (textSession !== null && pendingEnd === null) {
        pendingEnd = setTimeout(endTextSession, TEXT_SESSION_GRACE_MS);
      }
      // Ctrl/Cmd- or Shift-click: one more selected element, or one fewer (1.31).
      if (adding && nodeId !== null) session.toggleSelected(nodeId);
      else session.select(nodeId);
    }),
    // A device view chosen on the canvas; not a history step (U6).
    engine.onViewportChange((viewport) => session.setViewport(viewport)),
    engine.onHistoryCommand((command) => {
      flush();
      return runHistoryCommand(session, command);
    }),
    // Undo restores the document before the selection, so this shows the change on the page the
    // canvas has; a change on another page arrives with the page switch below.
    history.document.subscribe((site) => {
      // The site's components first (#2158), as the page may have components only they have: the
      // session's own listener has the new list by now. The engine draws nothing for the same one.
      engine.setLibrary(session.library);
      const page = pageDoc(site, ui.getState().pageId);
      if (page !== undefined) {
        // With the shared Header and Footer: undoing an edit of one shows on every page (F-ED-7).
        engine.applyChange({
          page,
          layout: canvasLayout(site, ui.getState().pageId),
          shared: site.sharedSections,
        });
      }
    }),
    ui.subscribe((state, previous) => {
      if (state.pageId !== previous.pageId) {
        // Leaving the page ends its text session; when undo shows another page, just after the
        // history has finished changing, which can't be changed again from inside it (#238).
        const leaving = textSession;
        if (!history.isChanging()) {
          endTextSession();
        } else if (leaving !== null) {
          queueMicrotask(() => {
            if (textSession === leaving) endTextSession();
          });
        }
        const site = history.document.getState();
        const page = pageDoc(site, state.pageId);
        if (page !== undefined) {
          loading = true;
          try {
            engine.loadPage(page, canvasLayout(site, state.pageId), site.sharedSections);
          } finally {
            loading = false;
          }
        }
      }
      if (state.viewport !== previous.viewport) {
        engine.setViewport(state.viewport);
      }
      engine.select(state.nodeId);
      if (state.others !== previous.others) engine.showSelected(state.others ?? []);
    }),
  );

  return {
    flush,
    disconnect: () => {
      endTextSession();
      unsubscribers.dispose();
    },
  };
}
