import { createStore } from "zustand/vanilla";
import type { Area, EditorContext } from "../editor/areas.js";
import type { Layer } from "../editor/layers.js";
import { provide } from "../editor/services.js";
import { LayerRenaming } from "../editor/window-services.js";
import { canvasElementMenuOverlay } from "./CanvasElementMenu.js";

/**
 * The element menu on the canvas (1.35) and its Rename dialog, which F2 opens too: the layer being
 * renamed is a service, so the editor's F2 command asks for it as the menu does (#2006).
 */
export const elementMenuArea: Area<EditorContext> = {
  id: "elementMenu",
  provides: [provide(LayerRenaming, () => createStore<Layer | null>(() => null))],
  register: ({ overlays, use }) =>
    overlays.register({
      id: "elementMenu",
      component: canvasElementMenuOverlay(use(LayerRenaming)),
    }),
};
