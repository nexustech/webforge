import { COMPONENT_VIEW_SCHEME } from "../../shared/component-view-protocol.js";
import type { AppElectron } from "../app-parts.js";
import { type OpenSealedWindow, sealedWindows } from "../sealed-windows.js";

/** Opens a view at its own address; undefined when there are two already. */
export type OpenView = OpenSealedWindow;

/**
 * Opens the windows a site's own components run in, two at most: the shared one, which draws those
 * the site has, and the check's (`component-check.ts`), for one that isn't in it yet.
 */
export const electronViews = (
  electron: Pick<AppElectron, "BrowserWindow" | "session">,
  onLoadFailed: (error: unknown) => void,
): OpenView =>
  sealedWindows(
    electron,
    {
      scheme: COMPONENT_VIEW_SCHEME,
      partitions: ["webforge-component-1", "webforge-component-2"],
    },
    onLoadFailed,
  );
