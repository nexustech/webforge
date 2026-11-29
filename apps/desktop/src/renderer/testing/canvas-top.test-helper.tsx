import { CanvasBreadcrumbs } from "../editor/CanvasBreadcrumbs.js";
import type { EditorSession } from "../editor/editor-session.js";
import { CanvasToolbarHost } from "../shell/CanvasToolbarHost.js";
import type { CanvasView } from "../shell/canvas-view.js";
import { SelectedElementToolbar } from "../shell/ElementToolbarRow.js";
import type { PreferencesStore } from "../shell/preferences-store.js";

/**
 * What the window draws over the canvas, for a test: the canvas toolbar, then the breadcrumb line
 * with the selected element's toolbar at its end (UI5b, #1458), as `App` and `Editor` put them.
 */
export function CanvasTop({
  session,
  view,
  preferences,
}: {
  readonly session: EditorSession;
  readonly view: CanvasView;
  readonly preferences: PreferencesStore;
}) {
  return (
    <>
      <CanvasToolbarHost session={session} view={view} preferences={preferences} />
      <CanvasBreadcrumbs
        session={session}
        engine={null}
        end={<SelectedElementToolbar session={session} preferences={preferences} />}
      />
    </>
  );
}
