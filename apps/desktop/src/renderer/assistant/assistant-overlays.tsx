import type { ComponentType } from "react";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import type { EditorOverlayProps } from "../editor/editor-overlays.js";
import { siteSession } from "../storage/index.js";
import { BusinessDraftHost } from "./BusinessDraftHost.js";
import { RewriteHost } from "./RewriteHost.js";

/** The writing help's rewrite of a text on the canvas (#873), as the editor draws it (#2006). */
export function rewriteOverlay(api: WebforgeApi): ComponentType<EditorOverlayProps> {
  return function RewriteOverlay({ engine, session }: EditorOverlayProps) {
    return (
      <RewriteHost
        session={session}
        engine={engine}
        api={api.assistant}
        sessionId={siteSession()}
        copyText={(text) => api.clipboard.copyText(text)}
      />
    );
  };
}

/**
 * The business details' draft (5.20), as the editor draws it (#2006). `openSettings` opens the
 * assistant's settings over it (#3181).
 */
export function businessDraftOverlay(
  api: WebforgeApi,
  openSettings: () => void,
): ComponentType<EditorOverlayProps> {
  return function BusinessDraftOverlay({ session }: EditorOverlayProps) {
    return (
      <BusinessDraftHost
        session={session}
        api={api.assistant}
        takeAbout={api.project.takeBusinessAbout}
        sessionId={siteSession()}
        onSettings={openSettings}
      />
    );
  };
}
