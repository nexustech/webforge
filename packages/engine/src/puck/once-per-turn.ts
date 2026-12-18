/**
 * `run`, once a turn however often it's asked for (#1975): in a microtask, after the turn's own
 * changes, as a drag or an undo changes the page often in one turn. The engine's follows of the
 * page's heading and joined Header, and the selected element's bar placing itself, use it.
 */
export function oncePerTurn(run: () => void): () => void {
  let due = false;
  return () => {
    if (due) return;
    due = true;
    queueMicrotask(() => {
      due = false;
      run();
    });
  };
}
