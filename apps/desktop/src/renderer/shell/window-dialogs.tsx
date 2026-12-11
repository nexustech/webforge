import { type ComponentType, useSyncExternalStore } from "react";
import { createRegistry, type Registry } from "../editor/registry.js";
import { DialogErrorBoundary } from "./DialogErrorBoundary.js";

/**
 * A dialog an area draws in the window (Theme Studio): drawn once, open or closed by the area's own
 * state, whatever the panels show, so a menu command can open it from anywhere.
 */
type WindowDialog = {
  /** Unique: "themeStudio". */
  readonly id: string;
  readonly component: ComponentType;
  /**
   * Closes it in its area's state, cancelling a question it asks, as its own Cancel or Escape
   * does: what its error's message does once closed (#1320), so its command opens it again.
   */
  readonly close: () => void;
};

/** The window's dialogs that areas register (2.3b): App draws each once, with {@link WindowDialogs}. */
export type WindowDialogRegistry = Registry<WindowDialog>;

/** Creates an empty registry. */
export function createWindowDialogs(): WindowDialogRegistry {
  return createRegistry<WindowDialog>("dialog");
}

/**
 * Draws every dialog registered in `registry`, once each (App), each inside its own error boundary
 * (#1320): an error in one shows in its place, and the editor keeps working.
 */
export function WindowDialogs({ registry }: { readonly registry: WindowDialogRegistry }) {
  const dialogs = useSyncExternalStore(registry.subscribe, registry.list, registry.list);
  return dialogs.map(({ id, component: Dialog, close }) => (
    <DialogErrorBoundary key={id} close={close}>
      <Dialog />
    </DialogErrorBoundary>
  ));
}
