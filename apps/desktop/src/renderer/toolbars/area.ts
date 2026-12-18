import type { Area, EditorContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { columnsToolbar } from "./ColumnsToolbar.js";
import { footerToolbar } from "./FooterToolbar.js";
import { headerToolbar } from "./HeaderToolbar.js";
import { headingToolbar } from "./HeadingToolbar.js";
import { listToolbar } from "./ListToolbar.js";

// The selected element's own toolbars (SP-4), in the row under the canvas toolbar (#2012).

/** The selected Heading's and List's own toolbars, in the row under the canvas toolbar (SP-4). */
export const textToolbarsArea: Area<EditorContext> = {
  id: "textToolbars",
  register: ({ toolbars, session, engine }) => {
    const removeHeading = toolbars.register(headingToolbar({ session, flush: engine.flush }));
    const removeList = toolbars.register(listToolbar({ session, flush: engine.flush }));
    return disposers(removeList, removeHeading).dispose;
  },
};

/** The selected Header's own toolbar (SP-4), with its edit-only previews (UX-26). */
export const headerToolbarArea: Area<EditorContext> = {
  id: "headerToolbar",
  register: ({ toolbars, session, editPreviews }) =>
    toolbars.register(headerToolbar({ session, previews: editPreviews })),
};

/** The selected Columns' or Column's own toolbar (SP-4, 2.17), with the column outlines (UX-26). */
export const columnsToolbarArea: Area<EditorContext> = {
  id: "columnsToolbar",
  register: ({ toolbars, session, engine, editPreviews }) =>
    toolbars.register(columnsToolbar({ session, flush: engine.flush, previews: editPreviews })),
};

/** The selected Footer's toolbar (HF-4, 5.39): *Start from* a preset, and its columns. */
export const footerToolbarArea: Area<EditorContext> = {
  id: "footerToolbar",
  register: ({ toolbars, session, engine }) =>
    toolbars.register(footerToolbar({ session, flush: engine.flush })),
};
