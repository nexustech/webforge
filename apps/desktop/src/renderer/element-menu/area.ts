import type { Area, EditorContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import type { Layer } from "../editor/layers.js";
import { provide } from "../editor/services.js";
import { LayerRenaming } from "../editor/window-services.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import { canvasElementMenuOverlay } from "./CanvasElementMenu.js";

/**
 * The element menu on the canvas (1.35) and its Rename dialog, which F2 opens too: the layer being
 * renamed is a service, so the editor's F2 command asks for it as the menu does (#2006).
 */
export const elementMenuArea: Area<EditorContext> = {
  id: "elementMenu",
  provides: [provide(LayerRenaming, () => createDialogRequest<Layer>())],
  register: ({ overlays, use }) => {
    const renaming = use(LayerRenaming);
    return disposers(
      overlays.register({
        id: "elementMenu",
        component: canvasElementMenuOverlay(renaming),
        close: renaming.close,
      }),
      // The store outlives the editor: an editor drawn again asks for no name it didn't ask for.
      () => renaming.close(),
    ).dispose;
  },
};
