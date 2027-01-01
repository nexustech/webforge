import { toast } from "@webforge/editor-ui";
import { codeSetsMargins } from "@webforge/site-components";
import { connectCanvasView } from "../shell/canvas-view.js";
import { followLayoutLock } from "../shell/preferences-store.js";
import type { Area, EditorContext } from "./areas.js";
import { deleteSelected, duplicateSelected, moveSelected } from "./bulk-layers.js";
import { type BulkCanvasAction, registerCanvasCommands } from "./canvas-commands.js";
import { createCanvasPointer } from "./canvas-pointer.js";
import { tellCanvasOutdated } from "./canvas-styles-notice.js";
import { disposers } from "./disposers.js";
import { registerElementCommands } from "./element-commands.js";
import { connectFieldDrags } from "./field-drag.js";
import { provide } from "./services.js";
import { connectSiteCss, createSiteCssStatus } from "./site-css.js";
import {
  CanvasPointer,
  CanvasStylesStatus,
  CanvasView,
  LayerRenaming,
  OwnDrawings,
} from "./window-services.js";

// The editor's own areas (2.20, B1): what it registers around the canvas besides the other areas'.

/**
 * The site's CSS in the canvas, compiled again as the theme changes, and whether it has failed for
 * good, for the cover over the canvas (#2595), and for a notice once it shows older styles, or what
 * the site's own components drew before the last changes (#3162).
 */
export const siteCssArea: Area<EditorContext> = {
  id: "siteCss",
  provides: [provide(CanvasStylesStatus, () => createSiteCssStatus())],
  uses: [OwnDrawings],
  register: ({ engine, session, compileCss, use }) => {
    const status = use(CanvasStylesStatus);
    return disposers(
      tellCanvasOutdated(status, use(OwnDrawings)),
      engine.whileMounted(({ engine: canvas }) =>
        connectSiteCss(canvas, session, compileCss, status, use(OwnDrawings)),
      ),
    ).dispose;
  },
};

/**
 * The site's own `custom.css` in the canvas, after its CSS, as it changes (F-ED-15, 6.8), and
 * whether any of its code sets margins (#2809).
 */
export const customCssArea: Area<EditorContext> = {
  id: "customCss",
  register: ({ engine, session }) =>
    engine.whileMounted(({ engine: canvas }) => {
      const codeOf = () => session.history.document.getState().code;
      let shown = codeOf();
      canvas.setCustomCss(shown.css);
      canvas.setOwnMargins(codeSetsMargins(shown));
      return session.history.document.subscribe(() => {
        const code = codeOf();
        if (code === shown) return;
        const { css } = shown;
        shown = code;
        if (code.css !== css) canvas.setCustomCss(code.css);
        canvas.setOwnMargins(codeSetsMargins(code));
      });
    }),
};

/**
 * Keyboard actions on the selected element (1.12), in the Edit menu and the command box; their
 * shortcuts also work while the canvas iframe has focus.
 */
export const canvasCommandsArea: Area<EditorContext> = {
  id: "canvasCommands",
  register: ({ engine, session, commands, preferences }) =>
    engine.whileMounted(({ engine: canvas, connection }) => {
      // While several elements are selected, the canvas's edits act on all of them (1.31).
      const bulk = (action: BulkCanvasAction) => {
        const { refused } =
          action === "delete"
            ? deleteSelected(session)
            : action === "duplicate"
              ? duplicateSelected(session)
              : moveSelected(session, action === "moveUp" ? "up" : "down");
        if (refused !== undefined) toast(refused);
      };
      const canvasCommands = registerCanvasCommands(commands, {
        engine: canvas,
        beforeAction: connection.flush,
        bulk,
      });
      canvasCommands.setHasSelection(session.ui.getState().nodeId !== null);
      const stopLock = followLayoutLock(preferences, canvasCommands.setLayoutLocked);
      const stopSelection = session.ui.subscribe((ui) => {
        // Several selected elements (1.31): the edits that act on one are off until they act on all.
        canvasCommands.setHasSelection(ui.nodeId !== null);
        canvasCommands.setSeveral((ui.others ?? []).length > 0);
      });
      return () => {
        stopSelection();
        stopLock();
        canvasCommands.remove();
      };
    }),
};

/** Hide or show (Mod + /), and the chip's Hide and Edit on an image (1.30). */
export const elementCommandsArea: Area<EditorContext> = {
  id: "elementCommands",
  uses: [LayerRenaming],
  register: ({ engine, session, commands, preferences, dialogs, use }) =>
    engine.whileMounted(({ engine: canvas, connection }) => {
      const elementCommands = registerElementCommands(commands, session, {
        engine: canvas,
        beforeAction: connection.flush,
        pickImage: dialogs.pickImage,
        rename: (layer) => use(LayerRenaming).open(layer),
        notify: (message) => toast(message),
      });
      const stopLock = followLayoutLock(preferences, elementCommands.setLayoutLocked);
      return () => {
        stopLock();
        elementCommands.remove();
      };
    }),
};

/** Drags of the spacing handles (1.32), one step each, as the Edit panel makes them. */
export const fieldDragsArea: Area<EditorContext> = {
  id: "fieldDrags",
  register: ({ engine, session }) =>
    engine.whileMounted(({ engine: canvas, connection }) =>
      connectFieldDrags(canvas, session, connection.flush),
    ),
};

/**
 * What a panel points at on the canvas (SP-8, SP-10): an element Layers outlines, a drop point. Made
 * here, as the editor's canvas shows it, and connected to each engine as it mounts (#2006).
 */
export const canvasPointerArea: Area<EditorContext> = {
  id: "canvasPointer",
  provides: [provide(CanvasPointer, () => createCanvasPointer())],
  register: ({ engine, use }) =>
    engine.whileMounted(({ engine: canvas }) => use(CanvasPointer).connect(canvas)),
};

/**
 * The canvas toolbar's zoom and size readout (1.15), kept in step with each engine as it mounts:
 * its zoom, and its size as the device shown changes (#2006).
 */
export const canvasViewArea: Area<EditorContext> = {
  id: "canvasView",
  uses: [CanvasView],
  register: ({ engine, session, use }) =>
    engine.whileMounted(({ engine: canvas }) =>
      connectCanvasView(canvas, use(CanvasView), {
        // The same changes the session shows the engine (`engine.setViewport`).
        onViewport: (listener) =>
          session.ui.subscribe((state, previous) => {
            if (state.viewport !== previous.viewport) listener();
          }),
      }),
    ),
};
