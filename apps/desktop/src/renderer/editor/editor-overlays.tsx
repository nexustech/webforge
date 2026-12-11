import type { CanvasEngine } from "@webforge/engine";
import { type ComponentType, useSyncExternalStore } from "react";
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
export type EditorOverlay = {
  /** Unique: "elementMenu". */
  readonly id: string;
  readonly component: ComponentType<EditorOverlayProps>;
};

/** The overlays the editor's areas register (#2006): the editor draws each with {@link EditorOverlays}. */
export type EditorOverlayRegistry = Registry<EditorOverlay>;

/** Creates an empty registry. */
export function createEditorOverlays(): EditorOverlayRegistry {
  return createRegistry<EditorOverlay>("overlay");
}

/** Draws every overlay registered in `registry`, once each, in the order they were registered. */
export function EditorOverlays({
  registry,
  engine,
  session,
}: { readonly registry: EditorOverlayRegistry } & EditorOverlayProps) {
  const overlays = useSyncExternalStore(registry.subscribe, registry.list, registry.list);
  return overlays.map(({ id, component: Overlay }) => (
    <Overlay key={id} engine={engine} session={session} />
  ));
}
