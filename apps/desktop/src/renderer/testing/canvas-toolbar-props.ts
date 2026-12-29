import { pageId } from "@webforge/model";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import type { CanvasToolbarProps } from "../shell/CanvasToolbar.js";

const noop = () => undefined;

/** A canvas toolbar over a site of three pages, for the stories that draw one. */
export const CANVAS_TOOLBAR: CanvasToolbarProps = {
  pages: [
    { id: pageId("home"), title: "Home" },
    { id: pageId("about"), title: "About us" },
    { id: pageId("contact"), title: "Contact" },
  ],
  shownPageId: pageId("about"),
  onShowPage: noop,
  viewport: "desktop",
  onViewportChange: noop,
  zoom: "fit",
  onZoomChange: noop,
  size: { width: 1280, height: 2140, zoom: 0.58 },
  canvas: DEFAULT_PREFERENCES.canvas,
  onCanvasChange: noop,
};
