import { dialogHasChanges } from "@webforge/editor-ui";
import type { SaveAnswer, WindowSaved } from "../../shared/ipc/project.js";

/**
 * The window's answer as main asks it to save, `save` being how that went: with whether an open
 * dialog has changes now, which main asks about before the site or the window closes (#3244).
 */
export const windowSaved = (save: SaveAnswer): WindowSaved => ({
  save,
  dialogHasChanges: dialogHasChanges(),
});
