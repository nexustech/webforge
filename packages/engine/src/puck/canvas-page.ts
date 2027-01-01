import type { AppState, PuckAction } from "@puckeditor/core";
import {
  copyHolding,
  type NodeDoc,
  nodeIdInShared,
  type PageDoc,
  type SharedCopyNode,
  sameJson,
} from "@webforge/model";
import { emitter } from "@webforge/model/emitter";
import { type ComponentLibrary, overfillsSlots } from "@webforge/site-components";
import type { EngineEdit, Unsubscribe } from "../canvas-engine.js";
import type { CanvasSelection } from "./canvas-selection.js";
import type { CanvasSync } from "./canvas-sync.js";
import { preserveCaret, refocusRichText } from "./caret.js";
import { copyDrop, planCopyDrop } from "./copy-drop.js";
import type { DeferredCommands } from "./deferred-commands.js";
import type { DragKeys, Drop } from "./drag-copies.js";
import { editFromAction, selectedNodeId, toPageDoc } from "./edit-from-action.js";
import { type EditorRevisions, remountStale } from "./editor-revisions.js";
import { EMPTY_PAGE, type PuckHandle, toPuckData } from "./engine-support.js";
import { pageActions, type SlotsOf } from "./page-actions.js";
import { type CanvasDocs, type RoutedEdit, routeEdit, routeLinkedCopy } from "./route-edit.js";
import { composePage, EMPTY_LAYOUT, sameOrder } from "./shared-layout.js";
import { focusedRichTextId } from "./stale-rich-text.js";
import { findNode } from "./tree.js";
import type { TypingPauses } from "./typing-pauses.js";
import type { UsedRewrites } from "./used-rewrites.js";

/** What {@link createCanvasPage} works with. */
export type CanvasPageOptions = {
  /** Which page Puck shows, and whose change is under way. */
  readonly sync: CanvasSync;
  /** Puck, once it is ready. */
  readonly puck: PuckHandle;
  /** Sends an action to Puck (see `CanvasSync.apply`). */
  readonly dispatch: (action: PuckAction) => void;
  /** The library the canvas was mounted with, once it is. */
  readonly library: () => ComponentLibrary | null;
  /** The names of a component type's slot fields. */
  readonly slotsOf: SlotsOf;
  readonly selection: CanvasSelection;
  /** Undo or Redo waiting for an edit to be recorded (see `deferredCommands`). */
  readonly commands: Pick<DeferredCommands, "edited">;
  /** The pauses in typing, which split typing into undo steps (#307). */
  readonly pauses: Pick<TypingPauses, "take">;
  /** The assistant's rewrite just used, whose edit is still to come (#3122). */
  readonly rewrites: Pick<UsedRewrites, "take">;
  /** The keys held while dragging on the canvas: Ctrl or Cmd copies (see `drag-copies.ts`). */
  readonly dragKeys: DragKeys;
  /** Which rich-text editors to make again (see `remountStale`). */
  readonly editorRevisions: EditorRevisions;
  /** The canvas iframe's document, once Puck has created it. */
  readonly frameDocument: () => Document | null;
  /** Called with the docs each time they change, from the app or from Puck. */
  readonly onDocs?: (docs: CanvasDocs) => void;
};

/**
 * The page, shared Header and Footer (F-ED-7) and shared sections (F-ED-23) as the app and Puck
 * both see them (R8, ADR 0004): the app's changes shown in Puck as the fewest actions, and Puck's
 * actions reported as the app's edits, routed to where they belong (see `routeEdit`).
 */
export type CanvasPage = {
  /**
   * The page, layout and shared sections as the app last gave them (`load`, `apply`) or as Puck
   * last reported them. Kept as the app's own objects, so its next change can be recognised.
   */
  docs(): CanvasDocs;
  /** The page as Puck shows it: the Header and Footer around the page's content. */
  composed(): PageDoc;
  /** Sends the whole page to Puck, unless Puck isn't ready yet (the Bridge sends it once it is). */
  show(): void;
  /** Puck's `onAction`: its action reported to the app as an edit, if it is one. */
  handleAction(action: PuckAction, next: AppState, prev: AppState): void;
  /** Shows a page the app opened, with nothing selected. */
  load(docs: CanvasDocs): void;
  /** Shows the app's change (an undo, a redo, an edit from a panel), keeping the selection. */
  apply(docs: CanvasDocs): void;
  /** Calls `cb` with each edit Puck made, as the document store will take it over. */
  onEdit(cb: (edit: EngineEdit) => void): Unsubscribe;
};

/**
 * Whether to check each echo (see {@link checkEcho}): in development and test builds, never in the
 * app as it ships, where it would compare the whole page on every keystroke.
 */
const CHECK_ECHOES = import.meta.env.DEV;

/** Whether the element `id` has the same marks as examples in both pages (or is in neither). */
const sameMarks = (shown: PageDoc, wanted: PageDoc, id: string): boolean =>
  sameJson(findNode(shown, id)?.props.examples, findNode(wanted, id)?.props.examples);

/** `docs` without the marks as examples of the element `ids` name: editing its text clears one (#1228). */
const withoutMarksOf = (ids: readonly (string | null)[], docs: unknown): unknown =>
  JSON.parse(
    JSON.stringify(docs, (_, value) =>
      typeof value === "object" && value !== null && "examples" in value && ids.includes(value.id)
        ? { ...value, examples: undefined }
        : value,
    ),
  );

/**
 * Throws unless `next`, the docs the app handed back while an edit was being reported, are `shown`,
 * the docs that edit left the canvas with: the app must take an edit over unchanged and at once
 * (`CanvasEngine.onUserEdit`, A24), as the canvas shows nothing new for its echo, but for the marks
 * of `edited`, the element it edited, which an edit clears (see `putBack`): one in a linked copy in
 * its shared section, where it has an id of its own (#3120). Names no content.
 */
function checkEcho(shown: CanvasDocs, next: CanvasDocs, edited: string | null): void {
  const copy = edited === null ? undefined : copyHolding(shown.page.content, edited);
  const ids = [
    edited,
    ...(edited === null || copy === undefined ? [] : [nodeIdInShared(copy.props.id, edited)]),
  ];
  const differs = (["page", "layout", "shared"] as const).filter(
    (part) => !sameJson(withoutMarksOf(ids, shown[part]), withoutMarksOf(ids, next[part])),
  );
  if (differs.length > 0) {
    // pieces: a developer's error, in English, never shown in the app
    throw new Error(
      `The app changed an edit as it took it over (${differs.join(", ")}): the canvas no longer shows the document (A24).`,
    );
  }
}

/** A new {@link CanvasPage}, showing an empty page until the app loads one. */
export function createCanvasPage(options: CanvasPageOptions): CanvasPage {
  const {
    sync,
    puck,
    dispatch,
    library,
    slotsOf,
    selection,
    commands,
    pauses,
    rewrites,
    dragKeys,
  } = options;
  let docs: CanvasDocs = { page: EMPTY_PAGE, layout: EMPTY_LAYOUT, shared: {} };
  const edits = emitter<EngineEdit>();
  /** The element of the edit last reported, for {@link checkEcho}. */
  let reporting: string | null = null;
  const composed = () => composePage(docs.page, docs.layout, docs.shared);
  const setDocs = (next: CanvasDocs) => {
    docs = next;
    options.onDocs?.(next);
  };

  const show = () => {
    if (puck() !== null) {
      dispatch({ type: "setData", data: () => toPuckData(composed()), recordHistory: false });
      sync.shown();
    }
  };

  /** Sends `actions` to Puck, kept out of its own history. */
  const dispatchAll = (actions: readonly PuckAction[]) => {
    for (const action of actions) dispatch({ ...action, recordHistory: false });
  };

  /**
   * Puts Puck's view back in step with the docs, from `shown`, what Puck shows now: the Header and
   * Footer in their places, the page's content between them (F-ED-7). With `whenOutOfOrder`, only
   * if their top-level order differs, or the edit of `edited` cleared its marks as examples, which
   * Puck would go on showing, and give back with the page's next edit (#3062). Runs after Puck's own
   * update, where a dispatch would be lost.
   */
  const putBack = (shown: PageDoc, whenOutOfOrder = false, edited: string | null = null) => {
    queueMicrotask(() => {
      const wanted = composed();
      const inStep = () =>
        sameOrder(shown, wanted) && (edited === null || sameMarks(shown, wanted, edited));
      if (puck() === null || (whenOutOfOrder && inStep())) return;
      const actions = pageActions(shown, wanted, slotsOf);
      if (actions === null) {
        show();
      } else {
        dispatchAll(actions);
      }
    });
  };

  /** Reports `edit` to the app, as the document store will take it over. */
  const emitEdit = (edit: EngineEdit) => {
    reporting = edit.nodeId;
    sync.report(() => {
      const typingPauseMs = edit.kind === "text" ? pauses.take() : undefined;
      edits.emit({
        ...edit,
        ...(typingPauseMs === undefined ? {} : { typingPauseMs }),
        ...(rewrites.take(edit) ? { rewritten: true } : {}),
      });
    });
  };

  /**
   * Takes over `routed`, where an edit goes (see `routeEdit`): the docs with it, the edit reported to
   * the app, and Puck's view put back in step from `shown`. Returns what the edit selects.
   */
  const follow = (routed: RoutedEdit, shown: PageDoc): string | null => {
    setDocs(routed.next);
    if (routed.emit !== undefined) emitEdit(routed.emit);
    putBack(shown, routed.putBack === "whenOutOfOrder", routed.emit?.nodeId);
    return routed.emit?.selection ?? null;
  };

  /**
   * Whether `next`, a page Puck made from `before` by adding or moving elements, holds more in a
   * slot than it may (a Columns' four columns): such a drop is refused, nothing changed.
   */
  const overfills = (components: ComponentLibrary, next: PageDoc, before: PageDoc) =>
    overfillsSlots(components, before.content, next.content);

  /** Reports an edit Puck made to the page as the canvas shows it (see `routeEdit`). */
  const reportEdit = (edit: EngineEdit, action: PuckAction, prev: AppState) =>
    follow(routeEdit(edit, action, prev, docs), edit.page);

  /** Another linked copy of `copy`'s section where a drag of it dropped (see `routeLinkedCopy`). */
  const placeLinkedCopy = (copy: NodeDoc & SharedCopyNode, drop: Drop, shown: PageDoc) =>
    follow(routeLinkedCopy(copy, drop, docs), shown);

  /**
   * Selects `id`, the copy a drop just made, once Puck's view is put back in step. Puck selects
   * the place of what it moved, which is again the element above the copy where it went down past
   * its neighbours (#2809).
   */
  const selectCopy = (id: string | null) => {
    if (id === null) return;
    queueMicrotask(() => {
      selection.report(id);
      selection.show();
    });
  };

  /**
   * Carries out a drop with Ctrl or Cmd held (see `planCopyDrop`), once Puck has moved what was
   * dragged (`next`): its view put right, the original back and the copy shown and selected, and
   * the copy reported as one step.
   */
  const copyOnDrop = (
    action: PuckAction,
    drop: Drop,
    next: AppState,
    prev: AppState,
    linked: boolean,
  ) => {
    if (puck() === null || library() === null) return;
    const shown = toPageDoc(next.data);
    const components = library();
    const plan = planCopyDrop(drop, linked, prev, docs);
    if (
      plan.kind === "refuse" ||
      (plan.kind === "copy" &&
        components !== null &&
        overfills(components, plan.after, toPageDoc(prev.data)))
    ) {
      putBack(shown);
      return;
    }
    if (plan.kind === "linked") {
      selectCopy(placeLinkedCopy(plan.copy, drop, shown));
    } else {
      const actions = pageActions(shown, plan.after, slotsOf);
      if (actions === null) {
        dispatch({ type: "setData", data: () => toPuckData(plan.after), recordHistory: false });
      } else {
        dispatchAll(actions);
      }
      selectCopy(reportEdit(plan.edit, action, prev));
    }
    commands.edited();
  };

  return {
    docs: () => docs,
    composed,
    show,

    handleAction: (action, next, prev) =>
      sync.handleAction(() => {
        // The echo of Webforge's own dispatch: Puck shows what the app has already.
        if (sync.isEcho()) return;
        const components = library();
        const copying = components === null ? null : copyDrop(action, prev, dragKeys);
        if (copying !== null) {
          // Made once Puck has finished its own update, where a dispatch would be lost.
          const { drop, linked } = copying;
          queueMicrotask(() => copyOnDrop(action, drop, next, prev, linked));
          return;
        }
        if (
          components !== null &&
          (action.type === "insert" || action.type === "move" || action.type === "duplicate") &&
          overfills(components, toPageDoc(next.data), toPageDoc(prev.data))
        ) {
          putBack(toPageDoc(next.data));
          return;
        }
        if (components !== null) {
          const edit = editFromAction(action, next, prev, components);
          if (edit !== null) {
            reportEdit(edit, action, prev);
            // An Undo or Redo was waiting for this edit: it runs now, outside Puck's own update.
            commands.edited();
          }
        }
        // After the edit, so the history records the selection from before it. Not while a drag
        // is under way: Puck lets go of the selection as one starts, and the app showing that
        // (the shared Footer's banner going) would move the canvas under the pointer (#1336). The
        // drop selects what it placed, which is reported then.
        if (next.ui.isDragging !== true) selection.report(selectedNodeId(next));
      }),

    load(next) {
      setDocs(next);
      sync.changed();
      options.editorRevisions.counts.clear();
      selection.report(null);
      show();
      selection.show();
    },

    apply(next) {
      if (sync.isReporting()) {
        // The document store just took over the edit Puck reported: same content, nothing to show.
        if (CHECK_ECHOES) checkEcho(docs, next, reporting);
        setDocs(next);
        return;
      }
      if (next.page === docs.page && next.layout === docs.layout && next.shared === docs.shared) {
        return;
      }
      const frameDocument = options.frameDocument();
      const before = composed();
      const after = composePage(next.page, next.layout, next.shared);
      const components = library();
      // The rich-text editor being typed in, if this change remounts it (Undo while typing).
      const refocus =
        components === null
          ? null
          : remountStale(
              options.editorRevisions,
              components,
              before,
              after,
              focusedRichTextId(frameDocument),
            );
      // Only what changed, unless Puck shows an older page or the change is too big to translate.
      const actions =
        puck() !== null && sync.isShown() ? pageActions(before, after, slotsOf) : null;
      setDocs(next);
      sync.changed();
      preserveCaret(frameDocument);
      if (refocus !== null) refocusRichText(frameDocument, refocus);
      if (actions === null) {
        show();
      } else {
        dispatchAll(actions);
        sync.shown();
      }
      // Puck selects by position; keep the same element selected, or none if it is gone.
      selection.keepIn(after);
      selection.show();
    },

    onEdit: edits.add,
  };
}
