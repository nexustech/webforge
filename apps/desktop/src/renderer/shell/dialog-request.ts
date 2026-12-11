import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/**
 * Whether a dialog is open, and what for (#2007): what an area's command, a menu item or another
 * area opens it with, and the dialog follows. `T` is what it's opened with, the layer to rename or
 * the section to name; a dialog that only opens and closes has none (`void`).
 */
export type DialogRequest<T = void> = {
  /** Opens the dialog with `value`, in place of what it was open with. */
  open(value: T): void;
  /** Closes it. */
  close(): void;
  /** What it's open with, `{ value }`, or `null` while it's closed: outside React. */
  current(): { readonly value: T } | null;
  /** What it's open with, as {@link current} says, drawn again as that changes: a hook. */
  useOpen(): { readonly value: T } | null;
  /** Calls `listener` as it opens, closes or is opened with something else. */
  subscribe(listener: () => void): () => void;
};

/** A dialog's request (see {@link DialogRequest}), closed. */
export function createDialogRequest<T = void>(): DialogRequest<T> {
  const state = createStore<{ readonly value: T } | null>(() => null);
  return {
    open: (value) => state.setState({ value }, true),
    close: () => state.setState(null, true),
    current: () => state.getState(),
    useOpen: () => useStore(state),
    subscribe: (listener) => state.subscribe(listener),
  };
}
