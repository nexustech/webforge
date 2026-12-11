import type { CanvasEngine } from "@webforge/engine";
import { type ComponentType, useSyncExternalStore } from "react";
import { DialogErrorBoundary } from "../shell/DialogErrorBoundary.js";
import type { EditorSession } from "./editor-session.js";
import { createRegistry, type Registry } from "./registry.js";

/** What the editor gives each overlay it draws: its canvas engine, while one is mounted, and the session. */
export type EditorOverlayProps = {
  readonly engine: CanvasEngine | null;
  readonly session: EditorSession;
};

/**
 * Something an area draws over or beside the canvas (#2006): the element menu, the link popover,
 * the assistant's rewrite, a dialog the canvas's commands open. Drawn once, by the editor, with
 * the engine as it mounts and goes.
 */
type EditorOverlay = {
  /** Unique: "elementMenu". */
  readonly id: string;
  readonly component: ComponentType<EditorOverlayProps>;
  /**
   * Closes it in its area's state, as its own Cancel does: what its error's message does once
   * closed (#2007), so it's drawn anew, closed. An overlay that keeps its state in itself needs
   * none: drawn anew, it starts closed.
   */
  readonly close?: () => void;
};

/** The overlays the editor's areas register (#2006): the editor draws each with {@link EditorOverlays}. */
export type EditorOverlayRegistry = Registry<EditorOverlay>;

/** Creates an empty registry. */
export function createEditorOverlays(): EditorOverlayRegistry {
  return createRegistry<EditorOverlay>("overlay");
}

/**
 * Draws every overlay registered in `registry`, once each, in the order they were registered, each
 * inside its own error boundary (#2007), as the window's dialogs are (#1320): an error in one says
 * so in a message the person closes, which draws it anew, and the editor keeps working.
 */
export function EditorOverlays({
  registry,
  engine,
  session,
}: { readonly registry: EditorOverlayRegistry } & EditorOverlayProps) {
  const overlays = useSyncExternalStore(registry.subscribe, registry.list, registry.list);
  return overlays.map(({ id, component: Overlay, close }) => (
    // An overlay draws while closed, so one failing however it's drawn would bring its message
    // straight back: once its message is closed, it gives up until the editor is opened again.
    <DialogErrorBoundary key={id} close={close ?? noClose} giveUp>
      <Overlay engine={engine} session={session} />
    </DialogErrorBoundary>
  ));
}

/** An overlay's close when it keeps its state in itself: drawing it anew is enough. */
function noClose(): void {
  // Nothing in its area to close.
}
