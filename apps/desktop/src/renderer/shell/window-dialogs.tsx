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
  /**
   * `"top"` for a question that must sit above any other dialog, whenever either registered (the
   * site-wide question over Theme Studio, #2007): drawn after the others. Otherwise drawn in the
   * order registered.
   */
  readonly layer?: "top";
};

/** The window's dialogs that areas register (2.3b): App draws each once, with {@link WindowDialogs}. */
export type WindowDialogRegistry = Registry<WindowDialog>;

/** Creates an empty registry. */
export function createWindowDialogs(): WindowDialogRegistry {
  return createRegistry<WindowDialog>("dialog");
}

/**
 * Draws every dialog registered in `registry`, once each (App), each inside its own error boundary
 * (#1320): an error in one shows in its place, and the editor keeps working. Those on the `"top"`
 * layer are drawn last, so they sit above the others.
 */
export function WindowDialogs({ registry }: { readonly registry: WindowDialogRegistry }) {
  const registered = useSyncExternalStore(registry.subscribe, registry.list, registry.list);
  const dialogs = [
    ...registered.filter((dialog) => dialog.layer !== "top"),
    ...registered.filter((dialog) => dialog.layer === "top"),
  ];
  return dialogs.map(({ id, component: Dialog, close }) => (
    <DialogErrorBoundary key={id} close={close}>
      <Dialog />
    </DialogErrorBoundary>
  ));
}
