// The editor's selectors (#1978), each written once: `editor.ts` builds a spec's view of the editor
// from them, and the helpers that find its parts themselves (`canvas-click.ts`, `drag.ts` and the
// rest) take them from here too, so a renamed panel or canvas class is one edit. They're apart from
// `editor.ts`, which imports `canvas-click.ts`, so those helpers can import them without a cycle.

/** The canvas's area in the editor, round its frame: where its scroll and its toolbar live. */
export const CANVAS_AREA = ".editor__canvas";
/** The canvas's frame, which holds the page being edited. */
export const CANVAS_FRAME = `${CANVAS_AREA} iframe`;
/** What covers the canvas until it shows the site styled (`CanvasCover`). */
export const CANVAS_COVER = `${CANVAS_AREA}-cover`;
/** A step of the Undo History panel. */
export const UNDO_STEP = ".undo-history__step";
/** The left panels' region: Add, Pages, Layers, Media… */
export const LEFT_PANELS = "Left panels";
/** The right panels' region: Edit, Site, Theme… */
export const RIGHT_PANELS = "Right panels";
