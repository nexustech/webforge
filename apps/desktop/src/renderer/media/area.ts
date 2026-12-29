import type { Area, EditorContext } from "../editor/areas.js";
import { AskingFirst } from "../editor/window-services.js";
import { connectCanvasImages } from "./canvas-images.js";
import { importNotices } from "./import-notices.js";
import { prepareThumbnailsOnceDrawn } from "./prepare-thumbnails.js";
import { registerMediaPanel } from "./register-media-panel.js";

/** The canvas's images, from the site's Media (2.20, B1). */
export const canvasImagesArea: Area<EditorContext> = {
  id: "canvasImages",
  register: ({ engine, session }) =>
    engine.whileMounted(({ engine: canvas }) => connectCanvasImages(canvas, session)),
};

/** The Media panel (2.20, B1). */
export const mediaPanelArea: Area<EditorContext> = {
  id: "mediaPanel",
  uses: [AskingFirst],
  register: ({ api, panels, session, use }) =>
    registerMediaPanel(panels, session, api.media, use(AskingFirst), importNotices(api.help)),
};

/** The site's thumbnails, made in the background once the canvas has drawn it (#1682). */
export const thumbnailsArea: Area<EditorContext> = {
  id: "thumbnails",
  register: ({ api, session }) =>
    prepareThumbnailsOnceDrawn(() => session.history.document.getState().media, api.media),
};
