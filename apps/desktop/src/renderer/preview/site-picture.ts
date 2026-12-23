import type { SiteDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import type { PreviewApi, SitePictureContent } from "../../shared/ipc/preview.js";
import { contentToDraw } from "./preview-commands.js";

/**
 * Gives main the open site's home page whenever the site is left (#1175, #2129), as the site
 * stands after the flush that comes first: main draws it off screen for the site's picture in the
 * Recent list, as it draws a version's, never the editor's canvas with its selection, outlines and
 * grips. Returns a function that stops listening.
 */
export function giveSitePictures(
  preview: Pick<PreviewApi, "onSitePicture">,
  deps: {
    readonly site: () => SiteDoc;
    /** The site's components, as the session has them when the picture is drawn (#2158). */
    readonly library: () => ComponentLibrary;
    readonly sessionId: () => string;
  },
): () => void {
  return preview.onSitePicture(async (): Promise<SitePictureContent> => {
    const site = deps.site();
    return { sessionId: deps.sessionId(), ...contentToDraw(site, deps.library(), site.homePageId) };
  });
}
