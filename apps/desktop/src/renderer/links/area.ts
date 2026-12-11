import type { Area, EditorContext } from "../editor/areas.js";
import { RichTextLinkHost } from "./RichTextLinkHost.js";

/** A text's link on the canvas (F-ED-18): its popover and dialog, drawn by the editor (#2006). */
export const linksArea: Area<EditorContext> = {
  id: "links",
  register: ({ overlays }) =>
    overlays.register({ id: "richTextLink", component: RichTextLinkHost }),
};
