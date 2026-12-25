import { COMPONENT_VIEW_SCHEME } from "../../shared/component-view-protocol.js";
import type { AppElectron } from "../app-parts.js";
import { type OpenSealedWindow, type SealedWindow, sealedWindows } from "../sealed-windows.js";

/** A view's window (6.23, ADR 0028 point 2), as `component-view.ts` uses it; a fake in tests. */
export type ViewWindow = SealedWindow;

/** Opens a view at its own address; undefined when there are two already. */
export type OpenView = OpenSealedWindow;

/**
 * Opens the windows a site's own components are drawn in, two at most: the shared one, and one for
 * an AI's unkept component (C12).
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
