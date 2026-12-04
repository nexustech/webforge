/** What {@link startGripDrag} needs: the grip pressed, the press, and what to do as it moves and ends. */
export type GripDragOptions = {
  /** The grip the person pressed, which takes the pointer until the drag ends. */
  readonly grip: HTMLElement;
  /** The press that starts the drag. */
  readonly pointerId: number;
  /** The canvas's window: Esc is heard there and in the editor's window around it. */
  readonly frame: Window;
  /** Each move of the pointer while the drag goes on. */
  readonly onMove: (moved: PointerEvent) => void;
  /** The pointer let go: the drag's value stays. Called once its listeners are gone. */
  readonly onCommit: () => void;
  /**
   * The drag cancelled, by Esc, by the browser (`pointercancel`) or by the function this returns:
   * the value goes back. Called once its listeners are gone.
   */
  readonly onCancel: () => void;
  /**
   * A press let go without a drag, for a grip that does something else on a click (the spacing
   * grips' picker, #1830): moves within {@link CLICK_SLOP} of `at`, where the press was, are a
   * click's, not the drag's, and a release before the pointer leaves them calls `onClick` in place
   * of `onCommit`. Without it, every move is the drag's.
   */
  readonly click?: {
    readonly at: { readonly x: number; readonly y: number };
    readonly onClick: () => void;
  };
};

/** How far a press may move, in CSS pixels, and still be a click: a hand's tremor, not a drag. */
export const CLICK_SLOP = 4;

/**
 * Starts dragging a grip on the canvas (2.16, 2.17): a spacing or width handle. The grip takes the
 * pointer; each move goes to `onMove`; letting go commits, and Esc (with Shift or Ctrl held too)
 * or the browser cancels. Esc is heard before anything else, in the canvas and the editor around
 * it, wherever the focus is, and nothing else sees it. Returns what cancels the drag, for a grip
 * that goes away mid-drag: it leaves no listeners behind.
 */
export function startGripDrag(options: GripDragOptions): () => void {
  const { grip, pointerId, frame, onMove, onCommit, onCancel, click } = options;
  // Whether the pointer has left the click's slop: until then, a release is a click.
  let dragging = click === undefined;
  const move = (moved: PointerEvent) => {
    if (!dragging && click !== undefined) {
      const away = Math.hypot(moved.clientX - click.at.x, moved.clientY - click.at.y);
      if (away <= CLICK_SLOP) return;
      dragging = true;
    }
    onMove(moved);
  };
  const windows = [frame, frame.parent].filter(
    (each, index, all): each is Window => each !== null && all.indexOf(each) === index,
  );
  let done = false;
  const stop = (): boolean => {
    if (done) return false;
    done = true;
    grip.removeEventListener("pointermove", move);
    grip.removeEventListener("pointerup", end);
    grip.removeEventListener("pointercancel", cancel);
    for (const each of windows) each.removeEventListener("keydown", onKey, true);
    if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
    return true;
  };
  function end() {
    if (!stop()) return;
    if (dragging || click === undefined) onCommit();
    else click.onClick();
  }
  function cancel() {
    if (stop()) onCancel();
  }
  function onKey(pressed: KeyboardEvent) {
    if (pressed.key !== "Escape") return;
    pressed.preventDefault();
    pressed.stopImmediatePropagation();
    cancel();
  }
  grip.setPointerCapture(pointerId);
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", cancel);
  for (const each of windows) each.addEventListener("keydown", onKey, true);
  return cancel;
}
