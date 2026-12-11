import type { Area, WindowContext } from "../editor/areas.js";
import { CanvasPointer } from "../editor/window-services.js";
import { registerLayersPanel } from "./register-layers-panel.js";

/**
 * The Layers panel (2.20, B1). Content mode locks the layout in Layers too (M3). Registered once,
 * so switching modes keeps what the panel shows: its collapsed layers and filter.
 */
export const layersPanelArea: Area<WindowContext> = {
  id: "layersPanel",
  // What Layers points at on the canvas: the editor's canvas areas make and connect it (#2006).
  uses: [CanvasPointer],
  register: ({ panels, session, preferences, use }) =>
    registerLayersPanel(panels, session, { preferences, canvas: use(CanvasPointer) }),
};
