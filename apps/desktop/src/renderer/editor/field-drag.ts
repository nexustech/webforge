import type { CanvasEngine, FieldDrag, Unsubscribe } from "@webforge/engine";
import { sameJson } from "@webforge/model";
import { acceptsFieldValue } from "@webforge/site-components";
import type { EditorSession, Gesture } from "./editor-session.js";
import { fieldTarget } from "./field-target.js";
import { breakpointOf, withValueAt } from "./responsive-value.js";

/**
 * Records drags of field values on the canvas (1.32), such as the spacing handles, in the history.
 * Each drag is one step, shown live as it goes, written where the Edit panel writes the same change
 * (the page, the shared Header or Footer, a linked copy's shared section) and labelled as the Edit
 * panel labels it: "Changed Hero padding", "Changed Heading margin on Mobile". A cancelled drag
 * (Esc), or one let go at the value it started from, leaves no step. `flush` ends a canvas text session first.
 */
export function connectFieldDrags(
  engine: CanvasEngine,
  session: EditorSession,
  flush: () => void,
): Unsubscribe {
  let open: (FieldWrite & { readonly drag: FieldDrag }) | null = null;

  const start = (drag: FieldDrag) => {
    // A drag that never ended (its grips went) is dropped, not kept half made.
    if (open?.gesture.active === true) open.gesture.cancel();
    open = null;
    const write = openFieldWrite(session, drag.nodeId, drag.field, flush);
    if (write !== undefined) open = { drag, ...write };
  };

  return engine.onFieldDrag((drag) => {
    if (drag.phase === "start") {
      start(drag);
      return;
    }
    const run = open;
    if (
      run === null ||
      run.drag.nodeId !== drag.nodeId ||
      run.drag.field !== drag.field ||
      !run.gesture.active
    ) {
      return;
    }
    // Let go where it started: nothing changed, so no step.
    if (
      drag.phase === "cancel" ||
      (drag.phase === "commit" && sameJson(drag.value, run.drag.value))
    ) {
      open = null;
      run.gesture.cancel();
      return;
    }
    run.set(drag.value);
    if (drag.phase === "commit") {
      open = null;
      run.commit();
    }
  });
}

/** One change to one field of one element, as a step: its value as it goes, then its commit. */
type FieldWrite = {
  readonly gesture: Gesture;
  readonly set: (value: unknown) => void;
  readonly commit: () => void;
};

/**
 * Begins a step that sets field `fieldName` of element `nodeId` for the device the canvas shows,
 * where the Edit panel writes the same change and labelled as it labels it ("Changed Hero padding",
 * "… on Mobile"). Nothing for an element or field that isn't there. `flush` ends a canvas text
 * session first. A drag and the spacing grips' picker (#1830) both write through it.
 */
function openFieldWrite(
  session: EditorSession,
  nodeId: string,
  fieldName: string,
  flush: () => void,
): FieldWrite | undefined {
  const { pageId, viewport } = session.ui.getState();
  const target = fieldTarget(session.history.document.getState(), session.library, pageId, nodeId);
  const field = target?.component.fields[fieldName];
  if (target === undefined || field === undefined) {
    return undefined;
  }
  flush();
  const breakpoint = breakpointOf(viewport);
  const gesture = session.begin("props", target.labelOf(fieldName, field, breakpoint));
  return {
    gesture,
    set: (value) => {
      // Only a value the field takes, for the device shown (#667).
      if (!acceptsFieldValue(field, value, { responsive: false })) return;
      gesture.update(
        target.recipe(fieldName, (stored) =>
          field.responsive === true ? withValueAt(stored, breakpoint, value) : value,
        ),
      );
    },
    commit: () => gesture.commit({ selectionAfter: { pageId, viewport, nodeId } }),
  };
}

/**
 * Sets field `fieldName` of element `nodeId` to `value` for the device the canvas shows, as one
 * step labelled as a drag's (the spacing grips' picker, #1830). Nothing when `value` is the one it
 * replaces, `before`, or a value the field doesn't take.
 */
export function writeFieldValue(
  session: EditorSession,
  change: {
    readonly nodeId: string;
    readonly field: string;
    readonly before: unknown;
    readonly value: unknown;
  },
  flush: () => void,
): void {
  if (sameJson(change.before, change.value)) return;
  const write = openFieldWrite(session, change.nodeId, change.field, flush);
  if (write === undefined) return;
  write.set(change.value);
  write.commit();
}
