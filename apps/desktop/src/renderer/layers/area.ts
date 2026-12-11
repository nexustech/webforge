import type { Area, WindowContext } from "../editor/areas.js";
import { createCanvasPointer } from "../editor/canvas-pointer.js";
import { provide } from "../editor/services.js";
import { CanvasPointer } from "../editor/window-services.js";
import { registerLayersPanel } from "./register-layers-panel.js";

/**
 * The Layers panel (2.20, B1). Content mode locks the layout in Layers too (M3). Registered once,
 * so switching modes keeps what the panel shows: its collapsed layers and filter.
 */
export const layersPanelArea: Area<WindowContext> = {
  id: "layersPanel",
  // What Layers points at on the canvas, which the editor connects to the engine it mounts (#2006).
  provides: [provide(CanvasPointer, () => createCanvasPointer())],
  register: ({ panels, session, preferences, use }) =>
    registerLayersPanel(panels, session, { preferences, canvas: use(CanvasPointer) }),
};
